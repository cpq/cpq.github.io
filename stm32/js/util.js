// Small functions that several modules use

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 255 -> "0xff"
export const hex = (n) => `0x${n.toString(16)}`;

// CMSIS files are downloaded for the build, they are not a part of the project
export const isCmsis = (path) => path.startsWith("cmsis_");

// Change some fields of the IDE state
export const update = (sigState, changes) => (sigState.value = { ...sigState.value, ...changes });

// Open a file, and highlight the line at the given offset for a moment
export const showText = (sigState, path, offset) =>
  update(sigState, { file: path, moveTo: { path, offset } });

// Place in the source code, or the address if it is not known
export const formatPlace = ({ path, line, addr }) => (path ? `${path}:${line}` : hex(addr));

// Escape a text to use it in a regular expression
export const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
