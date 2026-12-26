// Copyright (c) 2025 Cesanta Software Ltd.
// All rights reserved.

"use strict";
import { h, html, render, useEffect, useLayoutEffect, useMemo, useRef, useSignalEffect, useSignal } from "./bundle.js";
import { Toolbar, download } from "./toolbar.js";
import { Button, Tooltip } from "./controls.js";
import { hexDump } from "./hex.js";
import { Sidebar } from "./sidebar.js";
import { Ace } from "./ace.js";
import { Panels } from "./panel.js";
import { DebugPanel } from "./debugpanel.js";
import { resumeDebug, sigDebug, toggleBreakpoint } from "./debug.js";
import { shiftLines } from "./lines.js";
import { getWords } from "./complete.js";
import { ConnectButton } from "./serial.js";
import { addEntries } from "./log.js";
import { openShared } from "./share.js";
import { isCmsis, update } from "./util.js";

// Return the state to keep in localStorage: without CMSIS, built binaries and the last
// opened search result
function persistentState(state) {
  const files = {};
  for (const [name, text] of Object.entries(state.files)) {
    if (!isCmsis(name) && typeof text === "string") files[name] = text;
  }
  return { ...state, files, logs: (state.logs ?? []).slice(-50), moveTo: null };
}

// Shown in place of the editor when no file is open
function Intro() {
  return html`<div class="flex-grow min-h-0 overflow-auto flex">
    <div class="m-auto max-w-lg p-8 text-muted leading-relaxed">
      <h1 class="mb-3 text-xl font-bold text-ink">STM32 baremetal IDE<//>
      <p class="mb-3">
        This is a CMSIS-only, bare metal IDE for STM32 that runs in your browser. You can:
      <//>
      <ul class="list-disc pl-5">
        <li>edit source files<//>
        <li>build firmware<//>
        <li>flash it to the board<//>
        <li>see the serial logs<//>
        <li>debug it live: breakpoints, variables and peripherals<//>
      <//>
    <//>
  <//>`;
}

function Editor({sigState}) {
  const file = sigState.value.file ?? '';
  const { files, moveTo } = sigState.value; // moveTo: see showText()
  const data = files[file] ?? '';
  const isBinary = typeof data !== 'string';
  const text = useMemo(() => isBinary ? hexDump(data) : data, [data]);
  // CMSIS is not a part of the project, it is downloaded for every build
  // While debugging, line numbers must match the running firmware
  const debug = sigDebug.value;
  const stop = debug?.stack?.[0]; // Where the firmware is stopped
  const isEditable = file in files && !isBinary && !isCmsis(file) && !debug;
  const isSource = !isBinary && /\.[chsS]$/.test(file); // Can have breakpoints
  const breakpoints = sigState.value.breakpoints?.[file];
  const onchange = (text, delta) => {
    const changed = { ...sigState.value.files, [file]: text };
    const all = sigState.value.breakpoints ?? {};
    const moved = { ...all, [file]: shiftLines(all[file] ?? [], delta) };
    // isEdited: changed since the project was created, isStale: since the last build
    update(sigState, { files: changed, breakpoints: moved, isEdited: true, isStale: true });
  };

  // The open file can be missing, for example a built one after a page refresh.
  // No files at all means they are being loaded, wait for them
  if (!file || (Object.keys(files).length > 0 && !(file in files))) return h(Intro);

  return html`
<div class="relative flex-grow min-h-0 flex flex-col ${isBinary ? 'pt-10' : ''}">
  ${isBinary && html`<div class="absolute top-2 left-2 z-10">
    <${Tooltip} text="Download ${file}, ${data.length} bytes" align="left">
      <${Button}
        icon="download"
        aria-label="Download ${file}"
        onclick=${() => download(new Blob([data]), file)}
      />
    <//>
  <//>`}
  <${Ace}
    code=${text}
    name=${file}
    readonly=${!isEditable}
    onchange=${onchange}
    showGutter=${!isBinary}
    breakpoints=${isSource ? breakpoints : null}
    onbreakpoint=${isSource ? (line) => toggleBreakpoint(sigState, file, line) : null}
    getWords=${isSource ? (text) => getWords({ ...files, [file]: text }, sigState.value.micro) : null}
    highlightLine=${stop?.path === file ? stop.line - 1 : null}
    moveTo=${moveTo?.path === file ? moveTo : null}
  />
<//>`;
}

function Console({sigState}) {
  const logs = sigState.value.logs ?? [];
  const isOpen = sigState.value.console?.open ?? true;
  const box = useRef();
  const isAtEnd = useRef(true); // Follow new lines, unless scrolled back

  const onscroll = ({ target }) => {
    isAtEnd.current = target.scrollHeight - target.scrollTop - target.clientHeight < 2;
  };
  const onclear = () => {
    isAtEnd.current = true;
    update(sigState, { logs: [] });
  };
  // Must run right after new lines are added. Otherwise, onscroll() can see them
  // before we scroll, and take that for the user scrolling back
  useLayoutEffect(() => {
    if (isAtEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [sigState.value.logs, isOpen]);

  return html` <div class="relative flex-grow min-h-0 flex flex-col">
    <div
      ref=${box}
      onscroll=${onscroll}
      class="flex-grow min-h-0 overflow-auto p-2 font-mono text-xs whitespace-pre-wrap"
    >
      ${logs.map(({ id, text, isSerial }) =>
        html`<div key=${id} class="min-h-[1rem] ${isSerial ? "text-fuchsia-400" : ""}">${text}<//>`)}
    <//>
    <div class="absolute top-2 right-5 z-10 flex rounded bg-editor">
      <${Tooltip} text="Clear logs" align="right">
        <${Button}
          icon="trash"
          classes="rounded-r-none focus-visible:z-10"
          aria-label="Clear logs"
          disabled=${!logs.length}
          onclick=${onclear}
        />
      <//>
      <${ConnectButton} sigState=${sigState} />
    <//>
  <//>`;
}

// Load the state saved by persistentState()
function loadState() {
  const state = JSON.parse(localStorage.getItem("stm32_state") || "{}");
  // Older versions stored logs as strings
  if (typeof state.logs?.[0] === "string") state.logs = addEntries([], state.logs);
  // cmsis_arm/ was cmsis_core/, cmsis_stm32/ was cmsis_h5/, cmsis_f7/, etc
  state.files ??= {};
  const makefile = state.files.Makefile;
  if (makefile) {
    state.files.Makefile = makefile
      .replaceAll("cmsis_core", "cmsis_arm")
      .replace(/cmsis_[fh]\d\b/g, "cmsis_stm32");
  }
  return state;
}

function App() {
  const sigState = useSignal(useMemo(loadState, []));

  useSignalEffect(() => {
    localStorage.setItem("stm32_state", JSON.stringify(persistentState(sigState.value)));
  }, [sigState.value]);

  useEffect(() => {
    resumeDebug(sigState);
    const onhash = () => openShared(sigState); // A link is opened in this tab
    onhash();
    window.addEventListener("hashchange", onhash);
    return () => window.removeEventListener("hashchange", onhash);
  }, []);

  const middle = html`<${Panels} sigState=${sigState} panels=${[
    { content: h(Editor, { sigState }) },
    { name: "console", size: 20, content: h(Console, { sigState }) },
  ]} />`;
  const right = html`<${Panels} sigState=${sigState} side="right" panels=${[
    { content: middle },
    { name: "debugger", size: 22, content: h(DebugPanel, { sigState }) },
  ]} />`;

  return html` <div
    class="h-full flex flex-col bg-editor text-ink text-sm"
  >
    <${Toolbar} sigState=${sigState} />
    <${Panels} sigState=${sigState} side="left" panels=${[
      { content: right },
      { name: "sidebar", size: 17, content: h(Sidebar, { sigState }) },
    ]} />
  <//>`;
}

window.onload = () => render(h(App), document.body);
