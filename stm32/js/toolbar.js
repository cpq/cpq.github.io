import { h, html, render, useEffect, useRef, useSignal } from "./bundle.js";
import { Select, Button, Input, Tooltip } from "./controls.js";
import { flashFirmware } from "./flash.js";
import { buildProject, isBuilt, showError } from "./build.js";
import { mountCmsis } from "./cmsis.js";
import { sigDebug } from "./debug.js";
import { Boards, generateProjectFiles, getMicroList } from "./micro.js";
import { AutoComplete } from "./autocompl.js";
import { appendLog } from "./log.js";
import { Search } from "./search.js";
import { getPortOptions } from "./serial.js";

const MCU_LIST = getMicroList();

// Make the browser download a blob as a file with the given name
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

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
        disabled=${!!sigDebug.value}
      />
    <//>
    <div class="flex gap-2 items-center">
      <${AutoComplete}
        options=${MCU_LIST}
        classes="w-28 ${!sigState.value.micro || Object.keys(sigState.value.files ?? {}).length > 0 ? '' : 'border border-red-500 bg-red-100'}"
        placeholder="stm32f756zg"
        value=${sigState.value.micro}
        oninput=${onmicro}
        disabled=${sigState.value.board != "custom" || !!sigDebug.value}
      />
    <//>
  <//>`;
}

export function Toolbar({ sigState }) {
  const files = Object.keys(sigState.value.files || {});
  const isUpToDate = isBuilt(sigState.value);
  const isDebugging = !!sigDebug.value; // Debugger uses the probe and the firmware

  const ondownload = () => {
    const zip = new JSZip();
    for (const name of files) zip.file(`stm32/${name}`, sigState.value.files[name]);
    return zip.generateAsync({ type: "blob", compression: "DEFLATE" })
      .then((blob) => download(blob, "stm32.zip"))
      .catch((err) => appendLog(sigState, `Download error: ${err.message}`));
  };

  const onbuild = () => buildProject(sigState);

  const onflash = () => {
    const log = (line) => appendLog(sigState, line);
    return flashFirmware(onbuild, sigState.value.micro, log, getPortOptions(sigState))
      .catch((err) => showError(sigState, `Flash failed: ${err.message}`));
  };

  return html` <div class="flex items-center pl-2 pr-4 py-2 border-b gap-4">
    <div class="flex items-center gap-2">
      <${ProjectSettings} sigState=${sigState} />
      <${Tooltip} text=${isUpToDate ? "Build firmware (up to date)" : "Build firmware"}>
        <${Button}
          icon="hammer"
          classes="h-6"
          aria-label="Build firmware"
          disabled=${!files.length || isUpToDate || isDebugging}
          onclick=${onbuild}
        />
      <//>
      <${Tooltip} text=${isUpToDate ? "Flash firmware" : "Build and flash firmware"}>
        <${Button}
          icon="lightning"
          classes="h-6"
          aria-label="Flash firmware"
          disabled=${!files.length || isDebugging}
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
