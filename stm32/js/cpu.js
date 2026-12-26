// Controls and inspects a Cortex-M CPU through its memory-mapped debug registers

import { findPlace, findRange } from "./lines.js";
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
const D0 = 256, S0 = 64; // FPU registers: number in the debug info, number for DCRSR
const MAX_FRAMES = 50;

// Show only the beginning of long variables. Bytes to show, bytes to read for a preview, characters
// of a string, items of an array, members in a preview
const MAX_BYTES = 16, MAX_DATA = 32, MAX_TEXT = 64, MAX_ITEMS = 32, MAX_PREVIEW = 8;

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

// Return the call stack of the halted CPU, the current function is the first. It is a list of
// { addr, name, path, line, pc, top, regs }. pc: address of the instruction being executed,
// addr is the next one after a call. top: stack address before the function was called, NaN if
// it is not known. regs: values of CPU registers in that function, some can be not set.
// mcu: access to its memory. Tables: see lines.js
export async function getCallStack(cpu, mcu, lines, frames) {
  const read = (addr) => mcu.read32(addr).catch(() => 0); // Fails if the stack is damaged
  const isCode = (addr) => addr >= lines[0].addr && addr <= lines.at(-1).addr;
  const regs = {};
  for (let i = 0; i <= PC; i++) regs[i] = await cpu.readRegister(i);
  const stack = [];
  let isExact = true; // PC is the current instruction, not the one after a call

  while (stack.length < MAX_FRAMES) {
    const addr = isExact ? regs[PC] : regs[PC] - 1;
    const { name = "unknown code", path = null, line = 0 } = findPlace(lines, addr) ?? {};
    const { reg = null, offset, saved } = findPlace(frames, addr) ?? {};
    const top = regs[reg] + offset;
    stack.push({ addr: regs[PC], name, path, line, pc: addr, top, regs: { ...regs } });
    if (name === "main" || name === "Reset_Handler") break;

    if (reg !== null) {
      if (!isExact && !(LR in saved)) break; // Has called a function and never returns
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
      for (let i = 0; i < 4; i++) regs[i] = await read(sp + i * 4);
      regs[12] = await read(sp + 16);
      regs[LR] = await read(sp + 20);
      regs[PC] = await read(sp + 24);
      const xpsr = await read(sp + 28);
      regs[SP] = sp + (ret & 16 ? 32 : 104) + (xpsr & 512 ? 4 : 0);
      isExact = isCode(regs[PC]);
      if (!isExact) regs[PC] = regs[LR] - (regs[LR] & 1); // A wrong jump: show where from
    } else {
      regs[PC] = ret - (ret & 1);
      isExact = false;
      for (const i of [0, 1, 2, 3, 12, LR]) regs[i] = undefined; // Functions do not keep them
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

const NOT_AVAILABLE = "not available"; // Optimised out, or was in a register that is used again

// Return names of formats to choose from, the first one is the default. type: see dwarf.js
function getFormats({ kind, item, pointsTo }) {
  const isChar = (item ?? pointsTo)?.kind === "char";
  if (kind === "array" && isChar) return ["str", "raw"];
  if (kind === "array") return getFormats(item).concat(item.size === 1 ? ["str"] : []);
  if (kind === "pointer" && pointsTo.kind === "function") return ["name", "hex"];
  if (kind === "pointer") return isChar ? ["str", "hex", "raw"] : ["hex", "str", "raw"];
  if (kind === "signed" || kind === "unsigned") return ["dec", "hex", "bin", "char"];
  return { char: ["char", "dec", "hex", "bin"], enum: ["name", "dec", "hex"], float: ["dec", "hex"] }[kind] ?? [];
}

const ESCAPES = { 0: "\\0", 9: "\\t", 10: "\\n", 13: "\\r" };

function formatChar(code) {
  if (code > 255) return `${code}`;
  const isPrintable = code >= 32 && code < 127;
  return `'${isPrintable ? String.fromCharCode(code) : ESCAPES[code] ?? `\\x${code.toString(16).padStart(2, "0")}`}'`;
}

// Format a number, a pointer or a character. value: its bits as an unsigned BigInt
function formatNumber({ kind, size, names, isSigned }, value, bits, format) {
  if (format === "hex" || kind === "pointer") return `0x${value.toString(16)}`;
  if (format === "bin") return `0b${value.toString(2)}`;
  if (format === "char") return formatChar(Number(value));
  if (kind === "float") {
    const view = new DataView(BigUint64Array.of(value).buffer);
    return `${size === 4 ? +view.getFloat32(0, true).toPrecision(7) : view.getFloat64(0, true)}`;
  }
  const number = isSigned || kind === "signed" ? BigInt.asIntN(bits, value) : value;
  return (format === "name" && names[number]) || `${number}`;
}

const formatBytes = (data, isCut) =>
  [...data].map((x) => x.toString(16).padStart(2, "0")).join(" ") + (isCut ? " ..." : "");

// Format a C string, data: its bytes and what follows. isCut: there can be more. Return null if it
// does not look like a text, unless isForced is set
function formatText(data, isCut, isForced) {
  const end = data.indexOf(0);
  const own = end < 0 ? data : data.subarray(0, end);
  let text = null;
  try {
    // With "stream", the last character can be incomplete
    text = new TextDecoder("utf-8", { fatal: true }).decode(own, { stream: end < 0 });
  } catch { /* Not a text */ }
  if (text === null || /[^\t\r\n\x20-\x7e\u00a0-\u{10ffff}]/u.test(text)) {
    if (!isForced) return null;
    text = String.fromCharCode(...own);
  }
  return JSON.stringify(text) + (end < 0 && isCut ? "..." : "");
}

// Return bits of a number as BigInt, or null if there is not enough data
function getNumber(data, shift, bits) {
  const size = Math.ceil((shift + bits) / 8);
  if (!size || data.length < size) return null;
  const value = data.subarray(0, size).reduceRight((sum, x) => sum * 256n + BigInt(x), 0n);
  return BigInt.asUintN(bits, value >> BigInt(shift));
}

// Return members of a struct, or items of an array: { name, type, offset, shift, bits }
const listMembers = ({ members, item, count = 0 }) => members ??
  Array.from({ length: Math.min(count, MAX_ITEMS) }, (_, i) => ({ name: `[${i}]`, type: item, offset: i * item.size }));

// Format a struct or an array: {a: 1, b: 2, ...}. data: its beginning
function formatPreview(type, data, format) {
  const texts = [];
  for (const { name, type: own, offset, shift = 0, bits = own.size * 8 } of listMembers(type)) {
    const rest = data.subarray(offset);
    if (!rest.length || texts.length === MAX_PREVIEW) break;
    let text = "{...}";
    if (own.kind === "array" && own.item.kind === "char") {
      text = formatText(rest.subarray(0, own.size), own.size > rest.length) ?? text;
    } else if (own.kind !== "array" && own.kind !== "struct") {
      const formats = getFormats(own);
      const number = getNumber(rest, shift, bits);
      if (number === null) break;
      text = formatNumber(own, number, bits, formats.includes(format) ? format : formats[0]);
    }
    texts.push(type.members ? `${name}: ${text}` : text);
  }
  if (texts.length < (type.members?.length ?? type.count)) texts.push("...");
  return `{${texts.join(", ")}}`;
}

// Return bytes at the given address
async function readMemory(mcu, addr, size) {
  const edge = 1024 - (addr % 1024); // Probes can't read over this boundary at once
  if (size > edge) {
    return Uint8Array.from([
      ...await readMemory(mcu, addr, edge), ...await readMemory(mcu, addr + edge, size - edge)]);
  }
  const skip = addr % 4; // Read whole words
  const data = await mcu.read(addr - skip, Math.ceil((skip + size) / 4) * 4);
  return data.subarray(skip, skip + size);
}

// Return the address of a part of a variable, NaN if it is not known. frame: see readVariables()
const getAddress = ({ addr, base, offset }, frame) =>
  addr ?? (base === "frame" ? frame.base : frame.regs[base]) + offset;

// Read a part of a variable, see dwarf.js. Return { data, where }: bytes, null if they are not
// known, and the name of the register or the address
async function readPart({ cpu, mcu }, part, size, frame) {
  const { data, reg, skip = 0, isValue, casts = [] } = part;
  const { regs, isTop } = frame;
  if (data) return { data };
  if (reg >= D0) { // Registers of the FPU. Those of callers are not known
    const first = (reg - D0) * 2 + skip / 4;
    const words = [];
    for (let i = 0; isTop && i < size / 4; i++) words.push(await cpu.readRegister(S0 + first + i));
    const where = size > 4 ? `D${reg - D0}` : `S${first}`;
    return { data: new Uint8Array(Uint32Array.from(words).buffer), where };
  }
  if (reg >= 0) {
    const value = regs[reg];
    const where = { [SP]: "SP", [LR]: "LR" }[reg] ?? `R${reg}`;
    return { data: value === undefined ? null : new Uint8Array(Uint32Array.of(value).buffer), where };
  }
  const start = getAddress(part, frame);
  if (isNaN(start)) return { data: null };
  if (!isValue) return { data: await readMemory(mcu, start, size), where: hex(start) };
  const value = casts.reduce(
    (x, { bits, isSigned }) => (isSigned ? BigInt.asIntN(bits, x) : BigInt.asUintN(bits, x)), BigInt(start));
  return { data: new Uint8Array(BigUint64Array.of(BigInt.asUintN(64, value)).buffer) };
}

// Find where the value of a variable is. Return { addr, where } if it is in memory, otherwise
// { data, where }, its bytes that are known. where: address or registers, as text
async function findValue(target, { type, places }, frame) {
  const parts = findRange(places, frame.pc)?.parts ?? [];
  const isMemory = parts.length === 1 && !parts[0].size && !parts[0].isValue;
  const addr = isMemory ? getAddress(parts[0], frame) : NaN;
  if (!isNaN(addr)) return { addr, where: hex(addr) };

  const bytes = [], wheres = [];
  for (const part of parts) {
    const size = Math.min(part.size ?? type.size, type.size - bytes.length);
    if (!size) break;
    const { data, where } = await readPart(target, part, size, frame);
    if (!data || data.length < size) break;
    bytes.push(...data.subarray(0, size));
    if (where) wheres.push(where);
  }
  return { data: Uint8Array.from(bytes), where: wheres[0]?.startsWith("0x") ? wheres[0] : wheres.join(", ") };
}

// Is it flash or RAM. Reading registers of peripherals can change their state
const isMemoryAddress = (addr) => addr > 0 && addr < 0x40000000;

// Return what a pointer points to, as text. Return null if that can't be shown
async function formatPointed({ mcu, lines }, addr, format, isForced) {
  if (format === "name") return lines.find((x) => x.start === addr - (addr % 2))?.name ?? null;
  if (format === "hex" || !isMemoryAddress(addr)) return null;
  if (format === "raw") return formatBytes(await readMemory(mcu, addr, MAX_BYTES), true);
  const bytes = [];
  while (bytes.length < MAX_TEXT && !bytes.includes(0)) {
    const data = await readMemory(mcu, addr + bytes.length, 16).catch(() => null);
    if (!data) break; // The end of the memory
    bytes.push(...data);
  }
  return bytes.length ? formatText(Uint8Array.from(bytes), true, isForced) : null;
}

// Read a variable, or a member of it. x: { name, type, shift, bits }, see dwarf.js. source: { addr }
// or { data }. id: "main.foo.a", target.formats has formats that the user has chosen, by id, and
// target.open tells which ids are open. inherited: format chosen for the array that has this item.
// Return { id, name, value, format, formats, children }. value: text. formats: what the user can
// choose. children: a list of the same objects, empty if not open, not set if there is nothing to open
async function readTree(target, { name, type, shift = 0, bits = type.size * 8 }, source, id, inherited) {
  const formats = getFormats(type);
  const wanted = target.formats[id] ?? inherited;
  const format = formats.includes(wanted) ? wanted : formats[0];
  const node = { id, name, value: NOT_AVAILABLE, format, formats };
  const isGroup = type.kind === "struct" || type.kind === "array";
  let from = source, list = [];

  try {
    const isText = isGroup && format === "str";
    const length = isGroup ? Math.min(type.size, isText ? MAX_TEXT : MAX_DATA) : Math.ceil((shift + bits) / 8);
    if (!length) return node;
    const data = source.data?.subarray(0, length) ?? await readMemory(target.mcu, source.addr, length);
    if (isGroup) {
      if (!data.length) return node;
      const isCut = type.size > data.length;
      const text = isText ? formatText(data, isCut, wanted === "str") : null;
      if (text !== null) node.value = text;
      else if (isText || format === "raw") node.value = formatBytes(data.subarray(0, MAX_BYTES), type.size > MAX_BYTES);
      else node.value = formatPreview(type, data, format);
      list = listMembers(type);
    } else {
      const number = getNumber(data, shift, bits);
      if (number === null) return node;
      node.value = formatNumber(type, number, bits, format);
      if (type.kind === "pointer") {
        const { pointsTo } = type;
        from = { addr: Number(number) };
        node.value = await formatPointed(target, from.addr, format, wanted === "str") ?? node.value;
        const canOpen = isMemoryAddress(from.addr) && pointsTo.size && pointsTo.kind !== "char";
        if (canOpen) list = pointsTo.members ?? [{ name: `*${name}`, type: pointsTo, offset: 0 }];
      }
    }
  } catch {
    node.value = "unreadable";
  }

  if (!list.length) return node;
  node.children = [];
  if (!target.open[id]) return node;
  for (const x of list) {
    const place = from.data ? { data: from.data.subarray(x.offset) } : { addr: from.addr + x.offset };
    node.children.push(await readTree(target, x, place, `${id}.${x.name}`, type.kind === "array" ? wanted : null));
  }
  if (type.count > MAX_ITEMS) node.children.push({ name: "...", value: `${type.count - MAX_ITEMS} more` });
  return node;
}

// Read variables, see dwarf.js. Return a list of what readTree() returns, with { where, path, line }
// added, see findValue(). target: { cpu, mcu, lines, formats, open }. frame: function in the call
// stack, see getCallStack(). prefix: beginning of the ids
export async function readVariables(target, variables, frame, prefix = "") {
  const result = [];
  for (const x of variables) {
    const { where, ...source } = await findValue(target, x, frame).catch(() => ({ data: new Uint8Array(0) }));
    const node = await readTree(target, x, source, prefix + x.name);
    result.push({ ...node, where, path: x.path, line: x.line });
  }
  return result;
}

// Return parameters and local variables that exist at the current place of the function, see
// readVariables(). frame: function in the call stack. Tables: see lines.js, dwarf.js
export async function readLocals(target, frame, isTop) {
  const { frames, functions } = target;
  const { start, end, variables } = findRange(functions, frame.pc) ?? { variables: [] };
  // Variables have offsets from the stack pointer as it is after the function has moved it
  const sizes = frames.filter((x) => x.addr >= start && x.addr < end && x.reg === SP).map((x) => x.offset);
  const base = frame.top - Math.max(0, ...sizes);
  const visible = variables.filter((x) => findRange(x.scope, frame.pc));
  // A variable of an inner block hides the outer one with the same name
  const list = visible.filter((x, i) => !visible.some((y, k) => k > i && y.name === x.name));
  return readVariables(target, list, { ...frame, base, isTop }, `${frame.name}.`);
}
