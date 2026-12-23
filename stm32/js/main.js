// Copyright (c) 2025 Cesanta Software Ltd.
// All rights reserved.

"use strict";
import { h, html, render, useEffect, useSignalEffect, useSignal } from "./bundle.js";
import { Toolbar } from "./toolbar.js";
import { Sidebar } from "./sidebar.js";
import { Ace} from "./ace.js";
import { mountCmsis } from "./cmsis.js";
import { SnapPanel } from "./panel.js";

function appendLog(sigState, line) {
  const logs = [...(sigState.value.logs ?? []), line].slice(-200);
  sigState.value = { ...sigState.value, logs };
}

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
  const text = typeof data === 'string' ? data : `Binary file, ${data.length} bytes`;

  return html`
<div class="flex-grow min-h-0 flex flex-col">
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
  return html` <div class="flex-grow min-h-0 overflow-auto p-2 font-mono text-xs whitespace-pre-wrap">
    ${logs.length ? logs.join("\n") : "Console..."}
  <//>`;
}

function App() {
  const sigState = useSignal(JSON.parse(localStorage.getItem("stm32_state") || "{}"));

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
