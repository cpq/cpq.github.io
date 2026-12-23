import { html, useEffect, useRef, useSignal } from "./bundle.js";
import { Input } from "./controls.js";

const MIN_CHARS = 2; // Shorter words match almost every line
const MAX_RESULTS = 200;

// Return lines that contain the given text, ignoring case: { path, offset, row, line }.
// Order: project files, then CMSIS files of the selected chip, then other CMSIS files
export function searchFiles(files, text, micro) {
  const chip = (micro ?? "").slice(0, 9); // stm32f756zg -> stm32f756
  const rank = (path) => (!path.startsWith("cmsis_") ? 0 : chip && path.includes(chip) ? 1 : 2);
  const paths = Object.keys(files)
    .filter((path) => typeof files[path] === "string" && !path.startsWith("firmware."))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const re = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  const results = [];

  for (const path of paths) {
    const data = files[path];
    let row = 0; // Number of line ends before pos
    let pos = 0;
    let match;
    re.lastIndex = 0;
    while ((match = re.exec(data))) {
      for (let i; (i = data.indexOf("\n", pos)) >= 0 && i < match.index; pos = i + 1) row++;
      const end = data.indexOf("\n", match.index);
      const line = data.slice(pos, end < 0 ? data.length : end).trim();
      results.push({ path, offset: match.index, row, line });
      if (results.length >= MAX_RESULTS) return results;
      if (end < 0) break;
      re.lastIndex = end; // One result per line
    }
  }
  return results;
}

// Search field with a popup list of matched lines. Ctrl-F, or Cmd-F on Mac,
// moves focus to the field
export function Search({ sigState }) {
  const box = useRef();
  const sigText = useSignal("");
  const sigIsOpen = useSignal(false);
  const sigResults = useSignal(null); // null: not searched yet
  const sigSelected = useSignal(0);
  const text = sigText.value;
  const isOpen = sigIsOpen.value;
  const results = sigResults.value;
  const { files, micro } = sigState.value;

  const getInput = () => box.current.querySelector("input");

  useEffect(() => {
    const onkeydown = (ev) => {
      if (ev.ctrlKey === ev.metaKey || ev.shiftKey || ev.altKey) return;
      if (ev.key?.toLowerCase() !== "f") return;
      ev.preventDefault();
      ev.stopPropagation();
      getInput().focus();
      getInput().select();
    };
    // Capture the key before the editor, which has its own action for it
    document.addEventListener("keydown", onkeydown, true);
    return () => document.removeEventListener("keydown", onkeydown, true);
  }, []);

  // Search when the user stops typing
  useEffect(() => {
    if (!isOpen) return;
    if (text.trim().length < MIN_CHARS) {
      sigResults.value = null;
      return;
    }
    const timer = setTimeout(() => {
      sigResults.value = searchFiles(files ?? {}, text, micro);
      sigSelected.value = 0;
    }, 150);
    return () => clearTimeout(timer);
  }, [text, isOpen, files, micro]);

  // Keep the selected line visible
  useEffect(() => {
    box.current.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }, [sigSelected.value, results]);

  // Open the file at the matched line. The time makes a repeated click work
  const onselect = ({ path, offset }) => {
    getInput().blur();
    const moveTo = { path, offset, isHighlight: true, timestamp: Date.now() };
    sigState.value = { ...sigState.value, file: path, moveTo };
  };

  const onkeydown = (ev) => {
    const count = results?.length ?? 0;
    const move = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (ev.key === "Escape") getInput().blur();
    if (ev.key === "Enter" && count) onselect(results[sigSelected.value]);
    if (move) {
      ev.preventDefault(); // Do not move the text cursor
      if (count) sigSelected.value = (sigSelected.value + move + count) % count;
    }
  };

  return html`<div ref=${box} class="relative w-64">
    <${Input}
      classes="w-full pr-14"
      placeholder="Search all files"
      aria-label="Search all files"
      autocomplete="off"
      spellcheck=${false}
      value=${text}
      onInput=${(ev) => (sigText.value = ev.target.value)}
      onKeyDown=${onkeydown}
      onFocus=${() => (sigIsOpen.value = true)}
      onBlur=${() => (sigIsOpen.value = false)}
    />
    ${!isOpen && html`<kbd
      class="absolute right-1.5 top-1/2 -translate-y-1/2 px-1.5 rounded-sm border border-slate-400
        bg-slate-100 text-xs text-slate-500 pointer-events-none"
    >Ctrl-F<//>`}
    ${isOpen && results && html`<div
      class="absolute left-0 top-full mt-1 z-[100] w-[44rem] max-w-[60vw] max-h-96 overflow-auto
        rounded-sm bg-white text-black shadow-lg"
      onmousedown=${(ev) => ev.preventDefault() /* Keep focus in the field */}
    >
      ${results.map(({ path, row, line }, i) => html`<div
        class="flex gap-3 px-2 py-0.5 cursor-pointer hover:bg-gray-100
          ${i === sigSelected.value ? "active bg-gray-200" : ""}"
        title="${path}:${row + 1}"
        onclick=${() => onselect(results[i])}
      >
        <span class="shrink-0 text-teal-700">${path.split("/").pop()}:${row + 1}<//>
        <span class="truncate font-mono text-xs leading-5">${line}<//>
      <//>`)}
      ${!results.length && html`<div class="px-2 py-0.5 text-gray-500">No matches<//>`}
      ${results.length >= MAX_RESULTS && html`<div class="px-2 py-0.5 text-gray-500">
        Only the first ${MAX_RESULTS} matches are shown
      <//>`}
    <//>`}
  <//>`;
}
