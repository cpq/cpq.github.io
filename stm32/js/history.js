// Backups section of the right panel: snapshots of the project, kept in the browser. The user
// takes them. A snapshot is { id, time, board, micro, files, hasMongoose, hasLittlefs }, for all
// but the first two see packProject()

import { html, signal } from "./bundle.js";
import { ButtonSet } from "./controls.js";
import { accessDb } from "./db.js";
import { sigDebug } from "./debug.js";
import { isSameFiles } from "./diff.js";
import { appendLog } from "./log.js";
import { listBinary, openProject, packProject } from "./project.js";
import { update } from "./util.js";
import { downloadZip, uploadZip } from "./zip.js";

const DB = { name: "stm32-history", version: 1, storeName: "snapshots" }; // A new version drops all

export const sigHistory = signal([]); // All snapshots, the oldest one is the first

// Wait for this before using sigHistory. Without the database, start with an empty list
const loaded = accessDb(DB, "readonly", (store) => store.getAll())
  // The first version of this section saved initial projects, too. Do not show them
  .then((list) => (sigHistory.value = list.filter((x) => !x.isInitial).sort((a, b) => a.time - b.time)))
  .catch((err) => console.error("Can't read backups:", err));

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
    .catch((err) => appendLog(sigState, `Can't delete the backup: ${err.message}`));
}

export async function takeSnapshot(sigState) {
  const snapshot = { id: crypto.randomUUID(), time: Date.now(), ...packProject(sigState.value) };
  await loaded;
  sigHistory.value = [...sigHistory.value, snapshot];
  await accessDb(DB, "readwrite", (store) => store.put(snapshot, snapshot.id))
    .catch((err) => appendLog(sigState, `Can't save the backup: ${err.message}`));
}

// Replace the project with a snapshot. The open file stays open
export async function loadSnapshot(sigState, snapshot) {
  const { file, files, isEdited } = sigState.value;
  const current = packProject(sigState.value);
  const isSaved = !listBinary(files).length && sigHistory.value.some((x) => isSame(x, current));
  const question = isEdited && !isSaved && "Your changes are not in a backup. Load this one and lose them?";
  try {
    if (!await openProject(sigState, snapshot, question)) return;
    if (file in sigState.value.files) update(sigState, { file });
    appendLog(sigState, `Loaded the backup of ${formatTime(snapshot.time)}`);
  } catch (err) {
    appendLog(sigState, `Can't load the backup: ${err.message}`);
  }
}

// Title of the section, with buttons to take a snapshot, and to load a project from a .zip file
export function HistoryTitle({ sigState }) {
  const hasFiles = Object.keys(sigState.value.files).length > 0;
  const buttons = [
    ["Load from .zip", "upload", !sigDebug.value, () => uploadZip(sigState)],
    ["Backup", "camera", hasFiles, () => takeSnapshot(sigState)],
  ];
  return html`Backups
    <div class="text-sm font-normal normal-case"><${ButtonSet} buttons=${buttons} align="right" /><//>`;
}

// A snapshot. There is little space, so the year is only in the tooltip
function Row({ sigState, snapshot }) {
  const { id, time, board, micro } = snapshot;
  const isSelected = sigState.value.snapshot === id;
  const isCurrent = isSameBoard(snapshot, sigState.value);
  const name = board === "custom" ? micro : board;
  const fileName = `stm32-${formatTime(time).replace(/\D/g, "-")}.zip`;
  const onselect = () => update(sigState, { snapshot: isSelected ? null : id });
  const buttons = [
    [isSelected ? "Hide diff" : "Diff against current", "diff", true, onselect],
    ["Download .zip", "download", true, () => downloadZip(sigState, snapshot, fileName)],
    ["Load", "upload", !sigDebug.value, () => loadSnapshot(sigState, snapshot)],
    ["Delete", "trash", true, () => deleteSnapshot(sigState, snapshot)],
  ];
  return html`<div
    class="flex items-center gap-2 px-3 py-0.5 ${isSelected ? "bg-selected" : "hover:bg-hover"}"
  >
    <span class="flex-1 min-w-0 truncate" title="${new Date(time).toLocaleString()}, ${name}">
      ${formatTime(time).slice(5)}${!isCurrent && html` <span class="text-faint">${name}<//>`}
    <//>
    <${ButtonSet} buttons=${buttons} align="right" />
  <//>`;
}

export const HistoryPanel = ({ sigState }) => html`<div class="flex-grow min-h-0 overflow-auto text-xs">
  ${sigHistory.value.toReversed().map((x) => html`<${Row} key=${x.id} sigState=${sigState} snapshot=${x} />`)}
<//>`;
