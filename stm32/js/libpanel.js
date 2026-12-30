// Libraries in the "Project" tab of the right panel: adds and removes them, and changes their settings.
// The settings are not stored anywhere else, they are read from the files of the project

import { showError } from "./build.js";
import { html } from "./bundle.js";
import { Caret, Input, Select } from "./controls.js";
import { sigDebug } from "./debug.js";
import { hasLittlefs, hasMongoose, loadLibraries, loadTemplates } from "./libs.js";
import {
  addLittlefs, canRemoveLittlefs, describeSectors, getSectorSize, getSize, hasOwnDriver, removeLittlefs, setSize,
} from "./littlefs.js";
import { appendLog } from "./log.js";
import { getMicro } from "./micro.js";
import {
  addMongoose, canRemoveMongoose, getInterface, listInterfaces, removeMongoose, setInterface,
} from "./mongoose.js";
import { update } from "./util.js";

const getChip = ({ micro, board }) => getMicro(micro ?? "", board);

// Change the project. fn(project, m, templates, library) returns a new one, see patch.js, or throws an
// error, then nothing is changed. wanted: libraries to load for it, see loadLibraries(). Return true
// on success
async function change(sigState, what, wanted, fn) {
  const { micro, board } = sigState.value;
  try {
    const [templates, library] = await Promise.all([loadTemplates(), loadLibraries(wanted)]);
    // Things can change during the download
    const { files, breakpoints = {}, openDirs, file, ...state } = sigState.value;
    if (state.micro !== micro || state.board !== board || sigDebug.value) return false;
    const project = fn({ files, breakpoints }, getChip(state), templates, library);
    update(sigState, {
      ...project,
      openDirs: hasMongoose(files) ? openDirs : { ...openDirs, mongoose: false }, // Add it collapsed
      file: !file || file in project.files ? file : "main.c", // The open file stays open
      messages: [],
      moveTo: null,
      isEdited: true,
      isStale: true,
    });
    return true;
  } catch (err) {
    showError(sigState, `Can't ${what}: ${err.message}`);
    return false;
  }
}

async function switchMongoose(sigState) {
  if (hasMongoose(sigState.value.files)) {
    const remove = (project, m, templates) =>
      removeMongoose(hasLittlefs(project.files) ? removeLittlefs(project, m, templates) : project, m, templates);
    if (await change(sigState, "remove Mongoose", {}, remove)) appendLog(sigState, "Removed Mongoose");
  } else if (await change(sigState, "add Mongoose", { hasMongoose: true }, addMongoose)) {
    appendLog(sigState, "Added Mongoose. Build, flash, and open the IP address of the board in a browser");
  }
}

// LittleFS needs Mongoose, see littlefs.js
async function switchLittlefs(sigState) {
  if (hasLittlefs(sigState.value.files)) {
    if (await change(sigState, "remove LittleFS", {}, removeLittlefs)) {
      const isKept = hasOwnDriver(sigState.value.files);
      appendLog(sigState, `Removed LittleFS${isKept ? ". Your changes are kept in flash.c" : ""}`);
    }
    return;
  }
  if (await change(sigState, "add LittleFS", { hasLittlefs: true }, addLittlefs)) {
    const hasNetwork = getInterface(sigState.value.files, getChip(sigState.value)) !== "none";
    const hint = hasNetwork ? ", or open /files/ in a browser" : "";
    appendLog(sigState, `Added LittleFS. Use fopen(), mkdir() and so on${hint}`);
  }
}

const HINTS = {
  none: "Mongoose has no network and no web server now",
  ethernet: "Connect the Ethernet cable",
  usb: "Connect the USB connector of the MCU to a computer, and open http://192.168.7.1",
  w5500: "Connect the W5500 module, its pins are in mongoose_app.c",
};

async function selectInterface(sigState, name) {
  const select = (project, m) => setInterface(project, m, name);
  if (await change(sigState, "change the connectivity", {}, select)) appendLog(sigState, HINTS[name]);
}

async function resize(sigState, text) {
  const { files } = sigState.value;
  if (+text === getSize(files, getChip(sigState.value))) return;
  const set = (project, m) => setSize(project, m, Number(text));
  if (await change(sigState, "change the filesystem size", {}, set)) {
    appendLog(sigState, `Filesystem size is ${+text} Kb. Files that are on the board now will be lost`);
  }
}

// The switch of a library. onswitch: adds or removes it, isAdded(files) tells the result
function LibrarySwitch({ sigState, name, isAdded, canSwitch, onswitch }) {
  const onchange = async ({ target }) => {
    await onswitch(sigState);
    target.checked = isAdded(sigState.value.files); // It can fail
  };
  return html`<input
    type="checkbox"
    class="toggle"
    aria-label=${name}
    checked=${isAdded(sigState.value.files)}
    disabled=${!canSwitch || !!sigDebug.value}
    onchange=${onchange}
  />`;
}

// Settings of LittleFS, a part of the Mongoose settings
function Littlefs({ sigState }) {
  const { files } = sigState.value;
  const m = getChip(sigState.value);
  const isSupported = getSectorSize(m) > 0;
  const canAdd = isSupported && hasMongoose(files);
  const onchange = async ({ target }) => {
    await resize(sigState, target.value.trim());
    target.value = getSize(sigState.value.files, getChip(sigState.value)); // It can fail
  };
  return html`
    ${m && html`<div class="text-muted">
      Flash: ${describeSectors(m)} ${isSupported ? "sectors" : "(not supported)"}
    <//>`}
    <label class="flex items-center gap-2">
      <span class="flex-1 min-w-0 truncate">Enable LittleFS<//>
      <${LibrarySwitch}
        sigState=${sigState}
        name="Enable LittleFS"
        isAdded=${hasLittlefs}
        canSwitch=${hasLittlefs(files) ? canRemoveLittlefs(files, m) : canAdd}
        onswitch=${switchLittlefs}
      />
    <//>
    <label class="flex items-center gap-2">
      Filesystem size, Kb:
      <${Input}
        classes="ml-auto w-12"
        height="h-5"
        value=${isSupported ? getSize(files, m) : ""}
        disabled=${!isSupported || !hasLittlefs(files) || !!sigDebug.value}
        onchange=${onchange}
      />
    <//>
  `;
}

const NAME = "Mongoose (HTTP,MQTT,TLS)";

// A line with Mongoose. Click on it opens its settings
function Mongoose({ sigState }) {
  const { files, isMongooseOpen: isOpen = false } = sigState.value;
  const m = getChip(sigState.value);
  const hasFiles = Object.keys(files).length > 0;
  const canRemove = canRemoveMongoose(files) && (!hasLittlefs(files) || canRemoveLittlefs(files, m));
  const canSwitch = !!m && (hasMongoose(files) ? canRemove : hasFiles);
  const onchange = async ({ target }) => {
    await selectInterface(sigState, target.value);
    target.value = getInterface(sigState.value.files, getChip(sigState.value)); // It can fail
  };
  return html`<div class="flex flex-col gap-2">
    <div class="flex items-center gap-2">
      <button
        type="button"
        class="flex-1 min-w-0 flex items-center gap-1.5 text-left ${canSwitch ? "" : "text-muted"}"
        aria-expanded=${isOpen}
        onclick=${() => update(sigState, { isMongooseOpen: !isOpen })}
      >
        <${Caret} isOpen=${isOpen} />
        <span class="min-w-0 truncate">${NAME}<//>
      <//>
      <${LibrarySwitch}
        sigState=${sigState}
        name=${NAME}
        isAdded=${hasMongoose}
        canSwitch=${canSwitch}
        onswitch=${switchMongoose}
      />
    <//>
    ${isOpen && html`<div class="ml-[18px] flex flex-col gap-2">
      <label class="flex items-center gap-2">
        Connectivity:
        <${Select}
          classes="ml-auto w-36"
          isSmall
          options=${listInterfaces(m)}
          value=${getInterface(files, m)}
          disabled=${!m || !canRemoveMongoose(files) || !!sigDebug.value}
          onchange=${onchange}
        />
      <//>
      <${Littlefs} sigState=${sigState} />
    <//>`}
  <//>`;
}

export const Libraries = ({ sigState }) => html`
  <div class="text-[11px] font-bold uppercase">Libraries:<//>
  <${Mongoose} sigState=${sigState} />
`;
