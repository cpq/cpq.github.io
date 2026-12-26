// Shares the project as a link. The project is in the link itself, after "#": the board, and
// files that differ from the ones that the IDE makes for that board. Nothing is uploaded

import { isGenerated, showError } from "./build.js";
import { sigDebug } from "./debug.js";
import { appendLog } from "./log.js";
import { generateProjectFiles, getMicro } from "./micro.js";
import { loadMongoose, MONGOOSE_FILES } from "./mongoose.js";
import { loadFiles } from "./toolbar.js";
import { isGoodPath, MAX_PROJECT_SIZE, replaceProject } from "./util.js";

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

// Return { board, micro, files, removed, hasMongoose }. files: new and changed ones,
// removed: names of deleted ones. Mongoose is large, and this site has it: leave it out
export async function getChanges({ board, micro, files }) {
  const original = await generateProjectFiles(micro, board);
  const changed = Object.entries(files).filter(([path, text]) =>
    !isGenerated(path) && !MONGOOSE_FILES.includes(path) && text !== original[path]);
  const binary = changed.find(([, text]) => typeof text !== "string");
  if (binary) throw new Error(`${binary[0]} is not a text file`);
  return {
    board, micro,
    files: Object.fromEntries(changed),
    removed: Object.keys(original).filter((path) => !Object.hasOwn(files, path)),
    hasMongoose: MONGOOSE_FILES.every((path) => Object.hasOwn(files, path)),
  };
}

// Opposite of getChanges(): return all project files
export async function applyChanges({ board, micro, files, removed, hasMongoose }) {
  if (!getMicro(micro, board)) throw new Error("unknown MCU");
  const isGood = ([path, text]) => isGoodPath(path) && !isGenerated(path) && typeof text === "string";
  if (!Object.entries(files).every(isGood)) throw new Error("bad project files");
  const all = {
    ...await generateProjectFiles(micro, board),
    ...(hasMongoose && await loadMongoose()),
    ...files,
  };
  for (const path of removed) delete all[path];
  return all;
}

// Copy the link to the clipboard. Return true if it is copied
export async function shareProject(sigState) {
  try {
    const changes = await getChanges(sigState.value);
    const link = location.href.split("#")[0] + PREFIX + await pack(changes);
    if (link.length > MAX_LINK) throw new Error("the project is too large for a link, use \"Backup project\"");
    await navigator.clipboard.writeText(link);
    appendLog(sigState, `Link to this project is copied, ${link.length} characters. Anyone who has it can read your code`);
    if (link.length > LONG_LINK) appendLog(sigState, "Some chats cut links that long, check that it opens");
    if (changes.hasMongoose) appendLog(sigState, "mongoose.c and mongoose.h are not in the link, it uses the ones from this site");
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
    const { board, micro, ...changes } = await unpack(text).catch(() => {
      throw new Error("the link is damaged or cut off");
    });
    const files = await applyChanges({ board, micro, ...changes });
    const size = Object.values(files).reduce((sum, x) => sum + x.length, 0);
    if (size > MAX_PROJECT_SIZE) throw new Error("the project is larger than 3 MB");
    if (sigDebug.value) throw new Error("stop debugging and open the link again");
    if (sigState.value.isEdited && !confirm("Replace your project with the one from the link? This can't be undone")) return;
    replaceProject(sigState, { board, micro, files, noCmsis: false });
    appendLog(sigState, `Loaded a project from the link, MCU: ${micro}`);
    loadFiles(sigState); // CMSIS folders
  } catch (err) {
    showError(sigState, `Can't open the project from the link: ${err.message}`);
  }
}
