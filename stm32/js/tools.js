// Tools for Claude: what it can do in the IDE. See agent.js

import { buildProject, isGenerated } from "./build.js";
import { pauseOrContinue, listBreakpoints, sigDebug, startDebug, step, stopDebug, toggleBreakpoint, togglePeripheral } from "./debug.js";
import { usesClang } from "./make.js";
import { formatField, getPeripherals } from "./periph.js";
import { searchFiles } from "./search.js";
import { addFile } from "./sidebar.js";
import { flashProject } from "./toolbar.js";

const MAX_LINES = 400; // Of a file, in one call. Claude reads 50000 characters at once
const MAX_ITEMS = 300; // File names, in one call
const MAX_MATCHES = 50; // Search results
const MAX_LOGS = 100;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const countLines = (text) => text.split("\n").length;

// Files changed by Claude: { path: { before, after, lines } }. before: the old text, undefined
// for a new file. lines: the old breakpoints
let changes = {};
export const clearChanges = () => (changes = {});

// The user can undo the changes, if nobody has changed these files after that
export function canUndo({ files = {} }) {
  const paths = Object.keys(changes);
  return paths.length > 0 && !sigDebug.value && paths.every((x) => files[x] === changes[x].after);
}

// Bring back the files as they were before the changes. Return their names
export function undoChanges(sigState) {
  const files = { ...sigState.value.files };
  const breakpoints = { ...sigState.value.breakpoints };
  const paths = Object.keys(changes);
  for (const path of paths) {
    files[path] = changes[path].before;
    breakpoints[path] = changes[path].lines;
    if (files[path] === undefined) delete files[path];
  }
  const file = sigState.value.file in files ? sigState.value.file : "";
  sigState.value = { ...sigState.value, files, breakpoints, file, moveTo: null, isStale: true };
  clearChanges();
  return paths;
}

function getText({ files = {} }, path) {
  if (typeof files[path] !== "string") throw new Error(`There is no text file ${path}`);
  return files[path];
}

// Return a regular expression that finds a text. Claude reads files from the page, where several
// spaces inside a line look like one, and several empty lines, too
function makePattern(text) {
  const parts = text.split(/(\n{2,}|\n|[ \t]+)/).map((x) => {
    if (/^\n\n/.test(x)) return "(?:[ \\t]*\\n){2,}";
    if (x === "\n") return "[ \\t]*\\n";
    return /^[ \t]/.test(x) ? "[ \\t]+" : x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  return new RegExp(parts.join(""), "g");
}

// Change a file, and show the change in the editor. offset: where it is
function setText(sigState, path, text, offset, lines) {
  const { files, breakpoints = {} } = sigState.value;
  const old = { before: files[path], lines: breakpoints[path] ?? [] };
  // If the user has edited the file after Claude, undo must keep that
  const isSame = changes[path]?.after === files[path];
  changes[path] = { ...(isSame ? changes[path] : old), after: text };
  sigState.value = {
    ...sigState.value,
    files: { ...files, [path]: text },
    breakpoints: { ...breakpoints, [path]: lines ?? old.lines },
    file: path,
    moveTo: { path, offset, isHighlight: true, timestamp: Date.now() },
    isEdited: true,
    isStale: true,
  };
}

function checkEditable(path) {
  if (isGenerated(path)) throw new Error(`${path} is read-only, it is not a part of the project`);
  if (sigDebug.value) throw new Error("Files can't be changed while debugging, stop the debugger first");
}

function checkProject({ micro }) {
  if (!micro) throw new Error("No board is selected, the user must select it in the toolbar");
}

function checkBuildable({ micro, files }) {
  checkProject({ micro });
  if (!usesClang(files?.Makefile ?? "")) throw new Error("The Makefile must use clang");
}

function checkNotDebugging() {
  if (sigDebug.value) throw new Error("Stop the debugger first");
}

const formatLogs = (logs) =>
  logs.map(({ text, isSerial }) => (isSerial ? `[serial] ${text}` : text)).join("\n");

// Do something, return what was printed to the console meanwhile
async function captureLogs(sigState, fn) {
  const last = sigState.value.logs?.at(-1)?.id ?? 0;
  await fn();
  return formatLogs((sigState.value.logs ?? []).filter(({ id }) => id > last));
}

// Return the state of the debugger as text
function describeDebugger() {
  const { status = "off", stack = [], variables = [], crash } = sigDebug.value ?? {};
  if (status !== "stopped") return `The debugger is ${status}`;
  const place = ({ path, line, addr }) => (path ? `${path}:${line}` : `0x${addr.toString(16)}`);
  return [
    `The program ${crash ? `has crashed: ${crash}` : "is stopped"}. Call stack:`,
    ...stack.map((x) => `${x.name ?? "?"} at ${place(x)}`),
    "Global and static variables:",
    ...variables.map((x) => `${x.name} = ${x.value}`),
  ].join("\n");
}

const canStep = ["stopped"];
const isStarted = ["running", "stopped"];

// Debugger commands: [states in which it works, function]
const COMMANDS = {
  start: [["off"], startDebug],
  stop: [isStarted, stopDebug],
  pause: [["running"], pauseOrContinue],
  continue: [canStep, pauseOrContinue],
  step_over: [canStep, (sigState) => step(sigState, false)],
  step_into: [canStep, (sigState) => step(sigState, true)],
  state: [["off", "starting", ...isStarted], () => {}],
};

async function runDebugger(sigState, { command }) {
  const [states, fn] = COMMANDS[command] ?? [];
  const status = sigDebug.value?.status ?? "off";
  if (!fn) throw new Error(`Unknown command ${command}`);
  if (!states.includes(status)) throw new Error(`Can't do that, the debugger is ${status}`);
  if (command === "start") checkBuildable(sigState.value);
  const logs = await captureLogs(sigState, async () => {
    await fn(sigState);
    // Give the program some time to stop at a breakpoint
    for (let i = 0; i < 20 && sigDebug.value?.status === "running"; i++) await sleep(100);
  });
  return `${logs}\n${describeDebugger()}`.trim();
}

async function readPeripheral(sigState, { peripheral, register }) {
  if (sigDebug.value?.status !== "stopped") throw new Error("Stop the program in the debugger first");
  const found = getPeripherals(sigState.value).find((x) => x.name === peripheral);
  if (!found) throw new Error(`There is no ${peripheral}`);
  if (!sigState.value.openPeripherals?.[peripheral]) await togglePeripheral(sigState, peripheral);
  const values = sigDebug.value?.registers ?? {};
  const list = found.getRegisters().filter((x) => !register || x.name === register);
  if (!list.length) throw new Error(`There is no register ${register} in ${peripheral}`);
  return list.map(({ name, addr, text, fields, isUnsafe }) => {
    const value = isUnsafe ? "not read, that would change its state" : values[addr] ?? "not read";
    const bits = register && Number(value) >= 0
      ? fields.map((x) => `\n  ${x.name} = ${formatField(Number(value), x.mask)} (${x.text})`)
      : [];
    return `${name} = ${value} (${text})${bits.join("")}`;
  }).join("\n");
}

const string = (description) => ({ type: "string", description });
const integer = (description) => ({ type: "integer", description });

// Each tool is { name, description, properties, required, title, needsApproval, run }.
// properties: the input, as in JSON schema. title(input): shown in the chat.
// needsApproval(input): ask the user first. run(sigState, input): returns text for Claude
export const TOOLS = [
  {
    name: "list_files",
    description: "List files of the project. Without a folder, CMSIS files are only counted.",
    properties: { folder: string("List only this folder, for example cmsis_stm32/Include") },
    required: [],
    title: ({ folder }) => `List files${folder ? ` in ${folder}` : ""}`,
    run: ({ value: { files = {} } }, { folder }) => {
      const prefix = folder ? folder.replace(/\/*$/, "/") : "";
      const paths = Object.keys(files).filter((x) => x.startsWith(prefix)).sort();
      const shown = folder ? paths : paths.filter((x) => !x.startsWith("cmsis_"));
      const rest = paths.length - Math.min(shown.length, MAX_ITEMS);
      return [...shown.slice(0, MAX_ITEMS), rest ? `and ${rest} more, not shown` : ""].join("\n");
    },
  },
  {
    name: "read_file",
    description: `Read a text file, up to ${MAX_LINES} lines. CMSIS headers are long: search first,
      then read the lines you need. Use search to get line numbers.`,
    properties: { path: string("File name"), first_line: integer("1 by default"), last_line: integer("The last one by default") },
    required: ["path"],
    title: ({ path = "a file" }) => `Read ${path}`,
    run: ({ value }, { path, first_line = 1, last_line = Infinity }) => {
      const lines = getText(value, path).split("\n");
      const first = Math.max(first_line, 1) - 1;
      const shown = lines.slice(first, Math.min(last_line, first + MAX_LINES));
      // No line numbers: when something is before the indentation, Claude does not see it
      return `Lines ${first + 1}-${first + shown.length} of ${lines.length}:\n${shown.join("\n")}`;
    },
  },
  {
    name: "search",
    description: `Find a text in all files, ignoring case. Returns up to ${MAX_MATCHES} lines,
      the project files go first, then the CMSIS header of the selected MCU.`,
    properties: { text: string("Text to find, not a regular expression") },
    required: ["text"],
    title: ({ text = "" }) => `Search for ${text}`,
    run: ({ value }, { text }) => {
      if (!text.trim()) throw new Error("The text is empty");
      const found = searchFiles(value.files ?? {}, text, value.micro).slice(0, MAX_MATCHES);
      return found.map((x) => `${x.path}:${x.row + 1}: ${x.line.slice(0, 200)}`).join("\n") || "Not found";
    },
  },
  {
    name: "edit_file",
    description: "Replace a part of a project file. old_text must be in the file exactly once.",
    properties: {
      path: string("File name"),
      old_text: string("Text to replace"),
      new_text: string("Text to put there"),
    },
    required: ["path", "old_text", "new_text"],
    title: ({ path = "a file" }) => `Edit ${path}`,
    run: (sigState, { path, old_text, new_text }) => {
      checkEditable(path);
      const text = getText(sigState.value, path);
      const found = old_text.trim() ? [...text.matchAll(makePattern(old_text))] : [];
      if (!found.length) throw new Error("old_text is not in the file");
      if (found.length > 1) throw new Error("old_text is in the file more than once");
      const offset = found[0].index;
      const end = offset + found[0][0].length;
      // Breakpoints below the change stay at the same code
      const lastLine = countLines(text.slice(0, end));
      const delta = countLines(new_text) - countLines(found[0][0]);
      const lines = (sigState.value.breakpoints?.[path] ?? []).map((x) => (x > lastLine ? x + delta : x));
      setText(sigState, path, text.slice(0, offset) + new_text + text.slice(end), offset, lines);
    },
  },
  {
    name: "write_file",
    description: "Create a file, or replace the whole text of a project file.",
    properties: { path: string("File name, can have folders"), text: string("Text of the file") },
    required: ["path", "text"],
    title: ({ path = "a file" }) => `Write ${path}`,
    run: (sigState, { path, text }) => {
      checkEditable(path);
      const { files = {} } = sigState.value;
      checkProject(sigState.value);
      const isNew = !Object.hasOwn(files, path);
      const error = addFile(sigState, path);
      if (error) throw new Error(error);
      setText(sigState, path, text, 0);
      if (isNew) changes[path].before = undefined; // Not the empty file made by addFile()
    },
  },
  {
    name: "build",
    description: "Build the firmware with make and clang. Returns the output of the build.",
    properties: {},
    required: [],
    title: () => "Build",
    run: async (sigState) => {
      checkBuildable(sigState.value);
      checkNotDebugging();
      const logs = await captureLogs(sigState, () => buildProject(sigState));
      return logs || "The firmware is up to date";
    },
  },
  {
    name: "flash",
    description: `Build the firmware if needed, write it to the board and start it. Returns what
      was printed meanwhile, with the first lines of the serial log.`,
    properties: {},
    required: [],
    title: () => "Flash the board",
    needsApproval: () => true,
    run: (sigState) => {
      checkBuildable(sigState.value);
      checkNotDebugging();
      return captureLogs(sigState, async () => {
        await flashProject(sigState);
        await sleep(2000);
      });
    },
  },
  {
    name: "read_logs",
    description: `Read the last ${MAX_LOGS} lines of the console: messages of the IDE, and the
      output of the firmware, marked with [serial].`,
    properties: { wait_seconds: integer("Wait before reading, 10 at most") },
    required: [],
    title: () => "Read logs",
    run: async (sigState, { wait_seconds = 0 }) => {
      await sleep(Math.min(wait_seconds, 10) * 1000);
      return formatLogs((sigState.value.logs ?? []).slice(-MAX_LOGS)) || "The console is empty";
    },
  },
  {
    name: "debugger",
    description: `Control the debugger. start builds and flashes the firmware, and stops in main().
      state changes nothing. If the program is stopped, returns the call stack and variables.
      Files can't be changed while the debugger works.`,
    properties: { command: { type: "string", enum: Object.keys(COMMANDS) } },
    required: ["command"],
    title: ({ command = "" }) => `Debugger: ${String(command).replace("_", " ")}`,
    needsApproval: ({ command }) => command === "start",
    run: runDebugger,
  },
  {
    name: "set_breakpoint",
    description: "Set or remove a breakpoint. Returns all breakpoints.",
    properties: {
      path: string("File name"),
      line: integer("Line number, from 1"),
      is_set: { type: "boolean", description: "false removes the breakpoint" },
    },
    required: ["path", "line", "is_set"],
    title: ({ path, line, is_set }) =>
      path ? `${is_set ? "Set" : "Remove"} breakpoint ${path}:${line}` : "Breakpoint",
    run: (sigState, { path, line, is_set }) => {
      if (line < 1 || line > countLines(getText(sigState.value, path))) throw new Error("No such line");
      const isSet = !!sigState.value.breakpoints?.[path]?.includes(line);
      if (isSet !== is_set) toggleBreakpoint(sigState, path, line);
      const list = listBreakpoints(sigState.value).map((x) => `${x.path}:${x.line}`);
      return `Breakpoints: ${list.join(", ") || "none"}`;
    },
  },
  {
    name: "read_registers",
    description: `Read registers of a peripheral. The program must be stopped in the debugger.
      With a register name, returns its bit fields, too.`,
    properties: { peripheral: string("For example GPIOA"), register: string("For example MODER") },
    required: ["peripheral"],
    title: ({ peripheral = "", register }) => `Read ${peripheral}${register ? `.${register}` : ""}`,
    run: readPeripheral,
  },
];

// Check the input of a tool, as Claude can make mistakes
export function checkInput({ properties, required }, input) {
  for (const name of required) if (!(name in input)) throw new Error(`${name} is missing`);
  for (const [name, value] of Object.entries(input)) {
    const type = properties[name]?.type;
    const isValid = type === "integer" ? Number.isInteger(value) : typeof value === type;
    if (!isValid) throw new Error(type ? `${name} must be ${type}` : `unknown input ${name}`);
  }
}
