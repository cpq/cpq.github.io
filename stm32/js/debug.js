// Debugger: runs, stops and inspects the firmware through the debug probe

import { signal } from "./bundle.js";
import { buildProject, getDebugInfo, showError } from "./build.js";
import { CATCH_FAULTS, DEMCR, getCallStack, openCpu, readCrash, readLocals, readVariables, stepLine } from "./cpu.js";
import { attachFirmware, flashFirmware } from "./flash.js";
import { findAddresses } from "./lines.js";
import { appendLog } from "./log.js";
import { readRegisters } from "./periph.js";
import { getPortOptions } from "./serial.js";
import { formatPlace, isCmsis, sleep, update } from "./util.js";

// State of the debugger, null when not debugging: { status, stack, frame, locals, globals,
// registers, crash }. status is "starting", "running" or "stopped". When stopped, the others
// are set, see getCallStack(), readFrame(), readRegisters() and readCrash()
export const sigDebug = signal(null);

// { cpu, mcu, lines, frames, functions, variables, close }: see cpu.js, lines.js, dwarf.js.
// close() disconnects the probe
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
const isSource = (sigState, path) => path in sigState.value.files && !isCmsis(path);

// Return all breakpoints the user has set: a sorted list of { path, line }
export function listBreakpoints({ breakpoints = {}, files }) {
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
  update(sigState, { breakpoints: { ...all, [path]: changed } });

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
  update(sigState, { openPeripherals: { ...old, [name]: !old[name] } });
  if (!old[name]) return operate(sigState, (current) => showRegisters(sigState, current));
}

// Read variables, as a function in the call stack sees them. Return { frame, locals, globals }.
// frame: that function. globals: variables of the project, and those that the user has added
async function readFrame(sigState, current, stack, frame) {
  const { watches = [], openVariables = {}, variableFormats = {} } = sigState.value;
  const target = { ...current, open: openVariables, formats: variableFormats };
  const list = current.variables.filter((x) => isSource(sigState, x.path) || watches.includes(x.name));
  const locals = await readLocals(target, frame, frame === stack[0]);
  return { frame, locals, globals: await readVariables(target, list, frame) };
}

// Show variables of the given function in the call stack
export const selectFrame = (sigState, frame) =>
  operate(sigState, async (current) => {
    const { stack } = sigDebug.value;
    if (!stack?.includes(frame)) return; // Not stopped, or has stopped at another place
    const variables = await readFrame(sigState, current, stack, frame);
    sigDebug.value = { ...sigDebug.value, ...variables };
  });

// Open or close a struct, an array or a pointer. id: see readTree() in cpu.js
export function toggleVariable(sigState, id) {
  const old = sigState.value.openVariables ?? {};
  update(sigState, { openVariables: { ...old, [id]: !old[id] } });
  selectFrame(sigState, sigDebug.value?.frame);
}

// Choose how to show a variable. format: see getFormats() in cpu.js
export function setFormat(sigState, id, format) {
  update(sigState, { variableFormats: { ...sigState.value.variableFormats, [id]: format } });
  selectFrame(sigState, sigDebug.value?.frame);
}

// Return a local variable the way it is kept in the list of deleted ones: "main.count"
const getLocalName = (name) => `${sigDebug.value?.frame?.name}.${name}`;

// Return parameters and local variables of the selected function, that the user has not deleted
export const listLocals = ({ deletedLocals = [] }) =>
  (sigDebug.value?.locals ?? []).filter((x) => !deletedLocals.includes(getLocalName(x.name)));

export const deleteLocal = (sigState, name) =>
  update(sigState, { deletedLocals: [...(sigState.value.deletedLocals ?? []), getLocalName(name)] });

// Add a variable to the list, by name. A deleted local variable returns to its place
export function addVariable(sigState, name) {
  const { watches = [], deletedLocals = [] } = sigState.value;
  if (deletedLocals.includes(getLocalName(name))) {
    update(sigState, { deletedLocals: deletedLocals.filter((x) => x !== getLocalName(name)) });
    return;
  }
  if (watches.includes(name)) return;
  update(sigState, { watches: [...watches, name] });
  selectFrame(sigState, sigDebug.value?.frame);
}

export const removeVariable = (sigState, name) =>
  update(sigState, { watches: sigState.value.watches.filter((x) => x !== name) });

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
  const variables = await readFrame(sigState, current, stack, top || stack[0]);
  const { registers } = sigDebug.value; // Shown until the new ones are read
  sigDebug.value = { status: "stopped", stack, ...variables, registers, crash };
  const isKnown = path in sigState.value.files && (top || !crash);
  if (isKnown) update(sigState, { file: path, moveTo: null });
  const place = formatPlace({ path: isKnown && path, line, addr });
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

function endSession(sigState) {
  session = null;
  sigDebug.value = null;
  update(sigState, { isDebugging: false });
}

// Build the firmware and connect to the MCU. Return a session, or null if the build has
// failed. connect: flashFirmware() or attachFirmware()
async function openSession(sigState, connect) {
  const log = (line) => appendLog(sigState, line);
  let info = null; // Debug info of the firmware, see getDebugInfo()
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
    await target.mcu.write32(DEMCR, CATCH_FAULTS);
    return { cpu, mcu: target.mcu, ...info, close: target.close };
  } catch (err) {
    await target.close();
    throw err;
  }
}

// Connect to the MCU and debug. connect: see openSession(). start(current) is called for the
// new session, it returns true if the CPU is stopped. error: the beginning of error messages
async function debug(sigState, connect, start, error) {
  if (sigDebug.value) return;
  sigDebug.value = { status: "starting" };
  let current = null;
  try {
    current = await openSession(sigState, connect);
    if (!current) return endSession(sigState); // Build has failed
    const isStopped = await start(current);
    session = current;
    if (isStopped) await showPlace(sigState, current);
    else sigDebug.value = { status: "running" };
    const isResumed = sigState.value.isDebugging; // After a page refresh, keep the tab the user has chosen
    update(sigState, { isDebugging: true, ...(!isResumed && { rightTab: "debug" }) });
    watch(sigState, current);
  } catch (err) {
    endSession(sigState);
    await current?.close();
    showError(sigState, `${error}: ${err.message}`);
  }
}

// Continue debugging after the page was refreshed. The MCU keeps its state: it is stopped
// or running, and breakpoints are set
export async function resumeDebug(sigState) {
  if (!sigState.value.isDebugging) return;
  appendLog(sigState, "The page was refreshed, continuing to debug");
  const start = async (current) => {
    const isHalted = await current.cpu.isHalted();
    if (isHalted) await current.cpu.halt(); // The page could be refreshed during a step
    await applyBreakpoints(sigState, current);
    return isHalted;
  };
  await debug(sigState, attachFirmware, start, "Cannot continue debugging");
}

// Build, flash and start the firmware, stop in main(). Must be called from a
// click handler, as the browser may ask to choose a device
export function startDebug(sigState) {
  const log = (line) => appendLog(sigState, line);
  const start = async (current) => {
    const { cpu, lines } = current;
    const breakpoints = listBreakpoints(sigState.value);
    log(`Debugging started, breakpoints: ${breakpoints.map(formatPlace).join(", ") || "none"}`);
    breakpoints.forEach((x) => checkBreakpoint(sigState, current, x));
    const main = lines.find((x) => x.name === "main")?.addr;
    await applyBreakpoints(sigState, current);
    if (!main) await cpu.resume();
    else if ((await cpu.runTo(main, 2000)) === null) log("The firmware did not reach main()");
    return false; // If it is stopped, watch() sees that
  };
  return debug(sigState, flashFirmware, start, "Debug failed");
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
