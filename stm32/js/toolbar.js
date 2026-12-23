import { h, html, render, useEffect, useRef, useSignal } from "./bundle.js";
import { Select, Button, Input } from "./controls.js";
import { mountCmsis } from "./cmsis.js";
import { Boards, generateProjectFiles, getMicroList } from "./micro.js";
import { AutoComplete } from "./autocompl.js";

const MCU_LIST = getMicroList();

function appendLog(sigState, line) {
  const logs = [...(sigState.value.logs ?? []), line].slice(-200);
  sigState.value = { ...sigState.value, logs };
}

async function writeDirectoryFile(handle, name, text) {
  const parts = name.split("/");
  const file = parts.pop();
  for (const part of parts) handle = await handle.getDirectoryHandle(part, { create: true });
  const fileHandle = await handle.getFileHandle(file, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(text);
  await writable.close();
}

// Board and MCU selectors. Changing either one regenerates project files
function ProjectSettings({ sigState }) {
  function refetchFiles(micro = sigState.value.micro, board = sigState.value.board) {
    if (!micro) return;
    generateProjectFiles(micro, board).then((files) => {
      if (sigState.value.micro === micro && sigState.value.board === board) {
        sigState.value = {
          ...sigState.value,
          files: { ...(sigState.value.files ?? {}), ...files },
        };
      }
    });
  }

  useEffect(() => {
    refetchFiles();
  }, []);

  const onboard = (ev) => {
    const board = ev.target.value;
    if (board == "autodetect") {
      // TODO: detect the connected board. For now, keep the current selection
      ev.target.value = sigState.value.board ?? "";
      appendLog(sigState, "Board autodetect is not implemented yet");
      return;
    }
    const micro =
      board == ""
        ? ""
        : board == "custom"
          ? sigState.value.micro
          : Boards.find((x) => x.name == board).micro;
    sigState.value = { ...sigState.value, board, micro, files: {}, openDirs: {}, cmsisMount: null };
    refetchFiles(micro, board);
  };
  const onmicro = (ev) => {
    const micro = ev.target.value;
    sigState.value = { ...sigState.value, micro, files: {}, openDirs: {}, cmsisMount: null };
    refetchFiles(micro, sigState.value.board);
  };

  const boards = [
    ["", "-- select --"],
    ["autodetect", "autodetect"],
    ["custom", "custom board"],
    ...Boards.map((x) => [x.name, `${x.name}`]),
  ];

  // const series = [
  //   ["", "-- select --"],
  //   ...Object.keys(Micros).map((name) =>
  //     h("optgroup", { label: `STM32 ${name.toUpperCase()}` }, []),
  //   ),
  // ];
  // console.log(series.map(x => Array.isArray(x)));

  return html` <div class="flex items-center gap-4 pl-4">
    <div class="flex gap-2 items-center">
      <${Select}
        options=${boards}
        classes="w-36"
        onchange=${onboard}
        value=${sigState.value.board}
      />
    <//>
    <div class="flex gap-2 items-center">
      <${AutoComplete}
        options=${MCU_LIST}
        classes="w-28 ${Object.keys(sigState.value.files ?? {}).length > 0 ? '' : 'border border-red-500 bg-red-100'}"
        placeholder="stm32f756zg"
        value=${sigState.value.micro}
        oninput=${onmicro}
        disabled=${sigState.value.board != "custom"}
      />
    <//>
  <//>`;
}

export function Toolbar({ sigState }) {
  const onnew = () => {
    sigState.value = {
      ...sigState.value,
      board: "",
      micro: "",
      file: "",
      files: {},
      logs: [],
      cmsisMount: null,
    };
  };

  const files = Object.keys(sigState.value.files || {});

  const ondownload = (ev) => {
    if (window.showDirectoryPicker) {
      window.showDirectoryPicker({ mode: "readwrite" }).then((handle) =>
        Promise.all(
          files.map((name) => {
            const text = sigState.value.files[name];
            return writeDirectoryFile(handle, name, text);
          }),
        ),
      );
    } else {
      var zip = new JSZip();
      for (const name of files) {
        zip.file(`stm32/${name}`, sigState.value.files[name]);
      }
      Promise.resolve()
        .then(() => zip.generateAsync({ type: "uint8array" }))
        .then((blob) => {
          let a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([blob]));
          a.download = "stm32.zip";
          a.click();
        });
    }
  };

  const onbuild = () => {
    const { micro, board } = sigState.value;
    appendLog(sigState, `Preparing CMSIS for ${micro}`);
    return mountCmsis(micro, board, {
      log: (line) => appendLog(sigState, line),
    }).then((files) => {
      if (sigState.value.micro === micro && sigState.value.board === board) {
        sigState.value = {
          ...sigState.value,
          cmsisMount: { micro, board },
          files: { ...(sigState.value.files ?? {}), ...files },
        };
        appendLog(sigState, "CMSIS ready");
      }
    }).catch((err) => {
      appendLog(sigState, `CMSIS error: ${err.message}`);
    });
  };

  return html` <div class="flex items-center px-4 py-2 border-b gap-4">
    <div class="flex items-center gap-2 flex-grow">
      <${Button} title="new" onclick=${onnew} />
      <${Button} title="build" disabled=${!sigState.value.micro} onclick=${onbuild} />
      <${Button} title="flash" disabled="{!sigState.value.micro}" />
      <${Button}
        title="save"
        disabled=${files.length == 0}
        onclick=${ondownload}
      />
      <${ProjectSettings} sigState=${sigState} />
    <//>
    <div class="flex items-center gap-2">
      <span class="font-bold text-neutral-400">STM32 baremetal IDE<//>
      <img
        src="https://mongoose.ws/images/logo.svg"
        height="32"
        width="32"
        alt="Mongoose Logo"
      />
    <//>
  <//>`;
}
