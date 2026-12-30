// Changes that the IDE makes in files of the user, for libraries and pins. A project is
// { files, breakpoints }. Functions return a new one, breakpoints move together with the code

import { shiftLines } from "./lines.js";

const countLines = (text) => text.split("\n").length - 1;

// Replace whole lines between the offsets
export function replaceRange({ files, breakpoints }, path, start, end, added) {
  const text = files[path];
  const row = countLines(text.slice(0, start));
  const count = countLines(added) - countLines(text.slice(start, end));
  const lines = shiftLines(breakpoints[path] ?? [], {
    action: count > 0 ? "insert" : "remove",
    start: { row, column: 0 },
    end: { row: row + Math.abs(count), column: 0 },
  });
  return {
    files: { ...files, [path]: text.slice(0, start) + added + text.slice(end) },
    breakpoints: { ...breakpoints, [path]: lines },
  };
}

// Replace one or more whole lines with others. Return null if there are no such lines
export function replaceLines(project, path, from, to) {
  const offset = `\n${project.files[path] ?? ""}`.indexOf(`\n${from}`);
  return offset < 0 ? null : replaceRange(project, path, offset, offset + from.length, to);
}

// Return the place of the first match, { start, end }. what: its name for the error message, from:
// offset to start at
export function findPlace({ files }, path, what, regex, from = 0) {
  const m = String(files[path] ?? "").slice(from).match(regex);
  if (!m) throw new Error(`no ${what} in ${path}`);
  return { start: from + m.index, end: from + m.index + m[0].length };
}

// Insert whole lines at the given offset, which is a start of a line
export const insertLines = (project, path, offset, lines) =>
  replaceRange(project, path, offset, offset, lines);

// Add files, { path: text }. Those that are already there stay as they are
export const addFiles = ({ files, breakpoints }, added) => ({ files: { ...added, ...files }, breakpoints });

// Remove files, { path: text }. Files with another text stay, the user has changed them
export function removeFiles({ files, breakpoints }, removed) {
  const isKept = ([path]) => !Object.hasOwn(removed, path) || files[path] !== removed[path];
  const keep = (obj) => Object.fromEntries(Object.entries(obj).filter(isKept));
  return { files: keep(files), breakpoints: keep(breakpoints) };
}

// Remove a folder with everything in it, also files with changes of the user
export function removeFolder({ files, breakpoints }, folder) {
  const keep = (obj) => Object.fromEntries(Object.entries(obj).filter(([path]) => !path.startsWith(`${folder}/`)));
  return { files: keep(files), breakpoints: keep(breakpoints) };
}
