import { h, html, render, useEffect, useRef, useSignal } from "./bundle.js";
import { Select, Button, Input, Tooltip } from "./controls.js";
import { flashFirmware } from "./flash.js";
import { mountCmsis } from "./cmsis.js";
import { Boards, generateProjectFiles, getMicroList } from "./micro.js";
import { AutoComplete } from "./autocompl.js";
import { appendLog } from "./log.js";
import { allowProbePort, connectProbePort } from "./serial.js";

const MCU_LIST = getMicroList();

// Make the browser download a blob as a file with the given name
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

let worker = null; // Build worker, started on the first build

// Build firmware from the given files. Return built files, { path: contents }
function buildFirmware(files, log) {
  worker ??= new Worker(new URL("./clang.js", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.log) log(data.log);
      if (data.error !== undefined) reject(new Error(data.error));
      if (data.files) resolve(data.files);
    };
    worker.onerror = (ev) => {
      worker = null; // Start a new one next time
      reject(new Error(ev.message || "failed to start the build worker"));
    };
    worker.postMessage(files);
  });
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

  return html` <div class="flex items-center gap-2 pr-4">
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
  const files = Object.keys(sigState.value.files || {});
  const firmware = sigState.value.files?.["firmware.bin"]; // Set when built

  const onsave = () => {
    const zip = new JSZip();
    for (const name of files) zip.file(`project/${name}`, sigState.value.files[name]);
    return zip.generateAsync({ type: "blob", compression: "DEFLATE" })
      .then((blob) => download(blob, "project.zip"))
      .catch((err) => appendLog(sigState, `Save error: ${err.message}`));
  };

  // Print an error and make sure the console is visible
  const showError = (text) => {
    appendLog(sigState, text);
    sigState.value = {
      ...sigState.value,
      console: { ...(sigState.value.console ?? {}), open: true },
    };
  };

  // Serial console gets connected before the firmware starts, to show all its output
  const onflash = () =>
    flashFirmware(firmware, sigState.value.micro, (line) => appendLog(sigState, line), {
      onselect: (dev) => allowProbePort(sigState, dev),
      onstart: (dev) => connectProbePort(sigState, dev),
    }).catch((err) => showError(`Flash failed: ${err.message}`));

  const onbuild = () => {
    const { micro, board } = sigState.value;
    const log = (line) => appendLog(sigState, line);
    const isSame = () => sigState.value.micro === micro && sigState.value.board === board;

    log(`Preparing CMSIS for ${micro}`);
    return mountCmsis(micro, board, { log }).then((cmsis) => {
      if (!isSame()) return;
      const files = { ...(sigState.value.files ?? {}), ...cmsis };
      for (const name in files) if (name.startsWith("firmware.")) delete files[name];
      sigState.value = { ...sigState.value, cmsisMount: { micro, board }, files };
      return buildFirmware(files, log).then((built) => {
        if (!isSame()) return;
        sigState.value = {
          ...sigState.value,
          files: { ...(sigState.value.files ?? {}), ...built },
        };
        for (const name in built) log(`${name}: ${built[name].length} bytes`);
        log("Build done");
      });
    }).catch((err) => {
      if (isSame()) showError(`Build failed: ${err.message}`);
    });
  };

  return html` <div class="flex items-center pl-2 pr-4 py-2 border-b gap-4">
    <div class="flex items-center gap-2 flex-grow">
      <${ProjectSettings} sigState=${sigState} />
      <${Tooltip} text="Build firmware">
        <${Button}
          icon="hammer"
          classes="h-6"
          aria-label="Build firmware"
          disabled=${!sigState.value.micro}
          onclick=${onbuild}
        />
      <//>
      <${Tooltip} text=${firmware ? "Flash firmware" : "Flash firmware (build it first)"}>
        <${Button}
          icon="lightning"
          classes="h-6"
          aria-label="Flash firmware"
          disabled=${!firmware}
          onclick=${onflash}
        />
      <//>
      <${Tooltip} text="Save project.zip">
        <${Button}
          icon="save"
          classes="h-6"
          aria-label="Save project.zip"
          disabled=${files.length == 0}
          onclick=${onsave}
        />
      <//>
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
