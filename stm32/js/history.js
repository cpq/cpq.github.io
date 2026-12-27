// History section of the right panel: snapshots of the project, kept in the browser. The user
// takes them, and adding Mongoose takes one, see mongoose.js. A snapshot is { id, time, board,
// micro, files, hasMongoose }, for the last four see packProject()

import { html, signal } from "./bundle.js";
import { Button, ButtonSet, Tooltip } from "./controls.js";
import { accessDb } from "./db.js";
import { sigDebug } from "./debug.js";
import { isSameFiles } from "./diff.js";
import { appendLog } from "./log.js";
import { listBinary, openProject, packProject } from "./project.js";
import { update } from "./util.js";

const DB = { name: "stm32-history", version: 1, storeName: "snapshots" }; // A new version drops all

export const sigHistory = signal([]); // All snapshots, the oldest one is the first

// Wait for this before using sigHistory. Without the database, start with an empty list
const loaded = accessDb(DB, "readonly", (store) => store.getAll())
  // The first version of this section saved initial projects, too. Do not show them
  .then((list) => (sigHistory.value = list.filter((x) => !x.isInitial).sort((a, b) => a.time - b.time)))
  .catch((err) => console.error("Can't read snapshots:", err));

// "2026-12-26 13:09", this is how they write it in Sweden
export const formatTime = (time) =>
  new Date(time).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });

const isSameBoard = (a, b) => a.board === b.board && a.micro === b.micro;
const isSame = (a, b) =>
  isSameBoard(a, b) && a.hasMongoose === b.hasMongoose && isSameFiles(a.files, b.files);

// The snapshot with the pressed "diff" icon: its changes are shown in place of the editor
export const getSelected = (state) => sigHistory.value.find((x) => x.id === state.snapshot);

export async function deleteSnapshot(sigState, { id }) {
  sigHistory.value = sigHistory.value.filter((x) => x.id !== id);
  await accessDb(DB, "readwrite", (store) => store.delete(id))
    .catch((err) => appendLog(sigState, `Can't delete the snapshot: ${err.message}`));
}

export async function takeSnapshot(sigState) {
  const snapshot = { id: crypto.randomUUID(), time: Date.now(), ...packProject(sigState.value) };
  await loaded;
  sigHistory.value = [...sigHistory.value, snapshot];
  await accessDb(DB, "readwrite", (store) => store.put(snapshot, snapshot.id))
    .catch((err) => appendLog(sigState, `Can't save the snapshot: ${err.message}`));
}

// Replace the project with a snapshot. The open file stays open
export async function loadSnapshot(sigState, snapshot) {
  const { file, files, isEdited } = sigState.value;
  const current = packProject(sigState.value);
  const isSaved = !listBinary(files).length && sigHistory.value.some((x) => isSame(x, current));
  const question = isEdited && !isSaved && "Your changes are not in a snapshot. Load this one and lose them?";
  try {
    if (!await openProject(sigState, snapshot, question)) return;
    if (file in sigState.value.files) update(sigState, { file });
    appendLog(sigState, `Loaded the snapshot of ${formatTime(snapshot.time)}`);
  } catch (err) {
    appendLog(sigState, `Can't load the snapshot: ${err.message}`);
  }
}

// Title of the section, with a button to take a snapshot
export const HistoryTitle = ({ sigState }) => html`History
  <div class="text-sm font-normal normal-case">
    <${Tooltip} text="Take a snapshot" align="right">
      <${Button}
        icon="camera"
        aria-label="Take a snapshot"
        disabled=${!Object.keys(sigState.value.files).length}
        onclick=${() => takeSnapshot(sigState)}
      />
    <//>
  <//>`;

function Row({ sigState, snapshot }) {
  const { id, time, board, micro } = snapshot;
  const isSelected = sigState.value.snapshot === id;
  const isCurrent = isSameBoard(snapshot, sigState.value);
  const name = board === "custom" ? micro : board;
  const onselect = () => update(sigState, { snapshot: isSelected ? null : id });
  const buttons = [
    [isSelected ? "Hide diff" : "Diff against current", "diff", true, onselect],
    ["Load", "undo", !sigDebug.value, () => loadSnapshot(sigState, snapshot)],
    ["Delete", "trash", true, () => deleteSnapshot(sigState, snapshot)],
  ];
  return html`<div
    class="flex items-center gap-2 px-3 py-0.5 ${isSelected ? "bg-selected" : "hover:bg-hover"}"
  >
    <span class="flex-1 min-w-0 truncate" title="${new Date(time).toLocaleString()}, ${name}">
      ${formatTime(time)}${!isCurrent && html` <span class="text-faint">${name}<//>`}
    <//>
    <${ButtonSet} buttons=${buttons} align="right" />
  <//>`;
}

export const HistoryPanel = ({ sigState }) => html`<div class="flex-grow min-h-0 overflow-auto text-xs">
  ${sigHistory.value.toReversed().map((x) => html`<${Row} key=${x.id} sigState=${sigState} snapshot=${x} />`)}
<//>`;
