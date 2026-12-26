// Right panel: history, peripherals, debugger and AI agent

import { AgentPanel, AgentTitle } from "./agentpanel.js";
import { html } from "./bundle.js";
import { AddField, Caret, DeleteButton, Indent, Link } from "./controls.js";
import {
  addVariable, deleteLocal, listBreakpoints, listLocals, removeVariable, selectFrame, setFormat, sigDebug,
  togglePeripheral, toggleVariable,
} from "./debug.js";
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

const isText = (sigState, path) => typeof sigState.value.files[path] === "string";

// A place in the source code, with a name, if any. A click shows that place. onselect: what
// else to do on a click
function Row({ sigState, name, path, line, addr, isSelected, onselect }) {
  const isKnown = isText(sigState, path);
  const place = formatPlace({ path, line, addr });
  const text = isKnown ? place : place.split("/").at(-1); // The C library has long paths
  const onclick = () => {
    showLine(sigState, path, line);
    onselect?.();
  };
  return html`<button
    type="button"
    class="w-full flex gap-3 px-3 py-0.5 text-left font-mono text-xs
      ${isSelected ? "bg-selected" : "enabled:hover:bg-hover"}"
    title=${place}
    disabled=${!isKnown}
    onclick=${onclick}
  >
    ${name && html`<span class="flex-none">${name}<//>`}
    <span class="min-w-0 truncate ${name ? "ml-auto text-muted" : ""}">${text}<//>
  <//>`;
}

// Calls or breakpoints. error: text to show above them
const Rows = ({ sigState, list, error }) => html`<div class="flex-grow min-h-0 overflow-auto">
  ${error && html`<div class="px-3 pb-1 text-xs text-red-400">${error}<//>`}
  ${list.map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
<//>`;

// Selector of the format of a variable, looks like a plain text
const FormatSelect = ({ sigState, id, name, format, formats }) => html`<select
  class="flex-none w-[4ch] appearance-none bg-transparent outline-none cursor-pointer text-faint
    group-hover:text-ink"
  title="Format"
  aria-label="Format of ${name}"
  onclick=${(ev) => ev.stopPropagation() /* It is not a click on the variable */}
  onchange=${(ev) => setFormat(sigState, id, ev.target.value)}
>
  ${formats.map((x) => html`<option class="bg-panel text-ink" value=${x} selected=${x === format}>${x}<//>`)}
<//>`;

// A variable with its value, and its members when open. node: see readVariables(). A click opens
// it, or shows where it is defined if there is nothing to open. Members do not have onremove.
// If the panel is narrow, the address is cut first, then the value, and then the name
function Variable({ sigState, node, level = 0, onremove }) {
  const { id, name, where, value, path, line, format, formats = [], children } = node;
  const isOpen = !!sigState.value.openVariables?.[id];
  const onclick = children ? () => toggleVariable(sigState, id)
    : isText(sigState, path) ? () => showLine(sigState, path, line)
    : null;
  return html`
    <div
      class="group flex items-center gap-1.5 h-[22px] px-2 hover:bg-hover ${onclick ? "cursor-pointer" : ""}"
      title="${name}${where ? `, ${where}` : ""}${value ? `\n${value}` : ""}${path ? `\n${path}:${line}` : ""}"
      onclick=${onclick}
    >
      <${Indent} level=${level} />
      ${children ? html`<${Caret} isOpen=${isOpen} />` : html`<span class="flex-none w-3" />`}
      <span class="min-w-0 truncate">${name}<//>
      <span class="min-w-0 truncate text-faint" style="flex-shrink: 10000">${where}<//>
      <span class="min-w-0 truncate ml-auto text-muted" style="flex-shrink: 100">${value}<//>
      ${formats.length > 1
        ? html`<${FormatSelect} ...${{ sigState, id, name, format, formats }} />`
        : html`<span class="flex-none w-[4ch]" />`}
      ${onremove
        ? html`<${DeleteButton} label="Delete ${name}" onclick=${onremove} isAlwaysShown />`
        : html`<span class="flex-none w-3" />`}
    <//>
    ${isOpen && children?.map((x) => html`<${Variable} sigState=${sigState} node=${x} level=${level + 1} />`)}
  `;
}

// Parameters and local variables of the selected function, then variables added by the user
function Variables({ sigState }) {
  const { files, watches = [] } = sigState.value;
  const { locals = [], globals } = sigDebug.value ?? {};
  // Without the debugger, or while the firmware is running, there are no values
  const find = (name) => globals &&
    ([...locals, ...globals].find((x) => x.name === name) ?? { value: "no such variable" });
  return html`<div class="flex-grow min-h-0 overflow-auto pb-2 font-mono text-xs">
    ${listLocals(sigState.value).map((x) => html`<${Variable}
      sigState=${sigState}
      node=${x}
      onremove=${() => deleteLocal(sigState, x.name)}
    />`)}
    ${watches.map((name) => html`<${Variable}
      sigState=${sigState}
      node=${{ ...find(name), name }}
      onremove=${() => removeVariable(sigState, name)}
    />`)}
    ${Object.keys(files).length > 0 && html`<${AddField}
      classes="pl-[26px] pr-2"
      placeholder="add variable, e.g. s_ticks"
      label="Variable name"
      onadd=${(name) => addVariable(sigState, name)}
    />`}
  <//>`;
}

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
  const { stack = [], frame, crash } = sigDebug.value ?? {};
  const calls = stack.map((x) => (
    { ...x, isSelected: x === frame, onselect: () => selectFrame(sigState, x) }));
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
      {
        name: "debugVariables",
        title: "Variables",
        size: 12,
        content: html`<${Variables} sigState=${sigState} />`,
      },
      section("debugStack", "Call stack", calls, crash && `Crashed: ${crash}`),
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
