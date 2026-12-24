// Right panel: debugger and peripherals

import { html } from "./bundle.js";
import { Button, Tooltip } from "./controls.js";
import {
  listBreakpoints, pauseOrContinue, sigDebug, startDebug, step, stopDebug,
} from "./debug.js";

const TABS = ["Debug", "Peripherals"];

// A titled part of the debug tab
const Section = ({ title, children }) => html`<div class="flex-1 min-h-0 flex flex-col border-t">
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
  const { status, stack = [], variables = [] } = sigDebug.value ?? {};
  const isStarted = status === "running" || status === "stopped";
  const isStopped = status === "stopped";
  const hasFiles = Object.keys(sigState.value.files ?? {}).length > 0;
  const onpause = () => pauseOrContinue(sigState);
  const buttons = [ // [title, icon, isEnabled, onclick]
    isStarted
      ? ["Stop debugging", "stop", true, () => stopDebug(sigState)]
      : ["Start debugging", "bug", hasFiles, () => startDebug(sigState)],
    isStopped ? ["Continue", "play", true, onpause] : ["Pause", "pause", isStarted, onpause],
    ["Step over", "step-over", isStopped, () => step(sigState, false)],
    ["Step into", "step-into", isStopped, () => step(sigState, true)],
  ];

  return html`
    <div class="flex-none flex items-center gap-2 p-2">
      ${buttons.map(([title, icon, isEnabled, onclick]) => html`<${Tooltip} text=${title} align="left">
        <${Button}
          icon=${icon}
          classes="h-6"
          aria-label=${title}
          disabled=${!isEnabled}
          onclick=${onclick}
        />
      <//>`)}
    <//>
    <${Section} title="Variables">
      ${variables.map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
    <//>
    <${Section} title="Call stack">
      ${stack.map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
    <//>
    <${Section} title="Breakpoints">
      ${listBreakpoints(sigState.value).map((x) => html`<${Row} sigState=${sigState} ...${x} />`)}
    <//>
  `;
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
  <//>`;
}
