// Right panel: debugger, peripherals and AI agent

import { AgentPanel, AgentTitle } from "./agentpanel.js";
import { html } from "./bundle.js";
import { Caret } from "./controls.js";
import { listBreakpoints, sigDebug, togglePeripheral } from "./debug.js";
import { getMicro } from "./micro.js";
import { Panels } from "./panel.js";
import { formatBits, formatField, getPeripherals } from "./periph.js";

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
    class="w-full flex gap-3 px-3 py-0.5 text-left font-mono text-xs enabled:hover:bg-hover"
    title=${value ? `${name} = ${value}, ${place}` : place}
    disabled=${!isKnown}
    onclick=${() => showLine(sigState, path, line)}
  >
    ${name && html`<span class="flex-none">${name}<//>`}
    <span class="min-w-0 truncate ${name ? "ml-auto text-muted" : ""}">${value ?? text}<//>
  <//>`;
}

// Variables, calls or breakpoints. error: text to show above them
const Rows = ({ sigState, list, error }) => html`<div class="flex-grow min-h-0 overflow-auto">
  ${error && html`<div class="px-3 pb-1 text-xs text-red-400">${error}<//>`}
  ${list.map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
<//>`;

// A line of the peripheral tree. isOpen is not set if there is nothing to open
const TreeRow = ({ level, isOpen, onclick, title, classes, value, children }) => html`<div
  class="flex items-center gap-1.5 h-[22px] px-2 hover:bg-hover
    ${onclick ? "cursor-pointer" : ""} ${classes ?? ""}"
  title=${title}
  onclick=${onclick}
>
  <div class="flex-none self-stretch flex -mr-1.5">
    ${Array.from({ length: level }, () => html`<span class="ml-[6px] w-[10px] border-l border-edge/60" />`)}
  <//>
  ${onclick ? html`<${Caret} isOpen=${isOpen} />` : html`<span class="flex-none w-3" />`}
  <span class="min-w-0 truncate">${children}<//>
  <span class="flex-none ml-auto pl-2 text-muted">${value}<//>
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
      classes="font-mono text-xs"
      value=${isUnsafe ? "not read" : value}
    >${name}<//>
    ${isOpen && fields.map((x) => html`<${TreeRow}
      level=${2}
      title="${x.name}, bits ${formatBits(x.mask)}\n${x.text}"
      classes="font-mono text-xs text-muted"
      value=${Number(value) >= 0 ? formatField(Number(value), x.mask) : ""}
    >${x.name} <span class="text-faint">${formatBits(x.mask)}<//><//>`)}
  `;
}

// Link to the reference manual of the selected MCU, shown in the section title
function ManualLink({ sigState }) {
  const manual = getMicro(sigState.value.micro ?? "")?.manual;
  return manual && html`<span class="font-normal normal-case text-muted">
    manual: <a
      href=${manual}
      target="_blank"
      rel="noreferrer"
      class="text-link hover:underline"
    >${manual.match(/rm\d+/)[0].toUpperCase()}<//>
  <//>`;
}

function Peripherals({ sigState }) {
  const list = getPeripherals(sigState.value);
  const isStopped = sigDebug.value?.status === "stopped";
  return html`<div class="flex-grow min-h-0 overflow-auto pb-2">
    ${!isStopped && html`<div class="px-3 pb-2 text-xs text-muted">
      ${list.length ? "Stop the program to see values"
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

// Sections of the right panel, from top to bottom
export function DebugPanel({ sigState }) {
  const { stack = [], variables = [], crash } = sigDebug.value ?? {};
  const section = (name, title, list, error) => (
    { name, title, size: 12, content: html`<${Rows} sigState=${sigState} list=${list} error=${error} />` });
  return html`<div class="flex-grow min-h-0 flex flex-col bg-panel">
    <${Panels} sigState=${sigState} panels=${[
      {
        title: html`Peripherals<${ManualLink} sigState=${sigState} />`,
        content: html`<${Peripherals} sigState=${sigState} />`,
      },
      section("debugVariables", "Variables", variables),
      section("debugStack", "Call stack", stack, crash && `Crashed: ${crash}`),
      section("debugBreakpoints", "Breakpoints", listBreakpoints(sigState.value)),
      {
        name: "debugAgent",
        title: html`<${AgentTitle} />`,
        size: 40,
        content: html`<${AgentPanel} sigState=${sigState} />`,
      },
    ]} />
  <//>`;
}
