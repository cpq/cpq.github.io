// Downloads CMSIS files, and keeps them unpacked in the browser

import { signal } from "./bundle.js";
import { getMicro } from "./micro.js";

const DB_NAME = "stm32-cmsis-cache";
const DB_VERSION = 4; // Increase when paths of the cached files change
const STORE = "extracted";
const CORE_VERSION = "5.9.0";

// Wait for an IndexedDB request, return its result
const waitFor = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

// Open the cache, let fn(store) make a request to it, return the result
async function accessCache(mode, fn) {
  const req = indexedDB.open(DB_NAME, DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE);
    db.createObjectStore(STORE);
  };
  const db = await waitFor(req);
  try {
    return await waitFor(fn(db.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    db.close();
  }
}

// Return files of an archive. key: its name in the cache. dir: folder for the files.
// wanted: regular expression for the paths to unpack
async function fetchRepo({ key, dir, url, wanted }, log) {
  const cached = await accessCache("readonly", (store) => store.get(key));
  if (cached) {
    log(`Using cached extracted ${dir}`);
    return cached;
  }

  log(`Downloading ${dir}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  log(`Extracting ${dir}`);
  const zip = await JSZip.loadAsync(await res.arrayBuffer());
  const getName = (entry) => entry.name.replace(/^[^/]+\//, ""); // Everything is in one folder
  const entries = Object.values(zip.files).filter((x) => !x.dir && wanted.test(getName(x)));
  // Unpack all files at once. JSZip often pauses for a few ms, one by one it takes seconds
  const texts = await Promise.all(entries.map((x) => x.async("text")));
  const files = Object.fromEntries(entries.map((x, i) => [`${dir}/${getName(x)}`, texts[i]]));

  await accessCache("readwrite", (store) => store.put(files, key));
  log(`Cached ${entries.length} extracted files for ${dir}`);
  return files;
}

const loading = {}; // Results of fetchRepo(), by the key

// Like fetchRepo(), but several callers share one download
function loadRepo(repo, log) {
  loading[repo.key] ??= fetchRepo(repo, log).catch((err) => {
    delete loading[repo.key]; // Try again next time
    throw err;
  });
  return loading[repo.key];
}

export const CMSIS_DIRS = ["cmsis_arm", "cmsis_stm32"]; // Made by mountCmsis()
export const sigLoading = signal(0); // Number of mountCmsis() calls in progress

// Return CMSIS files for the given MCU: { path: text }
export async function mountCmsis(micro, log) {
  const m = getMicro(micro);
  if (!m) throw new Error(`Unsupported MCU: ${micro || "(none)"}`);
  const device = `cmsis_device_${m.series}`, version = m.cmsis_repo_version;
  const repos = [
    {
      key: `ARM-software/CMSIS_5@${CORE_VERSION}`,
      dir: CMSIS_DIRS[0],
      url: `cmsis/CMSIS_5-${CORE_VERSION}.zip`,
      wanted: /^CMSIS\/Core\/Include\//,
    },
    {
      key: `STMicroelectronics/${device}@${version}`,
      dir: CMSIS_DIRS[1],
      url: `cmsis/${device}-${version}.zip`,
      wanted: /^(Include|Source)\//,
    },
  ];
  sigLoading.value++;
  try {
    const mounted = {};
    for (const repo of repos) {
      const files = await loadRepo(repo, log);
      Object.assign(mounted, files);
      log(`Mounted ${Object.keys(files).length} files under ${repo.dir}/`);
    }
    return mounted;
  } finally {
    sigLoading.value--;
  }
}
