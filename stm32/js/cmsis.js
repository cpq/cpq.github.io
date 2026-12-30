// Downloads CMSIS files, and keeps them unpacked in the browser

import { signal } from "./bundle.js";
import { accessDb } from "./db.js";
import { getMicro } from "./micro.js";

// Increase the version when paths of the cached files change
const DB = { name: "stm32-cmsis-cache", version: 4, storeName: "extracted" };
const CORE_VERSION = "5.9.0";

// Return files of an archive. key: its name in the cache. dir: folder for the files.
// wanted: regular expression for the paths to unpack
async function fetchRepo({ key, dir, url, wanted }) {
  const cached = await accessDb(DB, "readonly", (store) => store.get(key));
  if (cached) return cached;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const zip = await JSZip.loadAsync(await res.arrayBuffer());
  const getName = (entry) => entry.name.replace(/^[^/]+\//, ""); // Everything is in one folder
  const entries = Object.values(zip.files).filter((x) => !x.dir && wanted.test(getName(x)));
  // Unpack all files at once. JSZip often pauses for a few ms, one by one it takes seconds
  const texts = await Promise.all(entries.map((x) => x.async("text")));
  const files = Object.fromEntries(entries.map((x, i) => [`${dir}/${getName(x)}`, texts[i]]));

  await accessDb(DB, "readwrite", (store) => store.put(files, key));
  return files;
}

const loading = {}; // Results of fetchRepo(), by the key

// Like fetchRepo(), but several callers share one download
function loadRepo(repo) {
  loading[repo.key] ??= fetchRepo(repo).catch((err) => {
    delete loading[repo.key]; // Try again next time
    throw err;
  });
  return loading[repo.key];
}

export const CMSIS_DIRS = ["cmsis_arm", "cmsis_stm32"]; // Made by mountCmsis()
export const sigLoading = signal(0); // Number of mountCmsis() calls in progress

// Return versions of the CMSIS folders, and links to their sources: { dir: { version, url } }
export function getCmsisVersions(micro) {
  const m = getMicro(micro ?? "");
  if (!m) return {};
  const make = (repo, version) => ({ version, url: `https://github.com/${repo}/tree/${version}` });
  return {
    [CMSIS_DIRS[0]]: make("ARM-software/CMSIS_5", CORE_VERSION),
    [CMSIS_DIRS[1]]: make(`STMicroelectronics/${m.cmsis_repo}`, m.cmsis_repo_version),
  };
}

// Return CMSIS files for the given MCU: { path: text }
export async function mountCmsis(micro) {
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
    for (const repo of repos) Object.assign(mounted, await loadRepo(repo));
    return mounted;
  } finally {
    sigLoading.value--;
  }
}
