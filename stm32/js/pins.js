// Pins section: a table of all pins of the MCU. It shows pins that the code of the project sets up,
// and changes that code when the user chooses another function. There is no other place with the
// settings. A pin can have a name, it is a macro: #define LED1_PIN PIN('B', 0)
//
// A function of a pin is a text: "input", "output", "analog", or "USART3_TX:7", a signal with the
// number of the alternate function

import { html, signal, useEffect, useMemo } from "./bundle.js";
import { showError } from "./build.js";
import { Input, Select } from "./controls.js";
import { sigDebug } from "./debug.js";
import { shiftLines } from "./lines.js";
import { getMicro, makePin, makePinCall } from "./micro.js";
import { hasMongoose } from "./mongoose.js";
import { setText, update } from "./util.js";

const FILE = "main.c"; // New calls and names go there
const SERIES = ["f4", "f7", "g4", "h5", "h7", "l4", "n6"]; // Those that have a table

const sigTables = signal({}); // Loaded tables, by MCU series. See ../pins/update.mjs
const sigFilter = signal(""); // Text in the section title

async function loadTable(series) {
  if (!SERIES.includes(series) || sigTables.value[series]) return;
  try {
    const res = await fetch(`pins/${series}.json`);
    if (!res.ok) throw new Error(`failed to fetch: ${res.status}`);
    const table = await res.json();
    sigTables.value = { ...sigTables.value, [series]: table };
  } catch (err) {
    console.log(`Pins of ${series}:`, err.message);
  }
}

// Return a list of { pin, signals }, for example { pin: "A0", signals: ["TIM2_CH1:1", "ADC1_IN5"] }.
// Signals without a number are analog
function getPins(micro) {
  const table = sigTables.value[micro?.series];
  if (!table) return [];
  const key = micro.family + micro.model[0];
  const index = (micro.name.endsWith("q") ? table.chips[`${key}q`] : null) ?? table.chips[key];
  return Object.entries(table.pinouts[index] ?? {})
    .map(([pin, i]) => ({ pin, signals: table.signals[i].split(" ").filter(Boolean) }));
}

// Return macros: { "LED1_PIN": "PIN('B', 0)", "DEBUG_UART": "USART3" }. If there are several with
// the same name, in #if and #else, take the first one. The last macro in the file goes first
const getMacros = (text) => Object.fromEntries(Array.from(
  text.matchAll(/^#define[ \t]+(\w+)[ \t]+(\S.*?)[ \t]*(?:\/[/*].*)?$/gm), (m) => [m[1], m[2]]).reverse());

// Convert C code to the pin name: "PIN('B', 0)" or "LED1_PIN" -> "B0". It can be a variable, then
// there is no name. A macro can mean another macro
function parsePin(code, macros) {
  for (let i = 0; i < 9 && macros[code]; i++) code = macros[code];
  return code.match(/^PIN\('([A-Z])', *(\d+)\)$/)?.slice(1).join("");
}

// Return calls that set up pins: hal_gpio_init(), hal_gpio_input() and hal_gpio_output(). It is a
// list of { code, func, other, start, end }. code: how the pin is written in the call.
// other: code after the call on the same line, as in "hal_gpio_output(LED), hal_gpio_write(LED, 1);"
function listCalls(text) {
  const calls = text.matchAll(/^[ \t]*hal_gpio_(init|input|output)\((PIN\([^)]*\)|\w+)((?:,(?:[^;()]|\([^()]*\))*)?)\)[ \t]*[,;][ \t]*(.*)\n/gm);
  return Array.from(calls, (m) => {
    const [all, name, code, args, rest] = m;
    const mode = name === "init" ? args.match(/HAL_GPIO_MODE_(\w+)/)?.[1].toLowerCase() ?? "" : name;
    const signal = rest.match(/\/\/ *(\w\S*)/)?.[1] ?? "";
    const func = mode === "af" ? `${signal}:${args.match(/\d+$/)?.[0] ?? "?"}` : mode;
    const other = /^\/[/*]/.test(rest) ? "" : rest;
    return { code, func, other, start: m.index, end: m.index + all.length };
  });
}

// Return hal_uart_init(uart, tx, rx, baud) calls, a list of [uart, tx, rx]
const listUarts = (text) => Array.from(
  text.matchAll(/^[ \t]*hal_uart_init\((\w+),\s*(PIN\([^)]*\)|\w+),\s*(PIN\([^)]*\)|\w+),/gm), (m) => m.slice(1));

// Return values of HAL_ETH_PINS, a list of lists of pins. There are several with #if and #else
const listEthernetPins = (text) => Array.from(
  text.matchAll(/^#define[ \t]+HAL_ETH_PINS\b(?:.*\\\n)*.*/gm),
  ([code]) => Array.from(code.matchAll(/PIN\('([A-Z])', *(\d+)\)/g), (m) => m[1] + m[2]));

// Files that have code of the user. The Mongoose library and CMSIS do not set up pins
const isSource = (path) => /\.[ch]$/.test(path) && !/(^|\/)(mongoose\.[ch]$|cmsis[^/]*\/)/i.test(path);

const scanned = new Map(); // Results of scanFile(), by path. Only one file changes at a time

// Return what we need to know about a file: { path, text, macros, calls, uarts, ethPins, hasEthernet }
function scanFile(path, text) {
  if (scanned.get(path)?.text !== text) {
    scanned.set(path, {
      path,
      text,
      macros: getMacros(text),
      calls: listCalls(text),
      uarts: listUarts(text),
      ethPins: listEthernetPins(text),
      hasEthernet: /^[ \t]*hal_ethernet_init\(\);/m.test(text),
    });
  }
  return scanned.get(path);
}

// Find pins in all files of the project. Return:
//   sources: results of scanFile(). main.c is the last one, as the last call or name is in effect
//   calls: see listCalls(), with the pin and the path
//   names: macros of pins, { "B0": { name: "LED1_PIN", path: "main.c" } }
//   uarts: pins that hal_uart_init() sets up, { "D8": { signal: "USART3_TX", path: "main.c" } }
//   ethernet: a list of pins that hal_ethernet_init() sets up
function scanProject(files, micro) {
  const sources = Object.keys(files)
    .filter((path) => isSource(path) && typeof files[path] === "string")
    .filter((path) => path !== "mongoose/net.c" || hasMongoose(files)) // Not built without Mongoose
    .sort((a, b) => (a === FILE) - (b === FILE))
    .map((path) => scanFile(path, files[path]));
  const shared = Object.assign({}, ...sources.map((x) => x.macros));
  const names = {};
  const uarts = {};
  const calls = [];
  for (const { path, macros, ...source } of sources) {
    const all = { ...shared, ...macros };
    for (const [name, code] of Object.entries(macros)) names[parsePin(code, {})] = { name, path };
    for (const x of source.calls) calls.push({ ...x, path, pin: parsePin(x.code, all) });
    for (const [uart, ...pins] of source.uarts) {
      pins.forEach((code, i) => {
        uarts[parsePin(code, all)] = { signal: `${all[uart] ?? uart}_${["TX", "RX"][i]}`, path };
      });
    }
  }
  // In hal.h of H5, the first value is for H5E5, see HAL_ETH_CLK_OUT there
  const ethPins = sources.findLast((x) => x.ethPins.length > 0)?.ethPins.at(micro?.family === "e5" ? 0 : -1);
  const ethernet = (sources.some((x) => x.hasEthernet) && ethPins) || [];
  return { sources, calls: calls.filter((x) => x.pin), names, uarts, ethernet };
}

// Return the offset for a new call: in main(), after other pins or after hal_clock_init(), before
// the first block with { }
function findPlace(text = "") {
  const main = text.match(/^int\s+main\s*\([^)]*\)\s*\{.*\n/m);
  if (!main) throw new Error(`no main() in ${FILE}`);
  const start = main.index + main[0].length;
  const [setup] = text.slice(start).split(/[{}]/, 1);
  const last = [...setup.matchAll(/^[ \t]*hal_(clock_init|gpio_(init|input|output))\([^;]*\);.*\n/gm)].at(-1);
  return start + (last ? last.index + last[0].length : 0);
}

// Replace whole lines of a file between the offsets. project: { files, breakpoints }, return a new one
function replaceLines({ files, breakpoints }, path, start, end, added) {
  const text = files[path];
  const count = (s) => s.split("\n").length - 1;
  const at = (row) => ({ row, column: 0 });
  const row = count(text.slice(0, start));
  let lines = breakpoints[path] ?? [];
  lines = shiftLines(lines, { action: "remove", start: at(row), end: at(count(text.slice(0, end))) });
  lines = shiftLines(lines, { action: "insert", start: at(row), end: at(row + count(added)) });
  return {
    files: { ...files, [path]: text.slice(0, start) + added + text.slice(end) },
    breakpoints: { ...breakpoints, [path]: lines },
  };
}

// Set a function of the pin, "" for none. project: { files, breakpoints }. Return a new one, with
// the place of the change: { files, breakpoints, path, offset }
function setPin(project, micro, pin, func) {
  const { calls, names } = scanProject(project.files, micro);
  const call = calls.findLast((x) => x.pin === pin);
  const path = call?.path ?? FILE;
  const start = call?.start ?? findPlace(project.files[FILE]);
  const name = names[pin];
  const isVisible = name && (name.path === FILE || name.path.endsWith(".h")); // In main.c
  const added = (func && makePinCall(micro, call?.code ?? (isVisible ? name.name : pin), func)) +
    (call?.other ? `  ${call.other}\n` : "");
  return { ...replaceLines(project, path, start, call?.end ?? start, added), path, offset: start };
}

// Set a name of the pin, "" for none, and use it instead of PIN('B', 0). project and the returned
// value are the same as in setPin()
function setName(project, micro, pin, name) {
  const { sources, calls, names, uarts } = scanProject(project.files, micro);
  const has = (word) => ({ text }) => new RegExp(`\\b${word}\\b`).test(text);
  if (name && !/^[A-Za-z_]\w*$/.test(name)) throw new Error(`"${name}" is not a valid name`);
  if (name && sources.some(has(name))) throw new Error(`${name} is already used`);
  const old = names[pin];
  if (old) {
    const { path } = old;
    const text = project.files[path];
    const [line] = text.match(new RegExp(`^#define[ \\t]+${old.name}[ \\t].*\\n?`, "m"));
    const start = text.indexOf(line);
    const { files, breakpoints } = name ? project : replaceLines(project, path, start, start + line.length, "");
    const changed = { ...files };
    const condition = new RegExp(`^[ \\t]*#[ \\t]*(\\w*if\\w*\\b.*|undef[ \\t]+|define[ \\t]+)\\b${old.name}\\b`, "m");
    // Other files can use a name from a header
    for (const x of sources.filter((x) => x.path === path || path.endsWith(".h"))) {
      if (!name && condition.test(files[x.path])) {
        throw new Error(`${old.name} is used by the preprocessor in ${x.path}, remove it there`);
      }
      changed[x.path] = files[x.path].replace(new RegExp(`\\b${old.name}\\b`, "g"), name || makePin(pin));
    }
    return { files: changed, breakpoints, path, offset: start };
  }
  // Add it to the file that sets up the pin, after other pins, or after #include. Code above can't use it
  const path = calls.findLast((x) => x.pin === pin)?.path ?? uarts[pin]?.path ?? FILE;
  const text = project.files[path];
  const last = [...text.matchAll(/^#define[ \t]+\w+[ \t]+PIN\('[A-Z]', *\d+\)[ \t]*(\/[/*].*)?\n/gm)].at(-1) ??
    [...text.matchAll(/^#include.*\n/gm)].at(-1);
  const start = last ? last.index + last[0].length : 0;
  const uses = new RegExp(`\\bPIN\\('${pin[0]}', *${pin.slice(1)}\\)`, "g");
  const files = { ...project.files, [path]: text.slice(0, start) + text.slice(start).replace(uses, name) };
  const added = `#define ${name} ${makePin(pin)}\n`;
  return { ...replaceLines({ ...project, files }, path, start, start, added), path, offset: start };
}

// Change the project as the user asks. change: function that calls setPin() or setName() with the
// given project. Return false on error
function changeProject(sigState, pin, change) {
  const { files, breakpoints = {} } = sigState.value;
  try {
    const { path, offset, ...project } = change({ files, breakpoints });
    update(sigState, project);
    setText(sigState, path, project.files[path], offset);
    return true;
  } catch (err) {
    showError(sigState, `Can't set up P${pin}: ${err.message}`);
    return false;
  }
}

// A row of the table. name: macro of the pin. chosen: function in the code. uart: signal that
// hal_uart_init() sets up. isEthernet: hal_ethernet_init() sets up the pin. These pins and SWD can't
// be changed here: the functions would change them back, and without SWD, which works after reset,
// the debugger would lose the MCU
function Pin({ sigState, pin, signals, name = "", chosen, uart, isEthernet, isEditable }) {
  const find = (regexp) => signals.find((x) => regexp.test(x));
  const fixed = uart ? signals.find((x) => x.startsWith(`${uart}:`)) ?? `${uart}:?`
    : isEthernet ? find(/^ETH1?_RMII_/) ?? find(/^ETH/) ?? "ETH:?"
    : find(/SW(DIO|CLK):/);
  const func = uart || isEthernet ? fixed : chosen ?? fixed ?? "";
  const analog = signals.filter((x) => !x.includes(":")).join(", ");
  const options = [
    ["", "unset"],
    ["input", "input"],
    ["output", "output"],
    ["analog", analog ? `analog: ${analog}` : "analog"],
    ...signals.filter((x) => x.includes(":")).map((x) => [x, x.split(":")[0]]),
  ];
  // The user can write the code without the name of the signal
  const [signal, number] = func.split(":");
  const isKnown = options.some(([x]) => x === func);
  if (!isKnown) options.push([func, signal || `AF${number}`]);
  const change = (set, value) =>
    changeProject(sigState, pin, (project) => set(project, getMicro(sigState.value.micro), pin, value));
  const onchange = (ev) => {
    if (!change(setPin, ev.target.value)) ev.target.value = func;
  };
  const onrename = (ev) => {
    const value = ev.target.value.trim();
    ev.target.value = value === name || change(setName, value) ? value : name;
  };
  return html`<div
    class="flex items-center gap-1.5 h-[22px] px-3 hover:bg-hover font-mono text-xs
      ${func ? "text-green-400" : "text-faint"}"
  >
    <span class="flex-none w-12">P${pin}<//>
    <${Input}
      classes="flex-1 min-w-0"
      height="h-5"
      aria-label=${`Name of P${pin}`}
      spellcheck="false"
      value=${name}
      disabled=${!isEditable}
      onchange=${onrename}
    />
    <${Select}
      classes="flex-none w-26 truncate"
      isSmall
      aria-label=${`Function of P${pin}`}
      options=${options}
      value=${func}
      disabled=${!isEditable || func === fixed}
      onchange=${onchange}
    />
  <//>`;
}

export const PinsTitle = () => html`Pins
  <${Input}
    classes="flex-none w-18 text-xs font-normal normal-case"
    placeholder="filter"
    aria-label="Filter pins"
    spellcheck="false"
    value=${sigFilter.value}
    oninput=${(ev) => (sigFilter.value = ev.target.value)}
  />`;

export function Pins({ sigState }) {
  const { files, micro: name } = sigState.value;
  const micro = getMicro(name ?? "");
  const filter = sigFilter.value.trim().toLowerCase();
  const isEditable = typeof files[FILE] === "string" && !sigDebug.value;

  useEffect(() => {
    loadTable(micro?.series);
  }, [micro?.series]);

  const pins = useMemo(() => getPins(micro), [name, sigTables.value]);
  const { calls, names, uarts, ethernet } = useMemo(() => scanProject(files, micro), [files, name]);
  const funcs = Object.fromEntries(calls.map((x) => [x.pin, x.func]));
  // There are thousands of options. Do not make them again after every key press in the editor
  const rows = useMemo(() => pins
    .filter(({ pin, signals }) => [`p${pin}`, names[pin]?.name ?? "", ...signals]
      .some((x) => x.toLowerCase().includes(filter)))
    .map(({ pin, signals }) => html`<${Pin}
      key=${pin}
      sigState=${sigState}
      pin=${pin}
      signals=${signals}
      name=${names[pin]?.name}
      chosen=${funcs[pin]}
      uart=${uarts[pin]?.signal}
      isEthernet=${ethernet.includes(pin)}
      isEditable=${isEditable}
    />`), [pins, JSON.stringify([funcs, uarts, names, ethernet]), filter, isEditable]);

  if (!micro) return null;
  if (!SERIES.includes(micro.series)) {
    return html`<div class="px-3 text-xs text-faint">No pin data for this MCU<//>`;
  }
  return html`<div class="flex-grow min-h-0 overflow-auto pb-2">${rows}<//>`;
}
