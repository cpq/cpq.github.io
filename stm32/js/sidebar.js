import { h, html } from "./bundle.js";
import { CMSIS_DIRS, sigLoading } from "./cmsis.js";
import { AddField, ButtonSet, Caret, DeleteButton, Icon, Indent } from "./controls.js";
import { sigDebug } from "./debug.js";
import { MongooseButton } from "./mongoose.js";
import { isReadonly } from "./project.js";
import { update } from "./util.js";
import { downloadZip, uploadZip } from "./zip.js";

function makeTree(paths) {
  const root = { dirs: {}, files: [] };
  for (const path of paths.sort()) {
    const parts = path.split("/");
    const file = parts.pop();
    let node = root;
    for (const part of parts) {
      node = node.dirs[part] ??= { dirs: {}, files: [] };
    }
    node.files.push({ name: file, path });
  }
  return root;
}

// Create an empty file and open it. "/" in the path makes folders. If the file exists,
// just open it. Return an error message, or null
export function addFile(sigState, path) {
  const { files, openDirs = {} } = sigState.value;
  const parts = path.split("/");
  const dirs = parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"));
  if (parts.some((x) => ["", ".", ".."].includes(x))) return "Bad file name";
  if (isReadonly(path)) return "This name is reserved";
  if (Object.keys(files).some((x) => x.startsWith(`${path}/`))) return "There is such a folder";
  if (dirs.some((x) => Object.hasOwn(files, x))) return "A file can't be a folder";
  const isNew = !Object.hasOwn(files, path);
  update(sigState, {
    ...(isNew && { files: { ...files, [path]: "" }, isEdited: true, isStale: true }),
    openDirs: { ...openDirs, ...Object.fromEntries(dirs.map((x) => [x, true])) },
    file: path,
    moveTo: null,
  });
  return null;
}

// Delete a file, or a folder with everything in it. Their breakpoints go, too
function remove(sigState, path) {
  const { files, file, breakpoints = {} } = sigState.value;
  const isKept = (x) => x !== path && !x.startsWith(`${path}/`);
  const keep = (obj) => Object.fromEntries(Object.entries(obj).filter(([x]) => isKept(x)));
  const count = Object.keys(files).filter((x) => !isKept(x)).length;
  const what = path in files ? path : `${path}/ with ${count} file(s)`;
  if (!confirm(`Delete ${what}? This can't be undone`)) return;
  update(sigState, {
    files: keep(files),
    breakpoints: keep(breakpoints),
    file: isKept(file ?? "") ? file : "",
    isEdited: true,
    isStale: true,
  });
}

// A line of the tree. Children go after the indent guides
const Row = ({ level, path, isSelected, onclick, sigState, children }) => html`<div
  class="group flex items-center gap-1.5 h-[22px] px-2 cursor-pointer
    ${isSelected ? "bg-selected" : "hover:bg-hover"}
    ${isReadonly(path) ? "text-muted" : ""}"
  title=${path}
  onclick=${onclick}
>
  <${Indent} level=${level} />
  ${children}
  ${!isReadonly(path) && !sigDebug.value && html`<${DeleteButton}
    label="Delete ${path}"
    onclick=${() => remove(sigState, path)}
  />`}
<//>`;

function File({ name, path, level, sigState }) {
  const isSelected = sigState.value.file === path && !sigState.value.snapshot;
  // Click on the selected file closes it
  const onclick = () => update(sigState, { file: isSelected ? "" : path, moveTo: null });
  return html`<${Row} ...${{ level, path, isSelected, onclick, sigState }}>
    <span class="ml-[18px] flex-1 min-w-0 truncate">${name}<//>
  <//>`;
}

function Folder({ name, node, path, level, sigState }) {
  const { openDirs } = sigState.value;
  const isOpen = !!openDirs?.[path];
  const onclick = () => update(sigState, { openDirs: { ...openDirs, [path]: !isOpen } });
  return html`
    <${Row} ...${{ level, path, onclick, sigState }}>
      <${Caret} isOpen=${isOpen} />
      <span class="flex-1 min-w-0 truncate">${name}<//>
    <//>
    ${isOpen ? h(Tree, { node, level: level + 1, base: path, sigState }) : null}
  `;
}

// Takes the place of a CMSIS folder until it is downloaded and unpacked
const LoadingFolder = ({ name }) => html`<div
  class="flex items-center gap-1.5 h-[22px] px-2 text-faint"
  title="Loading ${name}"
>
  <${Icon} name="spinner" classes="animate-spin" css="flex:none; width:12px; height:12px; stroke-width:4px" />
  <span class="flex-1 min-w-0 truncate">${name}<//>
<//>`;

function Tree({ node, level, base, sigState }) {
  const dirs = Object.keys(node.dirs).sort();
  const files = node.files.sort((a, b) => a.name.localeCompare(b.name));
  return html`
    ${dirs.map((name) => {
      const path = base ? `${base}/${name}` : name;
      if (node.dirs[name].isLoading) return h(LoadingFolder, { name });
      return h(Folder, { name, node: node.dirs[name], path, level, sigState });
    })}
    ${files.map((file) => h(File, { ...file, level, sigState }))}
  `;
}

// Shown in the empty sidebar. The arrow points up, at the board selector in the toolbar
const BoardHint = () => html`<div class="pl-8 pr-2 text-amber-400">
  <svg viewBox="0 0 48 64" class="mb-2 w-12 h-16" aria-hidden="true"
    fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M36 62C18 50 10 30 12 5M5 14l7-9 8 8" />
  <//>
  Select a board to start
<//>`;

function FileList({ sigState }) {
  const files = Object.keys(sigState.value.files);
  const tree = makeTree(files);
  const isLoading = sigLoading.value > 0 && files.length > 0;
  for (const name of isLoading ? CMSIS_DIRS : []) tree.dirs[name] ??= { isLoading };
  return html` <div class="flex-grow overflow-auto pt-2 pb-10">
    ${!sigState.value.board && !files.length && h(BoardHint)}
    <${Tree} node=${tree} level=${0} base="" sigState=${sigState} />
    ${files.length > 0 && !sigDebug.value && html`<${AddField}
      classes="pl-[26px] pr-2"
      placeholder="new file, e.g. a/b/foo.c"
      label="New file name"
      onadd=${(path) => addFile(sigState, path)}
    />`}
  <//>`;
}

// Floats over the file list, in the top right corner
function ZipButtons({ sigState }) {
  const hasFiles = Object.keys(sigState.value.files).length > 0;
  const buttons = [
    ["Restore from backup", "upload", !sigDebug.value, () => uploadZip(sigState)],
    ["Backup project", "download", hasFiles, () => downloadZip(sigState)],
  ];
  return html`<div class="absolute top-2 right-3 z-10 rounded bg-panel shadow-md shadow-black/40">
    <${ButtonSet} buttons=${buttons} align="right" />
  <//>`;
}

export function Sidebar({ sigState }) {
  return html` <div class="relative flex-grow min-h-0 flex flex-col bg-panel">
    <${ZipButtons} sigState=${sigState} />
    <${FileList} sigState=${sigState} />
    <${MongooseButton} sigState=${sigState} />
  <//>`;
}
