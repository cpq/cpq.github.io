import { h, html, useSignal } from "./bundle.js";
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

function NewFile({ sigState }) {
  const sigError = useSignal(null);
  const onkeydown = (ev) => {
    if (ev.key !== "Enter" && ev.key !== "Escape") return;
    const path = ev.target.value.trim();
    sigError.value = ev.key === "Enter" && path ? addFile(sigState, path) : null;
    if (!sigError.value) ev.target.value = "";
  };
  return html`<div class="px-2 pt-1">
    <input
      type="text"
      class="w-full bg-transparent outline-none placeholder:text-neutral-600"
      placeholder="new file"
      aria-label="New file name"
      spellcheck="false"
      oninput=${() => (sigError.value = null)}
      onkeydown=${onkeydown}
    />
    ${sigError.value && html`<div class="text-xs text-red-400">${sigError.value}<//>`}
  <//>`;
}

function File({ name, path, level, sigState }) {
  const isSelected = sigState.value.file === path;
  // Click on the selected file closes it
  const onclick = () => {
    sigState.value = { ...sigState.value, file: isSelected ? "" : path, moveTo: null };
  };
  return html` <div
    class="group flex items-center justify-between gap-2 pr-3 cursor-pointer ${isSelected
      ? "bg-neutral-700"
      : ""}"
    style=${`padding-left:${8 + level * 14}px`}
    onclick=${onclick}
  >
    <span>${name}<//>
    <${DeleteButton} path=${path} sigState=${sigState} />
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
    <div
      class="group flex items-center justify-between gap-2 pr-3 cursor-pointer font-semibold text-neutral-300"
      style=${`padding-left:${8 + level * 14}px`}
      onclick=${onclick}
    >
      <span><span class="font-mono">${isOpen ? "[-]" : "[+]"}<//> ${name}/<//>
      <${DeleteButton} path=${path} sigState=${sigState} />
    <//>
    ${isOpen ? h(Tree, { node, level: level + 1, base: path, sigState }) : null}
  `;
}

function Tree({ node, level, base, sigState }) {
  const dirs = Object.keys(node.dirs).sort();
  const files = node.files.sort((a, b) => a.name.localeCompare(b.name));
  return html`
    ${dirs.map((name) => {
      const path = base ? `${base}/${name}` : name;
      return h(Folder, { name, node: node.dirs[name], path, level, sigState });
    })}
    ${files.map((file) => h(File, { ...file, level, sigState }))}
  `;
}

function FileList({ sigState }) {
  const files = Object.keys(sigState.value.files ?? []);
  const tree = makeTree(files);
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
