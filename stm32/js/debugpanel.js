// Right panel: debugger and peripherals

import { html } from "./bundle.js";
import { Caret } from "./controls.js";
import { listBreakpoints, sigDebug, togglePeripheral } from "./debug.js";
import { getMicro } from "./micro.js";
import { formatBits, formatField, getPeripherals } from "./periph.js";

const TABS = ["Debug", "Peripherals"];

// A titled part of the debug tab
const Section = ({ title, children }) => html`<div class="flex-1 min-h-0 flex flex-col border-t first:border-t-0">
  <div class="flex-none px-3 py-1 text-xs font-semibold text-neutral-400">${title}<//>
  <div class="flex-grow min-h-0 overflow-auto">${children}<//>
<//>`;

// Show the given line in the editor
function showLine(sigState, path, line) {
  const before = sigState.value.files[path].split("\n").slice(0, line - 1);
  const offset = before.reduce((sum, text) => sum + text.length + 1, 0);
  const moveTo = { path, offset, isHighlight: true, timestamp: Date.now() };
  sigState.value = { ...sigState.value, file: path, moveTo };
}

// A name, if any, and a value or a place in the source code. A click shows that place
function Row({ sigState, name, value, path, line, addr }) {
  const isKnown = typeof sigState.value.files?.[path] === "string";
  const place = path ? `${path}:${line}` : `0x${addr.toString(16)}`;
  const text = isKnown ? place : place.split("/").at(-1); // The C library has long paths
  return html`<button
    type="button"
    class="w-full flex gap-3 px-3 py-0.5 text-left font-mono text-xs enabled:hover:bg-neutral-700"
    title=${value ? `${name} = ${value}, ${place}` : place}
    disabled=${!isKnown}
    onclick=${() => showLine(sigState, path, line)}
  >
    ${name && html`<span class="flex-none">${name}<//>`}
    <span class="min-w-0 truncate ${name ? "ml-auto text-neutral-400" : ""}">${value ?? text}<//>
  <//>`;
}

function DebugTab({ sigState }) {
  const { stack = [], variables = [] } = sigDebug.value ?? {};
  return html`<div class="flex-grow min-h-0 flex flex-col">
    <${Section} title="Variables">
      ${variables.map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
    <//>
    <${Section} title="Call stack">
      ${stack.map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
    <//>
    <${Section} title="Breakpoints">
      ${listBreakpoints(sigState.value).map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
    <//>
  <//>`;
}

// A line of the peripheral tree. isOpen is not set if there is nothing to open
const TreeRow = ({ level, isOpen, onclick, title, classes, value, children }) => html`<div
  class="flex items-center gap-1.5 h-6 mx-1 pl-1 pr-2 rounded hover:bg-neutral-700/60
    ${onclick ? "cursor-pointer" : ""} ${classes}"
  title=${title}
  onclick=${onclick}
>
  <div class="flex-none self-stretch flex -mr-1.5">
    ${Array.from({ length: level }, () => html`<span class="ml-[6px] w-[10px] border-l border-neutral-700" />`)}
  <//>
  ${onclick ? html`<${Caret} isOpen=${isOpen} />` : html`<span class="flex-none w-3" />`}
  <span class="min-w-0 truncate">${children}<//>
  <span class="flex-none ml-auto pl-2 text-neutral-400">${value}<//>
<//>`;

// A register with its value, and its bit fields when open
function Register({ sigState, path, name, addr, text, isUnsafe, fields }) {
  const isOpen = !!sigState.value.openPeripherals?.[path];
  const value = sigDebug.value?.registers?.[addr];
  const note = isUnsafe ? "\nNot read, that would change the state of the peripheral" : "";
  return html`
    <${TreeRow}
      level=${1}
      isOpen=${isOpen}
      onclick=${fields.length ? () => togglePeripheral(sigState, path) : null}
      title="${name}, 0x${addr.toString(16)}\n${text}${note}"
      classes="font-mono text-xs text-neutral-300"
      value=${isUnsafe ? "not read" : value}
    >${name}<//>
    ${isOpen && fields.map((x) => html`<${TreeRow}
      level=${2}
      title="${x.name}, bits ${formatBits(x.mask)}\n${x.text}"
      classes="font-mono text-xs text-neutral-400"
      value=${Number(value) >= 0 ? formatField(Number(value), x.mask) : ""}
    >${x.name} <span class="text-neutral-600">${formatBits(x.mask)}<//><//>`)}
  `;
}

function PeripheralsTab({ sigState }) {
  const list = getPeripherals(sigState.value);
  const isStopped = sigDebug.value?.status === "stopped";
  const manual = getMicro(sigState.value.micro ?? "")?.manual;
  return html`<div class="flex-grow min-h-0 overflow-auto py-2">
    ${manual && html`<div class="px-3 pb-2 text-xs text-neutral-400">
      Reference manual: <a
        href=${manual}
        target="_blank"
        rel="noreferrer"
        class="text-teal-400 hover:underline"
      >${manual.match(/rm\d+/)[0].toUpperCase()}<//>
    <//>`}
    ${!isStopped && html`<div class="px-3 pb-2 text-xs text-neutral-500">
      ${list.length ? "Values are shown when the program is stopped"
        : sigState.value.micro ? "Build the project to see the peripherals"
        : "Select a board to see its peripherals"}
    <//>`}
    ${list.map(({ name, addr, getRegisters }) => {
      const isOpen = !!sigState.value.openPeripherals?.[name];
      return html`
        <${TreeRow}
          level=${0}
          isOpen=${isOpen}
          onclick=${() => togglePeripheral(sigState, name)}
          title="${name}, 0x${addr.toString(16)}"
          classes="text-amber-100/75"
        >${name}<//>
        ${isOpen && getRegisters().map((x) => html`<${Register}
          sigState=${sigState}
          path="${name}.${x.name}"
          ...${x}
        />`)}
      `;
    })}
  <//>`;
}

export function DebugPanel({ sigState }) {
  const tab = sigState.value.tab ?? TABS[0];
  return html`<div class="flex-grow min-h-0 flex flex-col">
    <div class="flex-none flex bg-neutral-900" role="tablist">
      ${TABS.map((name) => html`<button
        type="button"
        role="tab"
        aria-selected=${name === tab}
        class="px-4 py-2 ${name === tab
          ? "bg-neutral-800" /* The same as the panel below */
          : "text-neutral-500 hover:text-neutral-300"}"
        onclick=${() => (sigState.value = { ...sigState.value, tab: name })}
      >${name}<//>`)}
    <//>
    ${tab === "Debug" && html`<${DebugTab} sigState=${sigState} />`}
    ${tab === "Peripherals" && html`<${PeripheralsTab} sigState=${sigState} />`}
  <//>`;
}
