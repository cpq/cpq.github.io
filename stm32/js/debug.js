// Debugger: runs, stops and inspects the firmware through the debug probe.
// A Cortex-M CPU is debugged by accessing its memory-mapped debug registers

import { signal } from "./bundle.js";
import { buildProject, getDebugInfo, showError } from "./build.js";
import { attachFirmware, flashFirmware } from "./flash.js";
import { findAddresses, findPlace } from "./lines.js";
import { appendLog } from "./log.js";
import { readRegisters } from "./periph.js";
import { getPortOptions } from "./serial.js";

const DHCSR = 0xe000edf0; // Halting control and status
const DCRSR = 0xe000edf4, DCRDR = 0xe000edf8; // CPU register number, and its value
const DEMCR = 0xe000edfc;
const FP_CTRL = 0xe0002000, FP_COMP = 0xe0002008; // Hardware breakpoints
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
const CATCH_FAULTS = 0x7f0; // DEMCR value: halt when the firmware crashes, but not after a reset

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  const hex = (x) => `0x${x.toString(16)}`;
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

// State of the debugger, null when not debugging: { status, stack, variables, registers,
// crash }. status is "starting", "running" or "stopped". When stopped, the others are set,
// see getCallStack(), readVariables(), readRegisters() and readCrash()
export const sigDebug = signal(null);

// { cpu, mcu, lines, frames, variables, close }: see openCpu(), lines.js. close()
// disconnects the probe
let session = null;
let queue = Promise.resolve(); // The last operation with the probe

// Run operations with the probe one after another, they consist of several requests
function enqueue(fn) {
  const result = queue.then(fn);
  queue = result.catch(() => {});
  return result;
}

// Do an operation with the probe, if debugging. fn receives the session
function operate(sigState, fn) {
  const current = session;
  return enqueue(() => current && session === current && fn(current)).catch((err) =>
    showError(sigState, `Debug error: ${err.message}`),
  );
}

// Is it a file of the project, not of a library
const isSource = (sigState, path) =>
  path in (sigState.value.files ?? {}) && !path.startsWith("cmsis_");

// Return all breakpoints the user has set: a sorted list of { path, line }
export function listBreakpoints({ breakpoints = {}, files = {} }) {
  return Object.keys(breakpoints)
    .filter((path) => path in files)
    .sort()
    .flatMap((path) => [...breakpoints[path]].sort((a, b) => a - b).map((line) => ({ path, line })));
}

// Tell the user if the breakpoint can't work
function checkBreakpoint(sigState, { lines }, { path, line }) {
  if (findAddresses(lines, path, line).length) return;
  appendLog(sigState, `No code for the breakpoint at ${path}:${line}`);
}

// Give breakpoints to the CPU
async function applyBreakpoints(sigState, { cpu, lines }) {
  const wanted = listBreakpoints(sigState.value);
  const addrs = wanted.flatMap(({ path, line }) => findAddresses(lines, path, line));
  const unique = [...new Set(addrs)];
  await cpu.setBreakpoints(unique);
  if (unique.length > cpu.count) {
    appendLog(sigState, `Too many breakpoints, the MCU supports ${cpu.count}`);
  }
}

// Add or remove a breakpoint
export function toggleBreakpoint(sigState, path, line) {
  const all = sigState.value.breakpoints ?? {};
  const old = all[path] ?? [];
  const isSet = old.includes(line);
  const changed = isSet ? old.filter((x) => x !== line) : [...old, line];
  sigState.value = { ...sigState.value, breakpoints: { ...all, [path]: changed } };

  if (session && !isSet) checkBreakpoint(sigState, session, { path, line });
  operate(sigState, (current) => applyBreakpoints(sigState, current));
}

// Read registers of the open peripherals, if the CPU is stopped
async function showRegisters(sigState, { mcu }) {
  if (sigDebug.value.status !== "stopped") return;
  const registers = await readRegisters(mcu, sigState.value);
  sigDebug.value = { ...sigDebug.value, registers };
}

// Open or close a peripheral, or a register: "GPIOA" or "GPIOA.MODER". Return a promise when
// its registers are going to be read
export function togglePeripheral(sigState, name) {
  const old = sigState.value.openPeripherals ?? {};
  sigState.value = { ...sigState.value, openPeripherals: { ...old, [name]: !old[name] } };
  if (!old[name]) return operate(sigState, (current) => showRegisters(sigState, current));
}

// The CPU has stopped: find out where, and show that place in the editor
async function showPlace(sigState, current) {
  const { cpu, mcu, lines, frames } = current;
  await cpu.restoreBreakpoints();
  const stack = await getCallStack(cpu, mcu, lines, frames);
  const crash = await readCrash(cpu, mcu);
  // After a crash the CPU is in a fault handler, show the project's code that has crashed
  const top = crash && stack.slice(1).find((x) => isSource(sigState, x.path));
  // Default handlers of all interrupts are the same code, its name can be of any of them
  if (crash && !isSource(sigState, stack[0].path)) stack[0].name = "fault handler";
  const { addr, path, line, name } = top || stack[0];
  const variables = await readVariables(mcu, current.variables);
  const { registers } = sigDebug.value; // Shown until the new ones are read
  sigDebug.value = { status: "stopped", stack, variables, registers, crash };
  const isKnown = path in (sigState.value.files ?? {}) && (top || !crash);
  if (isKnown) sigState.value = { ...sigState.value, file: path, moveTo: null };
  const place = isKnown ? `${path}:${line}` : `0x${addr.toString(16)}`;
  if (!crash) appendLog(sigState, `Stopped at ${place}, ${name}`);
  else appendLog(sigState, `Crashed${top ? ` at ${place}, ${name}` : ""}: ${crash}`);
  await showRegisters(sigState, current);
}

// Check periodically whether the running CPU has stopped at a breakpoint
async function watch(sigState, current) {
  let errors = 0;
  while (session === current) {
    await sleep(100);
    try {
      await enqueue(async () => {
        if (session !== current || sigDebug.value.status !== "running") return;
        if (await current.cpu.isHalted()) await showPlace(sigState, current);
      });
      errors = 0;
    } catch (err) {
      if (++errors < 5) continue; // Can be temporary, when the MCU is being reset
      if (session !== current) return;
      endSession(sigState);
      await current.close();
      showError(sigState, `Debugger disconnected: ${err.message}`);
    }
  }
}

// Remember that we are debugging, for resumeDebug()
const setDebugging = (sigState, isDebugging) =>
  (sigState.value = { ...sigState.value, isDebugging });

function endSession(sigState) {
  session = null;
  sigDebug.value = null;
  setDebugging(sigState, false);
}

// Build the firmware and connect to the MCU. Return a session, or null if the build has
// failed. connect: flashFirmware() or attachFirmware()
async function openSession(sigState, connect) {
  const log = (line) => appendLog(sigState, line);
  let info = null; // Debug info of the firmware, see lines.js
  const getFirmware = async () => {
    const bin = await buildProject(sigState);
    if (!bin) return null;
    const elf = sigState.value.files["firmware.elf"];
    if (!elf) throw new Error("no firmware.elf");
    info = await getDebugInfo(elf);
    return bin;
  };
  const options = { ...getPortOptions(sigState), isDebug: true };
  const target = await connect(getFirmware, sigState.value.micro, log, options);
  if (!target) return null;
  try {
    const cpu = await openCpu(target.mcu);
    const variables = info.variables.filter((x) => isSource(sigState, x.path));
    await target.mcu.write32(DEMCR, CATCH_FAULTS);
    return { cpu, mcu: target.mcu, ...info, variables, close: target.close };
  } catch (err) {
    await target.close();
    throw err;
  }
}

// Continue debugging after the page was refreshed. The MCU keeps its state: it is stopped
// or running, and breakpoints are set
export async function resumeDebug(sigState) {
  if (!sigState.value.isDebugging || sigDebug.value) return;
  sigDebug.value = { status: "starting" };
  let current = null;
  try {
    appendLog(sigState, "The page was refreshed, continuing to debug");
    current = await openSession(sigState, attachFirmware);
    if (!current) return endSession(sigState); // Build has failed
    const isHalted = await current.cpu.isHalted();
    if (isHalted) await current.cpu.halt(); // The page could be refreshed during a step
    await applyBreakpoints(sigState, current);
    session = current;
    if (isHalted) await showPlace(sigState, current);
    else sigDebug.value = { status: "running" };
    watch(sigState, current);
  } catch (err) {
    endSession(sigState);
    await current?.close();
    showError(sigState, `Cannot continue debugging: ${err.message}`);
  }
}

// Build, flash and start the firmware, stop in main(). Must be called from a
// click handler, as the browser may ask to choose a device
export async function startDebug(sigState) {
  if (sigDebug.value) return;
  sigDebug.value = { status: "starting" };
  let current = null;
  try {
    current = await openSession(sigState, flashFirmware);
    if (!current) return endSession(sigState); // Build has failed
    const { cpu, lines } = current;
    const log = (line) => appendLog(sigState, line);
    const breakpoints = listBreakpoints(sigState.value);
    const places = breakpoints.map(({ path, line }) => `${path}:${line}`);
    log(`Debugging started, breakpoints: ${places.join(", ") || "none"}`);
    breakpoints.forEach((x) => checkBreakpoint(sigState, current, x));
    const main = lines.find((x) => x.name === "main")?.addr;
    await applyBreakpoints(sigState, current);
    if (!main) await cpu.resume();
    else if ((await cpu.runTo(main, 2000)) === null) log("The firmware did not reach main()");
    session = current;
    sigDebug.value = { status: "running" };
    setDebugging(sigState, true);
    watch(sigState, current);
  } catch (err) {
    endSession(sigState);
    await current?.close();
    showError(sigState, `Debug failed: ${err.message}`);
  }
}

// Stop debugging, the firmware continues to run
export async function stopDebug(sigState) {
  const current = session;
  if (!current) return;
  session = null;
  await enqueue(current.cpu.release).catch(() => {}); // Fails if unplugged
  await current.close();
  endSession(sigState);
  appendLog(sigState, "Debugging stopped, the firmware is running");
}

// The firmware has crashed, and it has no fault handler of its own. Then the CPU can only
// run an infinite loop. Tell that to the user
function isDead(sigState) {
  const { crash, stack } = sigDebug.value;
  if (!crash || isSource(sigState, stack[0].path)) return false;
  appendLog(sigState, "The firmware has crashed and cannot continue, stop debugging and start again");
  return true;
}

// Pause the running CPU, or let the stopped one run
export const pauseOrContinue = (sigState) =>
  operate(sigState, async (current) => {
    if (sigDebug.value.status === "stopped") {
      if (isDead(sigState)) return;
      await current.cpu.resume();
      sigDebug.value = { status: "running" };
    } else {
      await current.cpu.halt();
      await showPlace(sigState, current);
    }
  });

// Go to the next source line. isInto: enter functions, see stepLine()
export const step = (sigState, isInto) =>
  operate(sigState, async (current) => {
    if (sigDebug.value.status !== "stopped" || isDead(sigState)) return;
    if (await stepLine(current, isInto, (path) => isSource(sigState, path))) await showPlace(sigState, current);
    else sigDebug.value = { status: "running" }; // See watch()
  });
