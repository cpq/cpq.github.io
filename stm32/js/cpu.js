// Controls and inspects a Cortex-M CPU through its memory-mapped debug registers

import { findPlace } from "./lines.js";
import { hex, sleep } from "./util.js";

export const CPUID = 0xe000ed00;
export const AIRCR = 0xe000ed0c; // Reset
export const DHCSR = 0xe000edf0; // Halting control and status
export const DCRSR = 0xe000edf4, DCRDR = 0xe000edf8; // CPU register number, and its value
export const DEMCR = 0xe000edfc; // What to halt on
export const FP_CTRL = 0xe0002000; // Hardware breakpoints
const FP_COMP = 0xe0002008;
const CFSR = 0xe000ed28, HFSR = 0xe000ed2c; // Reasons of a crash
const MMFAR = 0xe000ed34, BFAR = 0xe000ed38; // Address that has caused it
const SP = 13, LR = 14, PC = 15; // Stack pointer, return address, program counter
const XPSR = 16; // Has the number of the interrupt being handled
const PSP = 18; // Stack pointer of tasks. SP is the one in use
const MAX_FRAMES = 50;
const MAX_BYTES = 16; // Show only the beginning of long variables

// DHCSR values. Interrupts are masked for a step, otherwise it ends up in a handler
const RUN = 0xa05f0001, HALT = 0xa05f0003, MASK = 0xa05f000b, STEP = 0xa05f000d;
const EXIT = 0xa05f0000; // Run, and leave debug mode
export const CATCH_FAULTS = 0x7f0; // DEMCR value: halt when the firmware crashes, but not after a reset

// Bits of CFSR, and what they mean
const CRASHES = [
  [0x101, "jump to an address that has no code"],
  [0x2, "access to a protected address"],
  [0x200, "access to an invalid address"],
  [0x400, "write to an invalid address, done shortly before"],
  [0x3838, "no valid memory for the stack"],
  [0x10000, "unknown instruction"],
  [0x20000, "jump to a wrong address, for example to a null function pointer"],
  [0x40000, "wrong return from an interrupt"],
  [0x80000, "the FPU is not enabled"],
  [0x100000, "stack overflow"],
  [0x1000000, "unaligned access"],
  [0x2000000, "division by zero"],
];

// Return functions that control the CPU. mcu: access to its memory, see flash.js.
// The CPU must be halted
export async function openCpu(mcu) {
  const ctrl = await mcu.read32(FP_CTRL);
  const count = ((ctrl >>> 4) & 15) + (((ctrl >>> 12) & 7) << 4); // Max breakpoints
  // Cortex-M4 has the first version of the breakpoint registers. They hold the address
  // of a word, and tell which half of it has the instruction
  const isOld = ctrl >>> 28 === 0;
  const encode = (addr) =>
    isOld ? (addr & 0x1ffffffc) + (addr & 2 ? 0x80000001 : 0x40000001) : addr + 1;
  const written = []; // Values of the breakpoint registers
  let active = []; // Addresses of the breakpoints that are set
  let saved = null; // Breakpoints to restore, when runTo() has added its own

  // Wait until a bit in DHCSR is set
  const waitBit = async (n, what) => {
    for (let i = 0; i < 50; i++) {
      if ((await mcu.read32(DHCSR)) & (1 << n)) return;
      await sleep(5);
    }
    throw new Error(`${what} timeout`);
  };

  const cpu = {
    count,
    isHalted: async () => !!((await mcu.read32(DHCSR)) & (1 << 17)),

    async halt() {
      await mcu.write32(DHCSR, HALT);
      await waitBit(17, "halt");
    },

    // Is the halted CPU in a fault handler. They have numbers from 3 to 7
    async isCrashed() {
      const number = (await cpu.readRegister(XPSR)) & 511;
      return number >= 3 && number <= 7;
    },

    async readRegister(n) {
      await mcu.write32(DCRSR, n);
      await waitBit(16, "register read");
      return mcu.read32(DCRDR);
    },

    // Set breakpoints at the given addresses, remove all others
    async setBreakpoints(addrs) {
      active = addrs.slice(0, count);
      saved = null;
      for (let i = 0; i < count; i++) {
        const value = i < active.length ? encode(active[i]) : 0;
        if (value !== written[i]) await mcu.write32(FP_COMP + i * 4, value);
        written[i] = value;
      }
      await mcu.write32(FP_CTRL, 3);
    },

    hasBreakpoint: (addr) => active.includes(addr),

    // Execute one instruction. Breakpoints are off, as one can be at that instruction
    async step() {
      await mcu.write32(FP_CTRL, 2);
      await mcu.write32(DHCSR, MASK);
      await mcu.write32(DHCSR, STEP);
      await waitBit(17, "step");
      await mcu.write32(DHCSR, HALT);
      await mcu.write32(FP_CTRL, 3);
    },

    // Let the halted CPU run
    async resume() {
      // A breakpoint at the current instruction would stop the CPU at once
      if (active.includes(await cpu.readRegister(PC))) await cpu.step();
      await mcu.write32(DHCSR, RUN);
    },

    // Let the halted CPU run to the given address. Return true if it is there, false if
    // it has stopped at another place, null if it is still running after ms milliseconds.
    // Then it stops there later, call restoreBreakpoints() after that
    async runTo(addr, ms) {
      const old = active;
      await cpu.setBreakpoints([...old.filter((x) => x !== addr).slice(0, count - 1), addr]);
      saved = old;
      await mcu.write32(DHCSR, RUN);
      const end = Date.now() + ms;
      while (!(await cpu.isHalted())) {
        if (Date.now() > end) return null;
        await sleep(2);
      }
      await cpu.restoreBreakpoints();
      return (await cpu.readRegister(PC)) === addr;
    },

    // Remove the breakpoint set by runTo()
    async restoreBreakpoints() {
      if (saved) await cpu.setBreakpoints(saved);
    },

    // Remove breakpoints, let the CPU run without a debugger
    async release() {
      await cpu.setBreakpoints([]);
      await mcu.write32(FP_CTRL, 2);
      await mcu.write32(DEMCR, 0);
      await mcu.write32(DHCSR, RUN);
      await mcu.write32(DHCSR, EXIT);
    },
  };
  return cpu;
}

// If the firmware has crashed, return the reason as text, otherwise null
export async function readCrash(cpu, mcu) {
  if (!(await cpu.isCrashed())) return null;
  const status = await mcu.read32(CFSR);
  const reasons = CRASHES.filter(([bits]) => status & bits).map(([, text]) => text);
  if ((await mcu.read32(HFSR)) & 2) reasons.push("cannot read the interrupt table");
  if (!reasons.length) reasons.push("unknown reason");
  if (status & 0x80) reasons.push(`address ${hex(await mcu.read32(MMFAR))}`);
  if (status & 0x8000) reasons.push(`address ${hex(await mcu.read32(BFAR))}`);
  return `${reasons.join("; ")}; stack pointer ${hex(await cpu.readRegister(SP))}`;
}

// Return the call stack of the halted CPU: a list of { addr, name, path, line }, the
// current function is the first. mcu: access to its memory. Tables: see lines.js
export async function getCallStack(cpu, mcu, lines, frames) {
  const read = (addr) => mcu.read32(addr).catch(() => 0); // Fails if the stack is damaged
  const isCode = (addr) => addr >= lines[0].addr && addr <= lines.at(-1).addr;
  const regs = {};
  for (let i = 4; i <= PC; i++) regs[i] = await cpu.readRegister(i);
  const stack = [];
  let isExact = true; // PC is the current instruction, not the one after a call

  while (stack.length < MAX_FRAMES) {
    const addr = isExact ? regs[PC] : regs[PC] - 1;
    const { name = "unknown code", path = null, line = 0 } = findPlace(lines, addr) ?? {};
    stack.push({ addr: regs[PC], name, path, line });
    if (name === "main" || name === "Reset_Handler") break;

    const { reg = null, offset, saved } = findPlace(frames, addr) ?? {};
    if (reg !== null) {
      if (!isExact && !(LR in saved)) break; // Has called a function and never returns
      const top = regs[reg] + offset;
      for (const i in saved) regs[i] = await read(top + saved[i]);
      regs[SP] = top;
    }

    const ret = regs[LR];
    if (reg === null && (!isExact || ret < 0xffffff00)) break; // LR can be anything
    if (ret >= 0xffffff00) {
      // An interrupt handler. The CPU has saved registers of the interrupted code:
      // R0-R3, R12, LR, PC, xPSR, then maybe FPU ones
      if (ret === 0xffffffff) break;
      const sp = ret & 4 ? await cpu.readRegister(PSP) : regs[SP];
      regs[LR] = await read(sp + 20);
      regs[PC] = await read(sp + 24);
      const xpsr = await read(sp + 28);
      regs[SP] = sp + (ret & 16 ? 32 : 104) + (xpsr & 512 ? 4 : 0);
      isExact = isCode(regs[PC]);
      if (!isExact) regs[PC] = regs[LR] - (regs[LR] & 1); // A wrong jump: show where from
    } else {
      regs[PC] = ret - (ret & 1);
      isExact = false;
    }
    if (!isCode(regs[PC])) break;
  }
  return stack;
}

// Run the halted CPU to the beginning of the next source line. isInto: enter functions
// of the project. Library functions are never entered. isSource(path): is that file a
// part of the project. A long line is stopped in the middle, after ms milliseconds.
// Return true if the CPU has stopped, false if a called function is still running
export async function stepLine({ cpu, mcu, lines, frames }, isInto, isSource, ms = 2000) {
  const getPlace = async () => {
    const pc = await cpu.readRegister(PC);
    return { ...findPlace(lines, pc), pc };
  };

  let from = await getPlace();
  if (!isSource(from.path)) { // Stopped in a library: return to the project first
    const stack = await getCallStack(cpu, mcu, lines, frames);
    const caller = stack.slice(1).find((x) => isSource(x.path));
    const isThere = !caller || (await cpu.runTo(caller.addr, ms));
    if (!isThere) return isThere === false;
    from = await getPlace();
    if (caller && from.pc === from.addr) return true; // The call was the end of its line
  }

  // Is it the beginning of another line, or of another function
  const isNext = (x) =>
    isSource(x.path) && x.pc === x.addr && (x.line !== from.line || x.start !== from.start);

  // Interrupts are masked during a step. Running to the current instruction lets the
  // CPU handle those that are waiting, otherwise time would stand still
  let isThere = await cpu.runTo(from.pc, ms);
  let end = Date.now() + ms;
  let last = from.pc; // Address of the last executed instruction
  while (isThere && Date.now() < end) {
    await cpu.step();
    const at = await getPlace();
    if (cpu.hasBreakpoint(at.pc)) return true;

    // A call sets LR to the next instruction. A function can also jump to another one,
    // which then returns to the caller of the first
    const ret = at.pc === at.start ? await cpu.readRegister(LR) : 0;
    const isCall = ret - 1 === last + 2 || ret - 1 === last + 4;
    const isEntered = at.pc === at.start && (isCall || at.start !== from.start);
    last = at.pc;
    if (isEntered && ret >= 0xffffff00 && (await cpu.isCrashed())) return true;
    if (isEntered && isInto && isSource(at.path)) return true;
    if (isEntered && ret < 0xffffff00) {
      last = ret - (ret & 1);
      const sp = await cpu.readRegister(SP);
      isThere = await cpu.runTo(last, ms);
      // If the function calls itself, inner calls return first. They are deeper in stack
      while (isThere && (await cpu.readRegister(SP)) < sp) {
        await cpu.step();
        isThere = await cpu.runTo(last, ms);
      }
      end = Date.now() + ms;
      if (isThere && isNext(await getPlace())) return true; // Was the end of the line
    } else if (isNext(at)) {
      return true;
    } else if (at.pc === from.pc) { // A loop within the line, it can wait for an interrupt
      isThere = await cpu.runTo(at.pc, ms);
    } else if (isSource(at.path) && (at.line !== from.line || at.start !== from.start)) {
      from = at; // Has returned to the middle of a line, finish that line
    }
  }
  return isThere !== null;
}

// Return the value as text. We do not know types: numbers are shown as unsigned,
// others as bytes. data: value in memory. size: size of the variable
export function formatValue(data, size) {
  const bytes = [...data].map((x) => x.toString(16).padStart(2, "0"));
  if (![1, 2, 4, 8].includes(size)) return bytes.join(" ") + (size > data.length ? " ..." : "");
  const value = BigInt(`0x${bytes.reverse().join("")}`);
  return `${value} (0x${value.toString(16)})`;
}

// Add values to the variables, see parseVariables()
export async function readVariables(mcu, variables) {
  const result = [];
  for (const x of variables) {
    const skip = x.addr % 4; // Read whole words
    const end = skip + Math.min(x.size, MAX_BYTES);
    const data = await mcu.read(x.addr - skip, Math.ceil(end / 4) * 4).catch(() => null);
    result.push({ ...x, value: data ? formatValue(data.subarray(skip, end), x.size) : "unreadable" });
  }
  return result;
}
