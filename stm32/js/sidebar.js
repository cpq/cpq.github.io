import { h, html } from "./bundle.js";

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

function File({ name, path, level, sigState }) {
  const isSelected = sigState.value.file === path;
  // Click on the selected file closes it
  const onclick = () => {
    sigState.value = { ...sigState.value, file: isSelected ? "" : path, moveTo: null };
  };
  return html` <div
    class="pr-4 cursor-pointer ${isSelected
      ? "bg-neutral-700"
      : ""}"
    style=${`padding-left:${8 + level * 14}px`}
    onclick=${onclick}
  >
    ${name}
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
      class="pr-4 cursor-pointer font-semibold text-neutral-300"
      style=${`padding-left:${8 + level * 14}px`}
      onclick=${onclick}
    >
      <span class="font-mono">${isOpen ? "[-]" : "[+]"}<//> ${name}/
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
  <//>`;
}

export function Sidebar({ sigState }) {
  return html` <div class="flex-grow min-h-0 flex flex-col">
    <${FileList} sigState=${sigState} />
  <//>`;
}
