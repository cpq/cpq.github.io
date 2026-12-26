// Small functions that several modules use

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 255 -> "0xff"
export const hex = (n) => `0x${n.toString(16)}`;

// CMSIS files are downloaded for the build, they are not a part of the project
export const isCmsis = (path) => path.startsWith("cmsis_");

// Change some fields of the IDE state. Opening a file closes the view of a snapshot
export const update = (sigState, changes) =>
  (sigState.value = { ...sigState.value, ...("file" in changes && { snapshot: null }), ...changes });

// Size of all project files. The browser stores about 5 MB for the whole site
export const MAX_PROJECT_SIZE = 3 * 1024 * 1024;

export const isGoodPath = (path) => !path.split("/").some((x) => ["", ".", ".."].includes(x));

// Replace all files with the ones from outside: from a .zip file, or from a link.
// noCmsis: do not load CMSIS folders on page refresh, until the next build
export const replaceProject = (sigState, { board, micro, files, noCmsis }) => update(sigState, {
  board, micro, files, noCmsis,
  openDirs: {}, breakpoints: {}, messages: [], moveTo: null,
  file: "main.c" in files ? "main.c" : "",
  isEdited: true, // Do not replace files with the generated ones
  isStale: true,
});

// Open a file, and highlight the line at the given offset for a moment
export const showText = (sigState, path, offset) =>
  update(sigState, { file: path, moveTo: { path, offset } });

// Show the given line in the editor
export function showLine(sigState, path, line) {
  const before = sigState.value.files[path].split("\n").slice(0, line - 1);
  showText(sigState, path, before.reduce((sum, text) => sum + text.length + 1, 0));
}

// Place in the source code, or the address if it is not known
export const formatPlace = ({ path, line, addr }) => (path ? `${path}:${line}` : hex(addr));

// Escape a text to use it in a regular expression
export const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Syntax highlighting mode of Ace, by the file extension
const MODES = {
  c: "c_cpp", h: "c_cpp", ino: "c_cpp", js: "javascript", css: "css", html: "html",
  json: "json", md: "markdown",
};
export const getMode = (name) =>
  name.endsWith("Makefile") ? "makefile" : MODES[name.split(".").at(-1)] ?? "text";
