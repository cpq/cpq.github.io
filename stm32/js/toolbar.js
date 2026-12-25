import { h, html, render, useEffect, useRef, useSignal } from "./bundle.js";
import { ButtonSet, Input, Select } from "./controls.js";
import { flashFirmware } from "./flash.js";
import { buildProject, isBuilt, showError } from "./build.js";
import { mountCmsis } from "./cmsis.js";
import { pauseOrContinue, sigDebug, startDebug, step, stopDebug } from "./debug.js";
import { usesClang } from "./make.js";
import { Boards, generateProjectFiles, getMicroList } from "./micro.js";
import { AutoComplete } from "./autocompl.js";
import { appendLog } from "./log.js";
import { Search } from "./search.js";
import { getPortOptions } from "./serial.js";

const MCU_LIST = getMicroList();
const NEEDS_CLANG = " (needs a Makefile that uses clang)"; // Why a button is disabled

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
    if (!sigState.value.noCmsis) refetchFiles();
  }, []);

  const onboard = (ev) => {
    const board = ev.target.value;
    const micro =
      board == ""
        ? ""
        : board == "custom"
          ? sigState.value.micro
          : Boards.find((x) => x.name == board).micro;
    sigState.value = { ...sigState.value, board, micro, files: {}, openDirs: {}, isEdited: false, noCmsis: false };
    refetchFiles(micro, board);
  };
  const onmicro = (ev) => {
    const micro = ev.target.value;
    sigState.value = { ...sigState.value, micro, files: {}, openDirs: {}, isEdited: false, noCmsis: false };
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
        classes="w-28 ${!sigState.value.micro || Object.keys(sigState.value.files ?? {}).length > 0 ? '' : 'border border-red-500'}"
        placeholder="stm32f756zg"
        value=${sigState.value.micro}
        oninput=${onmicro}
        disabled=${sigState.value.board != "custom" || !!sigDebug.value}
      />
    <//>
  <//>`;
}

// canBuild: the project can be built, debugging starts with that
function DebugButtons({ sigState, canBuild }) {
  const status = sigDebug.value?.status;
  const isStopped = status === "stopped";
  const isStarted = status === "running" || isStopped;
  const onpause = () => pauseOrContinue(sigState);
  const buttons = [
    isStarted
      ? ["Stop debugging", "stop", true, () => stopDebug(sigState)]
      : [`Start debugging${canBuild ? "" : NEEDS_CLANG}`, "debug-start", canBuild, () => startDebug(sigState)],
    isStopped ? ["Continue", "debug-start", true, onpause] : ["Pause", "pause", isStarted, onpause],
    ["Step over", "step-over", isStopped, () => step(sigState, false)],
    ["Step into", "step-into", isStopped, () => step(sigState, true)],
  ];
  return h(ButtonSet, { buttons });
}

// Build the project if needed, and flash it
export function flashProject(sigState) {
  const log = (line) => appendLog(sigState, line);
  const getFirmware = () => buildProject(sigState);
  return flashFirmware(getFirmware, sigState.value.micro, log, getPortOptions(sigState))
    .catch((err) => showError(sigState, `Flash failed: ${err.message}`));
}

export function Toolbar({ sigState }) {
  const files = sigState.value.files ?? {};
  const isUpToDate = isBuilt(sigState.value);
  const canBuild = usesClang(files.Makefile ?? "");
  const canFlash = !!files["firmware.bin"] && (isUpToDate || canBuild);
  const isDebugging = !!sigDebug.value; // Debugger uses the probe and the firmware

  const onbuild = () => buildProject(sigState);

  const onflash = () => flashProject(sigState);

  const buildTitle = isUpToDate ? "Build firmware (up to date)"
    : canBuild ? "Build firmware"
    : `Build firmware${NEEDS_CLANG}`;
  const flashTitle = !canFlash ? "Flash firmware (build it first)"
    : isUpToDate ? "Flash firmware"
    : "Build and flash firmware";
  const buttons = [
    [buildTitle, "hammer", canBuild && !isUpToDate && !isDebugging, onbuild],
    [flashTitle, "lightning", canFlash && !isDebugging, onflash],
  ];

  return html` <div class="flex items-center pl-2 pr-4 py-1.5 border-b gap-4 bg-bar">
    <${ProjectSettings} sigState=${sigState} />
    <div class="flex-grow flex items-center gap-8">
      <${Search} sigState=${sigState} />
      <${ButtonSet} buttons=${buttons} />
      <${DebugButtons} sigState=${sigState} canBuild=${canBuild} />
    <//>
    <div class="flex items-center gap-2">
      <span class="text-muted text-right leading-[14px]">
        Developed by <a
          href="https://mongoose.ws"
          target="_blank"
          rel="noreferrer"
          class="text-link hover:underline"
        >mongoose.ws<//>
      <//>
      <img
        src="https://mongoose.ws/images/logo.svg"
        height="28"
        width="28"
        alt="Mongoose Logo"
        class="flex-none"
      />
    <//>
  <//>`;
}
