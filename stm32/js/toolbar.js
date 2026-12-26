import { html, useEffect, useRef, useSignal } from "./bundle.js";
import { ButtonSet, Link, Select } from "./controls.js";
import { flashFirmware, sigIsFlashing } from "./flash.js";
import { buildProject, isBuilt, showError, sigBuilding } from "./build.js";
import { mountCmsis } from "./cmsis.js";
import { pauseOrContinue, sigDebug, startDebug, step, stopDebug } from "./debug.js";
import { usesClang } from "./make.js";
import { Boards, generateProjectFiles, getMicroList } from "./micro.js";
import { AutoComplete } from "./autocompl.js";
import { appendLog } from "./log.js";
import { Search } from "./search.js";
import { getPortOptions } from "./serial.js";
import { shareProject } from "./share.js";
import { update } from "./util.js";

const MCU_LIST = getMicroList();
const DISCUSSIONS = "https://github.com/cpq/cpq.github.io/discussions";
const NEEDS_CLANG = " (needs a Makefile that uses clang)"; // Why a button is disabled

// Make the browser download a blob as a file with the given name
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// Load project files, unless the user has changed them. Then load CMSIS folders, which take
// longer to download
export async function loadFiles(sigState) {
  const { micro, board } = sigState.value;
  if (!micro) return;
  const isSame = () => sigState.value.micro === micro && sigState.value.board === board;
  const isNew = !sigState.value.isEdited && !Object.keys(sigState.value.files).length;
  const log = (line) => appendLog(sigState, line);
  const addFiles = (files) => {
    if (isSame()) update(sigState, { files: { ...sigState.value.files, ...files } });
  };
  try {
    const files = await generateProjectFiles(micro, board);
    if (!sigState.value.isEdited) { // Do not overwrite user's changes
      // After an update of this site, the built firmware can be from other files
      const isChanged = Object.keys(files).some((path) => files[path] !== sigState.value.files[path]);
      if (isSame() && isChanged) update(sigState, { isStale: true });
      addFiles(files);
    }
    if (!isSame() || !Object.keys(files).length) return; // MCU name is not complete yet
    if (isNew && !(sigState.value.file in sigState.value.files)) update(sigState, { file: "main.c" });
    addFiles(await mountCmsis(micro, log));
  } catch (err) {
    if (isSame()) log(`Failed to load files: ${err.message}`);
  }
}

// Board and MCU selectors. Changing either one regenerates project files
function ProjectSettings({ sigState }) {
  const { micro, board, files } = sigState.value;
  const isDebugging = !!sigDebug.value;
  const box = useRef();

  useEffect(() => {
    if (!sigState.value.noCmsis) loadFiles(sigState);
  }, []);

  const select = (board, micro) => {
    const file = micro ? sigState.value.file : ""; // Show the intro when there is no project
    update(sigState, { board, micro, file, files: {}, openDirs: {}, isEdited: false, noCmsis: false });
    loadFiles(sigState);
  };
  const focusMcu = () => {
    const input = box.current.querySelector("input");
    input.focus();
    input.select();
  };
  const onboard = (ev) => {
    const name = ev.target.value;
    const known = Boards.find((x) => x.name === name);
    select(name, known ? known.micro : name && micro); // A custom board keeps the MCU
    // Let the user type the MCU name. The field is enabled after the page is updated
    if (name === "custom") setTimeout(focusMcu);
  };

  const boards = [
    ["", "Select board"],
    ["custom", "custom, let me pick MCU"],
    ...Boards.map(({ name }) => [name, name]),
  ];
  const isMissing = board === "custom" && !micro;
  const isUnknown = micro && !Object.keys(files).length;
  const border = isMissing ? "border border-amber-400/70" : isUnknown ? "border border-red-500" : "";

  return html`<div ref=${box} class="flex items-center gap-2 pr-4">
    <${Select}
      options=${boards}
      classes="w-36"
      onchange=${onboard}
      value=${board}
      disabled=${isDebugging}
    />
    <${AutoComplete}
      options=${MCU_LIST}
      classes="w-28 ${border}"
      placeholder=${isMissing ? "type MCU..." : ""}
      value=${micro}
      oninput=${(name) => select(board, name)}
      disabled=${board !== "custom" || isDebugging}
    />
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
      ? ["Stop debugging", "stop", true, () => stopDebug(sigState), false, "D"]
      : [`Start debugging${canBuild ? "" : NEEDS_CLANG}`, "debug-start", canBuild, () => startDebug(sigState),
        false, "D"],
    isStopped ? ["Continue", "debug-start", true, onpause] : ["Pause", "pause", isStarted, onpause],
    ["Step over", "step-over", isStopped, () => step(sigState, false)],
    ["Step into", "step-into", isStopped, () => step(sigState, true)],
  ];
  return html`<${ButtonSet} buttons=${buttons} />`;
}

// Build the project if needed, and flash it
export function flashProject(sigState) {
  const log = (line) => appendLog(sigState, line);
  const getFirmware = () => buildProject(sigState);
  return flashFirmware(getFirmware, sigState.value.micro, log, getPortOptions(sigState))
    .catch((err) => showError(sigState, `Flash failed: ${err.message}`));
}

// Share: copies a link with the project in it, see share.js
function CommunityButtons({ sigState }) {
  const sigIsCopied = useSignal(false);
  const onshare = async () => {
    if (!await shareProject(sigState)) return;
    sigIsCopied.value = true;
    setTimeout(() => (sigIsCopied.value = false), 2000);
  };
  const hasFiles = Object.keys(sigState.value.files).length > 0;
  const buttons = [
    [sigIsCopied.value ? "Link copied" : "Share this project", sigIsCopied.value ? "check" : "share", hasFiles, onshare],
    ["Discussions", "message", true, () => window.open(DISCUSSIONS, "_blank", "noreferrer")],
  ];
  return html`<${ButtonSet} buttons=${buttons} />`;
}

export function Toolbar({ sigState }) {
  const { files } = sigState.value;
  const isUpToDate = isBuilt(sigState.value);
  const canBuild = usesClang(files.Makefile ?? "");
  const canFlash = isUpToDate || canBuild; // Flashing builds the project if needed
  const isDebugging = !!sigDebug.value; // Debugger uses the probe and the firmware
  const box = useRef();

  // Shortcuts press the buttons, so they work only when the buttons do
  useEffect(() => {
    const onkeydown = (ev) => {
      if (!ev.ctrlKey || !ev.shiftKey || ev.altKey || ev.metaKey) return;
      const key = ev.code?.replace("Key", ""); // ev.key is not Latin in some keyboard layouts
      const button = box.current.querySelector(`[aria-keyshortcuts="Control+Shift+${key}"]`);
      if (!button) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (!ev.repeat) button.click();
    };
    // Capture the key before the editor, which has its own actions
    document.addEventListener("keydown", onkeydown, true);
    return () => document.removeEventListener("keydown", onkeydown, true);
  }, []);

  const buildTitle = isUpToDate ? "Build firmware (up to date)"
    : canBuild ? "Build firmware"
    : `Build firmware${NEEDS_CLANG}`;
  const flashTitle = !canFlash ? `Flash firmware${NEEDS_CLANG}`
    : isUpToDate ? "Flash firmware"
    : "Build and flash firmware";
  const buttons = [
    [buildTitle, "hammer", canBuild && !isUpToDate && !isDebugging, () => buildProject(sigState),
      !!sigBuilding.value, "B"],
    [flashTitle, "lightning", canFlash && !isDebugging, () => flashProject(sigState), sigIsFlashing.value, "F"],
  ];

  return html` <div ref=${box} class="flex items-center pl-2 pr-4 py-1.5 border-b gap-4 bg-bar">
    <${ProjectSettings} sigState=${sigState} />
    <div class="flex-grow flex items-center gap-8">
      <${Search} sigState=${sigState} />
      <${ButtonSet} buttons=${buttons} />
      <${DebugButtons} sigState=${sigState} canBuild=${canBuild} />
    <//>
    <${CommunityButtons} sigState=${sigState} />
    <div class="flex items-center gap-2 pl-4">
      <span class="text-muted text-right leading-[14px]">
        Developed by <${Link} href="https://mongoose.ws">mongoose.ws<//>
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
