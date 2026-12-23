// Copyright (c) 2025 Cesanta Software Ltd.
// All rights reserved.

"use strict";
import { h, html, render, useEffect, useLayoutEffect, useMemo, useRef, useSignalEffect, useSignal } from "./bundle.js";
import { Toolbar, download } from "./toolbar.js";
import { Button, Tooltip } from "./controls.js";
import { hexDump } from "./hex.js";
import { Sidebar } from "./sidebar.js";
import { Ace} from "./ace.js";
import { mountCmsis } from "./cmsis.js";
import { SnapPanel } from "./panel.js";
import { ConnectButton } from "./serial.js";
import { addEntries, appendLog } from "./log.js";

function hasCmsisFiles(files) {
  return Object.keys(files ?? {}).some((name) => name.startsWith("cmsis_"));
}

// Return the state to keep in localStorage: without CMSIS and built binaries
function persistentState(state) {
  const files = {};
  for (const [name, text] of Object.entries(state.files ?? {})) {
    if (!name.startsWith("cmsis_") && typeof text === "string") files[name] = text;
  }
  return { ...state, files, logs: (state.logs ?? []).slice(-50) };
}

function Editor({sigState}) {
  const file = sigState.value.file ?? '';
  const data = sigState.value.files?.[file] ?? '';
  const isBinary = typeof data !== 'string';
  const text = useMemo(() => isBinary ? hexDump(data) : data, [data]);

  return html`
<div class="relative flex-grow min-h-0 flex flex-col ${isBinary ? 'pt-10' : ''}">
  ${isBinary && html`<div class="absolute top-2 left-2 z-10">
    <${Tooltip} text="Download ${file}, ${data.length} bytes" align="left">
      <${Button}
        icon="download"
        classes="h-6"
        aria-label="Download ${file}"
        onclick=${() => download(new Blob([data]), file)}
      />
    <//>
  <//>`}
  <${Ace}
    code=${text}
    name=${file}
    readonly=${true}
    showGutter=${false}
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
    sigState.value = { ...sigState.value, logs: [] };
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
      ${logs.length
        ? logs.map(({ id, text, isSerial }) =>
            html`<div key=${id} class="min-h-[1rem] ${isSerial ? "text-fuchsia-400" : ""}">${text}<//>`)
        : "Console..."}
    <//>
    <div class="absolute top-2 right-5 z-10 flex gap-2">
      <${Tooltip} text="Clear logs" align="right">
        <${Button}
          icon="trash"
          classes="h-6"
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
  return state;
}

function App() {
  const sigState = useSignal(useMemo(loadState, []));

  useEffect(() => {
    const mount = sigState.value.cmsisMount;
    if (!mount || hasCmsisFiles(sigState.value.files)) return;

    appendLog(sigState, `Restoring CMSIS for ${mount.micro}`);
    mountCmsis(mount.micro, mount.board, {
      log: (line) => appendLog(sigState, line),
    }).then((files) => {
      if (
        sigState.value.micro === mount.micro &&
        sigState.value.board === mount.board
      ) {
        sigState.value = {
          ...sigState.value,
          files: { ...(sigState.value.files ?? {}), ...files },
        };
        appendLog(sigState, "CMSIS restored");
      }
    }).catch((err) => {
      appendLog(sigState, `CMSIS restore error: ${err.message}`);
    });
  }, []);

  useSignalEffect(() => {
    localStorage.setItem("stm32_state", JSON.stringify(persistentState(sigState.value)));
  }, [sigState.value]);

  // console.log(sigState.value);
  return html` <div
    class="h-full flex flex-col bg-neutral-800 text-slate-200 text-sm"
  >
    <${Toolbar} sigState=${sigState} />
    <${SnapPanel}
      sigState=${sigState}
      name="sidebar"
      side="left"
      defaultSize=${17}
      panel=${h(Sidebar, { sigState })}
    >
      <${SnapPanel}
        sigState=${sigState}
        name="console"
        side="bottom"
        defaultSize=${20}
        panel=${h(Console, { sigState })}
      >
        <${Editor} sigState=${sigState} />
      <//>
    <//>
  <//>`;
}

window.onload = () => render(h(App), document.body);
