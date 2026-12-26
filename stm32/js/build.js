// Builds the project in a web worker, see clang.js

import { signal } from "./bundle.js";
import { mountCmsis } from "./cmsis.js";
import { accessDb } from "./db.js";
import { appendLog } from "./log.js";
import { setMessages } from "./messages.js";
import { update } from "./util.js";

// CMSIS and firmware, made by the build. Not a part of the project
export const isGenerated = (path) => /^(cmsis_|firmware\.)/.test(path);

// The firmware that was built last, kept in the browser for a page refresh: { buildId, files }
const DB = { name: "stm32-firmware", version: 1, storeName: "firmware" };
const DB_KEY = "last";

// Return firmware files of the given build, or nothing if they are not kept
export async function loadFirmware(buildId) {
  if (!buildId) return {};
  const saved = await accessDb(DB, "readonly", (store) => store.get(DB_KEY)).catch(() => null);
  return saved?.buildId === buildId ? saved.files : {};
}

function saveFirmware(buildId, files) {
  accessDb(DB, "readwrite", (store) => store.put({ buildId, files }, DB_KEY))
    .catch((err) => console.error("Can't keep the firmware for a page refresh:", err));
}

let worker = null; // Build worker, started on the first request
let cmsisMicro = null; // The worker has CMSIS files of this MCU, see checkFile()

// Send a message to the worker, return its response
function send(message, log) {
  worker ??= new Worker(new URL("./clang.js", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.log) log(data.log);
      else if (data.error !== undefined) reject(new Error(data.error));
      else resolve(data);
    };
    worker.onerror = (ev) => {
      worker = cmsisMicro = null; // Start a new one next time
      reject(new Error(ev.message || "failed to start the build worker"));
    };
    worker.postMessage(message);
  });
}

let last = Promise.resolve(); // Done when the worker is free

// Send a request to the worker when it has finished the previous ones, return its response
function request(message, log = () => {}) {
  const response = last.then(() => send(message, log));
  last = response.catch(() => {});
  return response;
}

// Look for errors in one source file, without building the firmware. Return { output },
// messages of the compiler. CMSIS files are large, send them only once
export async function checkFile({ micro, files }, path, log) {
  const cmsis = micro === cmsisMicro ? null : await mountCmsis(micro, () => {});
  if (cmsis) cmsisMicro = micro;
  const own = Object.fromEntries(Object.entries(files).filter(([name]) => !isGenerated(name)));
  return request({ check: path, files: own, cmsis }, log);
}

// Return debug info of the built firmware.elf: { lines, frames, functions, variables }, see
// lines.js and dwarf.js
export const getDebugInfo = (elf) => request({ elf });

export const sigBuilding = signal(null); // Promise of the build in progress

// Return true if firmware is built, and no files have changed after that
export const isBuilt = (state) => !!state.files?.["firmware.bin"] && !state.isStale;

// Print an error and make sure the console is visible
export function showError(sigState, text) {
  appendLog(sigState, text);
  update(sigState, { console: { ...sigState.value.console, open: true } });
}

// Build the project. Return firmware, or null on error
async function build(sigState) {
  const { micro, board } = sigState.value;
  const log = (line) => appendLog(sigState, line);
  const isSame = () => sigState.value.micro === micro && sigState.value.board === board;

  try {
    log(`Preparing CMSIS for ${micro}`);
    const cmsis = await mountCmsis(micro, log);
    if (!isSame()) return null;
    const files = { ...sigState.value.files, ...cmsis };
    for (const name in files) if (name.startsWith("firmware.")) delete files[name];
    // Changes made from now on are not in this build, they set isStale again
    update(sigState, { files, isStale: false, noCmsis: false, messages: [] });
    let output = "";
    const onlog = (text) => {
      log(text);
      output += `${text}\n`;
    };
    const { files: built } = await request({ files }, onlog)
      .finally(() => isSame() && setMessages(sigState, files, output));
    if (!isSame()) return null;
    const buildId = Date.now();
    update(sigState, { files: { ...sigState.value.files, ...built }, buildId });
    saveFirmware(buildId, Object.fromEntries(Object.entries(built).filter(([name]) => isGenerated(name))));
    for (const name in built) log(`${name}: ${built[name].length} bytes`);
    log("Build done");
    return built["firmware.bin"];
  } catch (err) {
    if (isSame()) showError(sigState, `Build failed: ${err.message}`);
    return null;
  }
}

// Build the project if it has changed. Return firmware, or null on error
export async function buildProject(sigState) {
  while (sigBuilding.value) await sigBuilding.value; // Build and flash buttons can be pressed together
  if (isBuilt(sigState.value)) return sigState.value.files["firmware.bin"];
  sigBuilding.value = build(sigState).finally(() => (sigBuilding.value = null));
  return sigBuilding.value;
}
