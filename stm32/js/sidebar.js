import { h, html, useSignal } from "./bundle.js";
import { CMSIS_DIRS, sigLoading } from "./cmsis.js";
import { Icon } from "./controls.js";
import { sigDebug } from "./debug.js";

// CMSIS and firmware, made by the build. Not a part of the project
const isGenerated = (path) => /^(cmsis_|firmware\.)/.test(path);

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
function addFile(sigState, path) {
  const { files = {}, openDirs = {} } = sigState.value;
  const parts = path.split("/");
  const dirs = parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("/"));
  if (parts.some((x) => ["", ".", ".."].includes(x))) return "Bad file name";
  if (isGenerated(path)) return "This name is used by the build";
  if (Object.keys(files).some((x) => x.startsWith(`${path}/`))) return "There is such a folder";
  if (dirs.some((x) => Object.hasOwn(files, x))) return "A file can't be a folder";
  const isNew = !Object.hasOwn(files, path);
  sigState.value = {
    ...sigState.value,
    ...(isNew && { files: { ...files, [path]: "" }, isEdited: true, isStale: true }),
    openDirs: { ...openDirs, ...Object.fromEntries(dirs.map((x) => [x, true])) },
    file: path,
    moveTo: null,
  };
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
  sigState.value = {
    ...sigState.value,
    files: keep(files),
    breakpoints: keep(breakpoints),
    file: isKept(file ?? "") ? file : "",
    isEdited: true,
    isStale: true,
  };
}

// Shown when the mouse is over a file or a folder
function DeleteButton({ path, sigState }) {
  if (isGenerated(path) || sigDebug.value) return null;
  const onclick = (ev) => {
    ev.stopPropagation(); // Do not open the file
    remove(sigState, path);
  };
  return html`<button
    type="button"
    class="flex-none text-neutral-500 hover:text-neutral-200 opacity-0 group-hover:opacity-100 focus:opacity-100"
    title="Delete"
    aria-label="Delete ${path}"
    onclick=${onclick}
  >
    <${Icon} name="trash" css="width:0.8rem; height:0.8rem" />
  <//>`;
}

// Icons of the files: [name, icon, color]
const FILE_ICONS = [
  [/\.c$/, "letter-c", "text-sky-400"],
  [/\.h$/, "letter-h", "text-violet-400"],
  [/\.s$/i, "letter-s", "text-rose-400"],
  [/\.ld$/, "layers", "text-emerald-400"],
  [/^Makefile$/, "hammer", "text-orange-400"],
  [/^firmware\./, "chip", "text-teal-400"],
  [/./, "file", "text-neutral-500"],
];

const ICON_SIZE = "flex:none; width:0.85rem; height:0.85rem;";

// A line of the tree. Children are icons and a name, they go after the indent guides
const Row = ({ level, path, isSelected, onclick, sigState, children }) => html`<div
  class="group flex items-center gap-1.5 h-6 mx-1 pl-1 pr-2 rounded cursor-pointer
    ${isSelected ? "bg-teal-500/20 text-white" : "hover:bg-neutral-700/60"}
    ${isGenerated(path) && !isSelected ? "text-neutral-400" : ""}"
  title=${path}
  onclick=${onclick}
>
  <div class="flex-none self-stretch flex -mr-1.5">
    ${Array.from({ length: level }, () => html`<span class="ml-[6px] w-[10px] border-l border-neutral-700" />`)}
  <//>
  ${children}
  <${DeleteButton} path=${path} sigState=${sigState} />
<//>`;

function NewFile({ sigState }) {
  const sigError = useSignal(null);
  const onkeydown = (ev) => {
    if (ev.key !== "Enter" && ev.key !== "Escape") return;
    const path = ev.target.value.trim();
    sigError.value = ev.key === "Enter" && path ? addFile(sigState, path) : null;
    if (!sigError.value) ev.target.value = "";
  };
  return html`<div>
    <label class="flex items-center gap-1.5 h-6 mx-1 pl-[22px] pr-2 rounded cursor-text text-neutral-600
      hover:text-neutral-400 focus-within:bg-neutral-700/60 focus-within:text-neutral-400">
      <${Icon} name="plus" css=${ICON_SIZE} />
      <input
        type="text"
        class="flex-1 min-w-0 bg-transparent outline-none text-slate-200 placeholder:text-neutral-600"
        placeholder="new file, e.g. a/b/foo.c"
        aria-label="New file name"
        spellcheck="false"
        oninput=${() => (sigError.value = null)}
        onkeydown=${onkeydown}
      />
    <//>
    ${sigError.value && html`<div class="pl-[46px] text-xs text-red-400">${sigError.value}<//>`}
  <//>`;
}

function File({ name, path, level, sigState }) {
  const isSelected = sigState.value.file === path;
  const [, icon, color] = FILE_ICONS.find(([re]) => re.test(name));
  // Click on the selected file closes it
  const onclick = () => {
    sigState.value = { ...sigState.value, file: isSelected ? "" : path, moveTo: null };
  };
  return html`<${Row} ...${{ level, path, isSelected, onclick, sigState }}>
    <${Icon} name=${icon} classes="ml-[18px] ${color}" css="${ICON_SIZE} stroke-width:3px" />
    <span class="flex-1 min-w-0 truncate">${name}<//>
  <//>`;
}

function Folder({ name, node, path, level, sigState }) {
  const isOpen = !!sigState.value.openDirs?.[path];
  const onclick = () => {
    sigState.value = {
      ...sigState.value,
      openDirs: { ...(sigState.value.openDirs ?? {}), [path]: !isOpen },
    };
  };
  return html`
    <${Row} ...${{ level, path, onclick, sigState }}>
      <${Icon}
        name="chevron-right"
        classes="text-neutral-500 transition-transform ${isOpen ? "rotate-90" : ""}"
        css="flex:none; width:12px; height:0.6rem; stroke-width:4px"
      />
      <${Icon}
        name=${isOpen ? "tree-folder-open" : "tree-folder"}
        classes=${isGenerated(path) ? "text-neutral-500" : "text-amber-400"}
        css="${ICON_SIZE} fill:currentColor; fill-opacity:0.25"
      />
      <span class="flex-1 min-w-0 truncate ${isGenerated(path) ? "" : "text-amber-100"}">${name}<//>
    <//>
    ${isOpen ? h(Tree, { node, level: level + 1, base: path, sigState }) : null}
  `;
}

// Takes the place of a CMSIS folder until it is downloaded and unpacked
const LoadingFolder = ({ name }) => html`<div
  class="flex items-center gap-1.5 h-6 mx-1 pl-1 pr-2 text-neutral-500"
  title="Loading ${name}"
>
  <${Icon} name="spinner" classes="animate-spin" css="flex:none; width:12px; height:12px; stroke-width:4px" />
  <${Icon} name="tree-folder" css=${ICON_SIZE} />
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

function FileList({ sigState }) {
  const files = Object.keys(sigState.value.files ?? []);
  const tree = makeTree(files);
  const isLoading = sigLoading.value > 0 && files.length > 0;
  for (const name of isLoading ? CMSIS_DIRS : []) tree.dirs[name] ??= { isLoading };
  return html` <div class="flex-grow overflow-auto py-2">
    <div
      class="font-bold border-b bg-neutral-800 px-4 py-1 flex items-center justify-between hidden"
    >
      <span>Project Files<//>
    <//>
    <${Tree} node=${tree} level=${0} base="" sigState=${sigState} />
    ${files.length > 0 && !sigDebug.value && html`<${NewFile} sigState=${sigState} />`}
  <//>`;
}

export function Sidebar({ sigState }) {
  return html` <div class="flex-grow min-h-0 flex flex-col">
    <${FileList} sigState=${sigState} />
  <//>`;
}
