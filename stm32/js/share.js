// Shares the project as a link. The project is in the link itself, after "#": the board, and
// files that differ from the ones that the IDE makes for that board, and breakpoints. Nothing is
// uploaded

import { showError } from "./build.js";
import { appendLog } from "./log.js";
import { generateProjectFiles, getMicro } from "./micro.js";
import { isReadonly, listBinary, openProject, packProject } from "./project.js";
import { isGoodPath, update } from "./util.js";

const PREFIX = "#project=";
const MAX_LINK = 100000; // Longer links do not work in many places
const LONG_LINK = 8000; // Can be too long for some chats

// Pass bytes or a text through a stream that packs or unpacks it, return bytes
const convert = async (data, stream) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());

// Object -> packed text that is safe to use in a link
export async function pack(object) {
  const bytes = await convert(JSON.stringify(object), new CompressionStream("deflate-raw"));
  const text = Array.from(bytes, (x) => String.fromCharCode(x)).join("");
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function unpack(text) {
  const data = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(data, (x) => x.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await convert(bytes, new DecompressionStream("deflate-raw"))));
}

// Return the project without files that the IDE makes for this board, see packProject(). files:
// new and changed ones, removed: names of deleted ones, breakpoints: { path: line numbers }
export async function getChanges(state) {
  const { files, ...project } = packProject(state);
  const original = await generateProjectFiles(project.micro, project.board);
  const hasLines = ([path, lines]) => Object.hasOwn(state.files, path) && lines.length > 0;
  return {
    ...project,
    files: Object.fromEntries(Object.entries(files).filter(([path, text]) => text !== original[path])),
    removed: Object.keys(original).filter((path) => !Object.hasOwn(files, path)),
    breakpoints: Object.fromEntries(Object.entries(state.breakpoints ?? {}).filter(hasLines)),
  };
}

// Opposite of getChanges(): return the project, see packProject(), with breakpoints. Old links do
// not have them
export async function applyChanges({ board, micro, files, removed, hasMongoose, hasLittlefs, breakpoints = {} }) {
  if (!getMicro(micro, board)) throw new Error("unknown MCU");
  const isGood = ([path, text]) => isGoodPath(path) && !isReadonly(path) && typeof text === "string";
  if (!Object.entries(files).every(isGood)) throw new Error("bad project files");
  const isLine = (x) => Number.isInteger(x) && x > 0;
  const areLines = (lines) => Array.isArray(lines) && lines.every(isLine);
  if (!Object.values(breakpoints).every(areLines)) throw new Error("bad breakpoints");
  const all = { ...await generateProjectFiles(micro, board), ...files };
  for (const path of removed) delete all[path];
  return { board, micro, files: all, hasMongoose, hasLittlefs, breakpoints };
}

// Copy the link to the clipboard. Return true if it is copied
export async function shareProject(sigState) {
  try {
    const changes = await getChanges(sigState.value);
    const link = location.href.split("#")[0] + PREFIX + await pack(changes);
    if (link.length > MAX_LINK) throw new Error("the project is too large for a link, download a backup instead");
    await navigator.clipboard.writeText(link);
    appendLog(sigState, `Link to this project is copied, ${link.length} characters. Anyone who has it can read your code`);
    if (link.length > LONG_LINK) appendLog(sigState, "Some chats cut links that long, check that it opens");
    const binary = listBinary(sigState.value.files);
    if (binary.length) appendLog(sigState, `Binary files are not in the link: ${binary.join(", ")}`);
    if (changes.hasMongoose) appendLog(sigState, "Files of libraries are not in the link, they come from this site");
    return true;
  } catch (err) {
    showError(sigState, `Can't share the project: ${err.message}`);
    return false;
  }
}

// If the page is opened by a link with a project, load that project
export async function openShared(sigState) {
  if (!location.hash.startsWith(PREFIX)) return;
  const text = location.hash.slice(PREFIX.length);
  // Otherwise, a page refresh loads the project again and drops the changes
  history.replaceState(null, "", location.href.split("#")[0]);
  try {
    const changes = await unpack(text).catch(() => {
      throw new Error("the link is damaged or cut off");
    });
    const project = await applyChanges(changes);
    const question = sigState.value.isEdited && "Replace your project with the one from the link? This can't be undone";
    if (!await openProject(sigState, project, question)) return;
    update(sigState, { breakpoints: project.breakpoints });
    appendLog(sigState, `Loaded a project from the link, MCU: ${project.micro}`);
  } catch (err) {
    showError(sigState, `Can't open the project from the link: ${err.message}`);
  }
}
