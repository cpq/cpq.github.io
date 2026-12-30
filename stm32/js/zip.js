// Saves the project to a .zip file, and loads it back

import { isGenerated, showError } from "./build.js";
import { LITTLEFS_FILES, loadLibraries, MONGOOSE_FILES } from "./libs.js";
import { appendLog } from "./log.js";
import { Boards, getMicroList } from "./micro.js";
import { openProject } from "./project.js";
import { download } from "./toolbar.js";
import { isGoodPath, MAX_PROJECT_SIZE } from "./util.js";

// Download a project as a .zip file with the given name. For the project, see packProject().
// There are no CMSIS folders in it, the Makefile downloads them
export async function downloadZip(sigState, { files, ...project }, name) {
  try {
    const zip = new JSZip();
    const all = { ...files, ...await loadLibraries(project) };
    for (const [path, text] of Object.entries(all)) zip.file(`stm32/${path}`, text);
    download(await zip.generateAsync({ type: "blob", compression: "DEFLATE" }), name);
  } catch (err) {
    showError(sigState, `Download error: ${err.message}`);
  }
}

// Return a string, or the same bytes if this is not a text
function decode(bytes) {
  if (bytes.includes(0)) return bytes;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes); // Old sources
  }
}

// Return project files { path: data }. CMSIS and firmware are left out, the IDE makes them
async function readZip(blob) {
  const zip = await JSZip.loadAsync(blob);
  let entries = Object.values(zip.files)
    .filter((x) => !x.dir && !/^__MACOSX\/|(^|\/)\.DS_Store$/.test(x.name))
    .map((x) => [x.name.replace(/^\.\//, ""), x]);
  // Usually, everything is in one folder. Drop it
  const root = entries[0]?.[0].match(/^[^/]+\//)?.[0];
  if (root && entries.every(([path]) => path.startsWith(root))) {
    entries = entries.map(([path, x]) => [path.slice(root.length), x]);
  }
  entries = entries.filter(([path]) => isGoodPath(path) && !isGenerated(path));
  const files = {};
  let size = 0;
  for (const [path, x] of entries) {
    const bytes = await x.async("uint8array");
    size += bytes.length;
    if (size > MAX_PROJECT_SIZE) throw new Error("the project is larger than 3 MB");
    files[path] = decode(bytes);
  }
  if (!entries.length) throw new Error("no project files in it");
  return files;
}

// Return { board, micro } for the project. Its Makefile has the name of the chip in it,
// like startup_stm32f756xx.s. Keep the current selection if it is the same chip
function findMicro({ board, micro }, makefile) {
  const chip = String(makefile ?? "").match(/stm32[a-z]\d\w\w(?=xx)/i)?.[0].toLowerCase();
  const isMatching = (name) => !!chip && !!name?.startsWith(chip);
  if (micro && (!chip || isMatching(micro))) return { board, micro };
  const known = Boards.find((x) => isMatching(x.micro));
  if (known) return { board: known.name, micro: known.micro };
  const name = getMicroList().find(isMatching);
  if (name) return { board: "custom", micro: name };
  throw new Error(chip ? `${chip} is not supported` : "no MCU name in the Makefile, select a board first");
}

// Replace all files with the ones from the .zip file. If the Makefile needs a library that
// is not there, take it from this site. Zipped tutorials do not have libraries
async function loadZip(sigState, blob) {
  try {
    const files = await readZip(blob);
    const { board, micro } = findMicro(sigState.value, files.Makefile);
    const isMissing = ([path]) => !(path in files) && String(files.Makefile ?? "").includes(path);
    const hasMongoose = isMissing(MONGOOSE_FILES), hasLittlefs = isMissing(LITTLEFS_FILES);
    const question = sigState.value.isEdited && `Replace all files with ${blob.name}? This can't be undone`;
    if (!await openProject(sigState, { board, micro, files, hasMongoose, hasLittlefs }, question)) return;
    appendLog(sigState, `Loaded ${Object.keys(files).length} files from ${blob.name}, MCU: ${micro}`);
    const missing = [...(hasMongoose ? ["Mongoose"] : []), ...(hasLittlefs ? ["LittleFS"] : [])].join(" and ");
    if (missing) appendLog(sigState, `${blob.name} has no ${missing}, it uses the files from this site`);
  } catch (err) {
    showError(sigState, `Upload error: ${err.message}`);
  }
}

// Let the user choose a .zip file, and load it
export function uploadZip(sigState) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".zip";
  input.onchange = () => input.files[0] && loadZip(sigState, input.files[0]);
  input.click();
}
