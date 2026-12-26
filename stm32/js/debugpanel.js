// Right panel: history, peripherals, debugger and AI agent

import { AgentPanel, AgentTitle } from "./agentpanel.js";
import { html } from "./bundle.js";
import { Caret, Indent, Link } from "./controls.js";
import { listBreakpoints, sigDebug, togglePeripheral } from "./debug.js";
import { HistoryPanel, HistoryTitle } from "./history.js";
import { getMicro } from "./micro.js";
import { Panels } from "./panel.js";
import { formatBits, formatField, getPeripherals } from "./periph.js";
import { formatPlace, hex, showText } from "./util.js";

// Show the given line in the editor
function showLine(sigState, path, line) {
  const before = sigState.value.files[path].split("\n").slice(0, line - 1);
  showText(sigState, path, before.reduce((sum, text) => sum + text.length + 1, 0));
}

// A name, if any, and a value or a place in the source code. A click shows that place
function Row({ sigState, name, value, path, line, addr }) {
  const isKnown = typeof sigState.value.files[path] === "string";
  const place = formatPlace({ path, line, addr });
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
  <${Indent} level=${level} />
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
      title="${name}, ${hex(addr)}\n${text}${note}"
      classes="font-mono text-xs"
      value=${isUnsafe ? "not read" : value}
    >${name} <span class="text-faint">${hex(addr)}<//><//>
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
    manual: <${Link} href=${manual}>${manual.match(/rm\d+/)[0].toUpperCase()}<//>
  <//>`;
}

function Peripherals({ sigState }) {
  return html`<div class="flex-grow min-h-0 overflow-auto pb-2">
    ${getPeripherals(sigState.value).map(({ name, addr, getRegisters }) => {
      const isOpen = !!sigState.value.openPeripherals?.[name];
      return html`
        <${TreeRow}
          level=${0}
          isOpen=${isOpen}
          onclick=${() => togglePeripheral(sigState, name)}
          title="${name}, ${hex(addr)}"
        >${name} <span class="text-xs text-faint">${hex(addr)}<//><//>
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
        title: html`<${HistoryTitle} sigState=${sigState} />`,
        content: html`<${HistoryPanel} sigState=${sigState} />`,
      },
      {
        name: "debugPeripherals",
        title: html`Peripherals<${ManualLink} sigState=${sigState} />`,
        size: 12,
        content: html`<${Peripherals} sigState=${sigState} />`,
      },
      section("debugVariables", "Variables", variables),
      section("debugStack", "Call stack", stack, crash && `Crashed: ${crash}`),
      section("debugBreakpoints", "Breakpoints", listBreakpoints(sigState.value)),
      {
        name: "debugAgent",
        title: html`<${AgentTitle} />`,
        size: 25,
        content: html`<${AgentPanel} sigState=${sigState} />`,
      },
    ]} />
  <//>`;
}
