// Copyright (c) 2025 Cesanta Software Ltd.
// All rights reserved.

"use strict";
import { h, html, render, useEffect, useLayoutEffect, useMemo, useRef, useSignalEffect, useSignal } from "./bundle.js";
import { Toolbar, download } from "./toolbar.js";
import { Button, Icon, Link, Tooltip } from "./controls.js";
import { hexDump } from "./hex.js";
import { Sidebar } from "./sidebar.js";
import { Ace } from "./ace.js";
import { BrowserWarning, canStart } from "./browser.js";
import { loadFirmware } from "./build.js";
import { checkLater } from "./check.js";
import { Panels } from "./panel.js";
import { DebugPanel } from "./debugpanel.js";
import { getSelected } from "./history.js";
import { DiffView } from "./diff.js";
import { resumeDebug, sigDebug, toggleBreakpoint } from "./debug.js";
import { shiftLines } from "./lines.js";
import { getWords } from "./complete.js";
import { getMessages } from "./messages.js";
import { ConnectButton } from "./serial.js";
import { addEntries } from "./log.js";
import { isReadonly } from "./project.js";
import { openShared } from "./share.js";
import { isCmsis, update } from "./util.js";

// Return the state to keep in localStorage: without CMSIS, binaries and the last opened
// search result. buildId tells which firmware to load, see loadFirmware()
function persistentState(state) {
  const files = {};
  for (const [name, text] of Object.entries(state.files)) {
    if (!isCmsis(name) && typeof text === "string") files[name] = text;
  }
  const buildId = state.files["firmware.bin"] && state.buildId;
  return { ...state, files, buildId, logs: (state.logs ?? []).slice(-50), moveTo: null, snapshot: null };
}

// One feature in the intro: a highlighted name and its description
const Feature = ({ name, children }) => html`<li class="mb-2">
  <span class="font-semibold text-ink">${name}.<//> ${children}
<//>`;

// A link at the bottom of the intro
const IntroLink = ({ href, children }) => html`<li>
  <${Link} href=${href} classes="inline-flex items-center gap-2 text-link hover:underline">
    ${children} <${Icon} name="external" classes="flex-none" css="width: 0.8rem; height: 0.8rem" />
  <//>
<//>`;

// Shown in place of the editor when no file is open
function Intro() {
  return html`<div class="flex-grow min-h-0 overflow-auto flex">
    <div class="w-full px-16 py-8 text-muted leading-relaxed">
      <h1 class="mb-3 text-xl font-bold text-ink">In-browser STM32 bare metal IDE<//>
      <p class="mb-3">
        The complete STM32 development cycle - edit, build, flash, debug - fully in your browser.
        No backends, no installations, no frameworks. Select a board to get a minimal, CMSIS-only
        blinky firmware, then build it, flash it and see the logs.
      <//>
      <ul class="mb-3 list-disc pl-5">
        <${Feature} name="Build">The build is done using WebAssembly clang.<//>
        <${Feature} name="Flash">
          Flashing is done using Chrome/Edge USB support, so also completely browser-based.
        <//>
        <${Feature} name="Debug">
          Live debugging with breakpoints, variables and peripherals. The IDE talks directly to the
          SWD debug registers over the ST-LINK protocol.
        <//>
        <${Feature} name="Download">
          A project can be downloaded, then built on your computer with regular clang and flashed
          with the regular ST flashing tool: <code
            class="px-1.5 py-0.5 rounded-md border bg-field font-mono text-xs whitespace-nowrap"
          >make; make flash<//>
        <//>
        <${Feature} name="AI agents">
          The IDE provides an API for AI agents, so your agent can write firmware, debug and
          flash it directly through the IDE's Chrome tab. No API keys need to be shared.
        <//>
        <${Feature} name="Share">
          The projects can be shared - a shared link just embeds everything required.
        <//>
      <//>
      <p class="mb-3">
        Ideal for trying out STM32, for learning the hardware, for hackathons and workshops,
        and for sharing sketches and proofs of concept.
      <//>
      <ul>
        <${IntroLink} href="https://www.youtube.com/watch?v=A3yH4udSsD4">2-minute intro video<//>
        <${IntroLink} href="https://www.youtube.com/watch?v=7AYAQRehNbk">1-minute AI session video<//>
        <${IntroLink} href="https://github.com/cpq/cpq.github.io/tree/master/stm32">Source code<//>
        <${IntroLink} href="https://github.com/cpq/cpq.github.io/blob/master/stm32/README.md">How it works<//>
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
  const isEditable = file in files && !isBinary && !isReadonly(file) && !debug;
  const isSource = !isBinary && /\.[chsS]$/.test(file); // Can have breakpoints
  const breakpoints = sigState.value.breakpoints?.[file];
  const messages = useMemo(() => getMessages(sigState.value, file), [sigState.value.messages, data, file]);
  const onchange = (text, delta) => {
    const changed = { ...sigState.value.files, [file]: text };
    const all = sigState.value.breakpoints ?? {};
    const moved = { ...all, [file]: shiftLines(all[file] ?? [], delta) };
    // Show no errors in this file while the user is typing, see checkLater()
    const messages = (sigState.value.messages ?? []).filter((x) => x.path !== file);
    // isEdited: changed since the project was created, isStale: since the last build
    update(sigState, { files: changed, breakpoints: moved, messages, isEdited: true, isStale: true });
    checkLater(sigState);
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
    messages=${messages}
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
          classes="rounded-r-none enabled:z-[1] focus-visible:z-10"
          aria-label="Clear logs"
          disabled=${!logs.length}
          onclick=${onclear}
        />
      <//>
      <${ConnectButton} sigState=${sigState} />
    <//>
  <//>`;
}

// Load the state saved by persistentState(), and the firmware
async function loadState() {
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
  Object.assign(state.files, await loadFirmware(state.buildId));
  return state;
}

// state: see loadState()
function App({ state }) {
  const sigState = useSignal(state);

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
    { content: h(getSelected(sigState.value) ? DiffView : Editor, { sigState }) },
    { name: "console", size: 20, content: h(Console, { sigState }) },
  ]} />`;
  const right = html`<${Panels} sigState=${sigState} side="right" panels=${[
    { content: middle },
    { name: "debugger", size: 18, content: h(DebugPanel, { sigState }) },
  ]} />`;

  return html` <div
    class="h-full flex flex-col bg-editor text-ink text-sm"
  >
    <${BrowserWarning} />
    <${Toolbar} sigState=${sigState} />
    <${Panels} sigState=${sigState} side="left" panels=${[
      { content: right },
      { name: "sidebar", size: 17, content: h(Sidebar, { sigState }) },
    ]} />
  <//>`;
}

window.onload = async () =>
  render(canStart ? h(App, { state: await loadState() }) : h(BrowserWarning), document.body);
