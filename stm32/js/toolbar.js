import { h, html, render, useEffect, useRef, useSignal } from "./bundle.js";
import { Select, Button, Input, Tooltip } from "./controls.js";
import { flashFirmware } from "./flash.js";
import { mountCmsis } from "./cmsis.js";
import { Boards, generateProjectFiles, getMicroList } from "./micro.js";
import { AutoComplete } from "./autocompl.js";
import { appendLog } from "./log.js";
import { Search } from "./search.js";
import { allowProbePort, closeProbePort, connectProbePort } from "./serial.js";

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

let building = null; // Promise of the build in progress

// Return true if firmware is built, and no files have changed after that
const isBuilt = (state) => !!state.files?.["firmware.bin"] && !state.isStale;

// Board and MCU selectors. Changing either one regenerates project files
function ProjectSettings({ sigState }) {
  // Load project files, then CMSIS folders, which take longer to download
  async function refetchFiles(micro = sigState.value.micro, board = sigState.value.board) {
    if (!micro) return;
    const isSame = () => sigState.value.micro === micro && sigState.value.board === board;
    const log = (line) => appendLog(sigState, line);
    const addFiles = (files) => {
      if (!isSame()) return;
      sigState.value = {
        ...sigState.value,
        files: { ...(sigState.value.files ?? {}), ...files },
      };
    };
    try {
      const files = await generateProjectFiles(micro, board);
      if (!sigState.value.isEdited) addFiles(files); // Do not overwrite user's changes
      if (!isSame() || !Object.keys(files).length) return; // MCU name is not complete yet
      addFiles(await mountCmsis(micro, board, { log }));
    } catch (err) {
      if (isSame()) log(`Failed to load files: ${err.message}`);
    }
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
    sigState.value = { ...sigState.value, board, micro, files: {}, openDirs: {}, isEdited: false };
    refetchFiles(micro, board);
  };
  const onmicro = (ev) => {
    const micro = ev.target.value;
    sigState.value = { ...sigState.value, micro, files: {}, openDirs: {}, isEdited: false };
    refetchFiles(micro, sigState.value.board);
  };

  const boards = [
    ["", "Select board"],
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
        classes="w-28 ${!sigState.value.micro || Object.keys(sigState.value.files ?? {}).length > 0 ? '' : 'border border-red-500 bg-red-100'}"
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
  const isUpToDate = isBuilt(sigState.value);

  const ondownload = () => {
    const zip = new JSZip();
    for (const name of files) zip.file(`stm32/${name}`, sigState.value.files[name]);
    return zip.generateAsync({ type: "blob", compression: "DEFLATE" })
      .then((blob) => download(blob, "stm32.zip"))
      .catch((err) => appendLog(sigState, `Download error: ${err.message}`));
  };

  // Print an error and make sure the console is visible
  const showError = (text) => {
    appendLog(sigState, text);
    sigState.value = {
      ...sigState.value,
      console: { ...(sigState.value.console ?? {}), open: true },
    };
  };

  // Build the project. Return firmware, or null on error
  const build = async () => {
    const { micro, board } = sigState.value;
    const log = (line) => appendLog(sigState, line);
    const isSame = () => sigState.value.micro === micro && sigState.value.board === board;

    try {
      log(`Preparing CMSIS for ${micro}`);
      const cmsis = await mountCmsis(micro, board, { log });
      if (!isSame()) return null;
      const files = { ...(sigState.value.files ?? {}), ...cmsis };
      for (const name in files) if (name.startsWith("firmware.")) delete files[name];
      // Changes made from now on are not in this build, they set isStale again
      sigState.value = { ...sigState.value, files, isStale: false };
      const built = await buildFirmware(files, log);
      if (!isSame()) return null;
      sigState.value = {
        ...sigState.value,
        files: { ...(sigState.value.files ?? {}), ...built },
      };
      for (const name in built) log(`${name}: ${built[name].length} bytes`);
      log("Build done");
      return built["firmware.bin"];
    } catch (err) {
      if (isSame()) showError(`Build failed: ${err.message}`);
      return null;
    }
  };

  // Build the project if it has changed. Return firmware, or null on error
  const onbuild = async () => {
    while (building) await building; // Build and flash buttons can be pressed together
    if (isBuilt(sigState.value)) return sigState.value.files["firmware.bin"];
    building = build().finally(() => (building = null));
    return building;
  };

  // Serial console gets connected before the firmware starts, to show all its output
  const onflash = () =>
    flashFirmware(onbuild, sigState.value.micro, (line) => appendLog(sigState, line), {
      onselect: (dev) => allowProbePort(sigState, dev),
      onopen: (dev) => closeProbePort(sigState, dev),
      onstart: (dev) => connectProbePort(sigState, dev),
    }).catch((err) => showError(`Flash failed: ${err.message}`));

  return html` <div class="flex items-center pl-2 pr-4 py-2 border-b gap-4">
    <div class="flex items-center gap-2">
      <${ProjectSettings} sigState=${sigState} />
      <${Tooltip} text=${isUpToDate ? "Build firmware (up to date)" : "Build firmware"}>
        <${Button}
          icon="hammer"
          classes="h-6"
          aria-label="Build firmware"
          disabled=${!files.length || isUpToDate}
          onclick=${onbuild}
        />
      <//>
      <${Tooltip} text=${isUpToDate ? "Flash firmware" : "Build and flash firmware"}>
        <${Button}
          icon="lightning"
          classes="h-6"
          aria-label="Flash firmware"
          disabled=${!files.length}
          onclick=${onflash}
        />
      <//>
      <${Tooltip} text="Download stm32.zip">
        <${Button}
          icon="download"
          classes="h-6"
          aria-label="Download stm32.zip"
          disabled=${files.length == 0}
          onclick=${ondownload}
        />
      <//>
    <//>
    <div class="flex-grow pl-2">
      <${Search} sigState=${sigState} />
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
