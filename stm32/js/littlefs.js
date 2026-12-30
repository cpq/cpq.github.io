// LittleFS, a filesystem on the last sectors of the internal flash: adds it to the project, removes
// it, and sets its size. See ../littlefs/ and libpanel.js. Mongoose connects it to the C library, so
// that fopen(), mkdir() and others work, and has a file manager for the browser. For projects, see
// patch.js, for m, see getMicro()

import { hasLittlefs } from "./libs.js";
import { addFiles, findPlace, insertLines, removeFiles, removeFolder, replaceLines } from "./patch.js";

const CONFIG = "mongoose_config.h";
const APP = "mongoose_app.c";

// Flash sector size in KB, by MCU series. Others have sectors that are too large
const SECTORS = { c5: 8, h5: 8, g4: 2, l4: 2 };
const MIN_SECTORS = 4;

// Return the sector size in KB, or 0 if LittleFS can't work on this MCU. G47x and G48x have another
// flash layout, and smaller chips have no space for it
export const getSectorSize = (m) =>
  (m && m.flash[0].length >= 128 && !(m.series === "g4" && /^[78]/.test(m.family)) && SECTORS[m.series]) || 0;

// Return flash sectors of any MCU as text, like "128x2Kb" or "4x16+1x64+7x128Kb". Some chips have an
// option bit for another layout, this is the one from the factory. See also flash.js
export function describeSectors({ series, family, flash }) {
  if (series === "n6") return "external";
  const size = flash.reduce((sum, x) => sum + x.length, 0);
  if (series !== "f4" && series !== "f7") {
    const sector = SECTORS[series] ?? (/^[ab]/.test(family) ? 8 : 128); // The rest are H7
    return `${size / sector}x${sector}Kb`;
  }
  // A bank has 4 small sectors, one that is 4 times larger, and the rest are 8 times larger
  const unit = series === "f7" && !/^[23]/.test(family) ? 32 : 16;
  const banks = series === "f4" && size === 2048 ? 2 : 1;
  const groups = [];
  let left = size / banks;
  for (const [max, sector] of [[4, unit], [1, unit * 4], [Infinity, unit * 8]]) {
    const count = Math.min(max, left / sector);
    left -= count * sector;
    if (count > 0) groups.push(`${count * banks}x${sector}`);
  }
  return `${groups.join("+")}Kb`;
}

const getDefaultSize = (m) => (m.flash[0].length >= 1024 ? 128 : m.flash[0].length / 8);

// Mongoose has flash drivers only for H5 and C5
const hasDriver = (m) => m.series === "h5" || m.series === "c5";

// Lines for mongoose_config.h. size: in KB
const makeConfig = (m, size) => `\
// LittleFS on the last MG_LFS_SIZE bytes of the internal flash. The size is also in link.ld
#define MG_ENABLE_LFS 1
#define MG_LFS_SIZE (${size} * 1024)
${hasDriver(m)
  ? `#define MG_OTA MG_OTA_STM32${m.series.toUpperCase()}  // It has the flash driver\n`
  : "#define MG_LFS_FLASH (&g_lfs_flash)\n"}
`;

// The last line of mongoose_config.h
const DECLARATION = "extern struct mg_flash g_lfs_flash;  // Implemented in flash.c\n";

const SIZE = /^(#define MG_LFS_SIZE \((?:1024 \* )?)(\d+)((?: \* 1024)?\))/m;

// Is flash.c a driver for LittleFS. If the user has changed it, it stays when LittleFS is removed
export const hasOwnDriver = (files) => /\bg_lfs_flash\b/.test(files["flash.c"]);

// Files that the user can change: { path: text }. templates: see loadTemplates()
const makeFiles = (m, templates) => (hasDriver(m) ? {} : { "flash.c": templates["flash.c"] });

const makeSources = (m) => `\
SOURCES += littlefs/lfs.c littlefs/lfs_util.c${hasDriver(m) ? "" : " flash.c"}
CFLAGS += -Ilittlefs -Wno-conversion -Wno-shadow

`;

// Both main.c and Mongoose have _write(). Let the linker call the one in main.c, and let that one
// pass everything but printf() to Mongoose
const WRAP_LINE = "LDFLAGS += -Wl,--wrap=_write\n";
const WRITE_LINE = "int _write(int fd, char *ptr, int len) {\n";
const WRAPPED_WRITE = `\
int __real__write(int fd, char *ptr, int len);  // Writes to files, it is in mongoose.c
int __wrap__write(int fd, char *ptr, int len) {
  if (fd > 2) return __real__write(fd, ptr, len);
`;

// Lines for mongoose_app.c: [line in it, the same line with ours]. A file manager, and a folder for it
const APP_ELSE = "    } else {\n      mg_http_reply(c, 500,";
const APP_LISTEN = "  mg_http_listen(&s_mgr,";
const APP_LINES = [
  [APP_ELSE, `\
    } else if (mg_match(hm->uri, mg_str("/files/#"), NULL)) {
      // File manager: open /files/ in a browser, or use curl:
      // curl IP/files/NAME --data-binary @FILE
      struct mg_http_serve_opts opts = {
          .root_dir = "/files/=/fs/",
          .enable_delete = true,
          .enable_upload = true,
          .enable_dir_listing = true,
      };
      mg_http_serve_dir(c, hm, &opts);
${APP_ELSE}`],
  [APP_LISTEN, `  mkdir("/fs", 0755);  // Files for /files/ are there\n${APP_LISTEN}`],
];

// Take the space for the filesystem away from the firmware. size: in KB, 0 to give it back
function reserveFlash({ files, breakpoints }, size) {
  const text = String(files["link.ld"] ?? "").replace(
    /^(\s*flash\(rx\)[^\n]*LENGTH = \d+k)(?: - \d+k)?/m, `$1${size ? ` - ${size}k` : ""}`);
  return { files: { ...files, ...("link.ld" in files && { "link.ld": text }) }, breakpoints };
}

// Return the size of the filesystem in KB. Without LittleFS, the one it would get
export function getSize(files, m) {
  const size = String(files[CONFIG] ?? "").match(SIZE)?.[2];
  return size ? +size : getSectorSize(m) && getDefaultSize(m);
}

// Set the size of the filesystem, in KB
export function setSize({ files, breakpoints }, m, size) {
  const sector = getSectorSize(m), min = sector * MIN_SECTORS, max = m.flash[0].length / 2;
  if (!(size >= min && size <= max && size % sector === 0)) {
    throw new Error(`it must be from ${min} to ${max} Kb, a multiple of ${sector}`);
  }
  const text = String(files[CONFIG] ?? "");
  if (!SIZE.test(text)) throw new Error(`no MG_LFS_SIZE in ${CONFIG}`);
  const changed = text.replace(SIZE, (all, before, old, after) => before + size + after);
  return reserveFlash({ files: { ...files, [CONFIG]: changed }, breakpoints }, size);
}

// LittleFS can be removed only if addLittlefs() has added it
export const canRemoveLittlefs = (files, m) =>
  !!getSectorSize(m) && String(files.Makefile ?? "").includes(makeSources(m));

// Add LittleFS to a project that has Mongoose. templates: see loadTemplates(), library: files of LittleFS
export function addLittlefs(project, m, templates, library) {
  const { files } = project;
  if (hasLittlefs(files)) return project;
  if (!(CONFIG in files)) throw new Error(`no ${CONFIG}`);
  if (/^[^/\n]*\bMG_ENABLE_LFS\b/m.test(files[CONFIG])) throw new Error(`${CONFIG} already has settings for it`);
  if (!hasDriver(m) && "flash.c" in files && !hasOwnDriver(files)) throw new Error("there is another flash.c");
  const size = getDefaultSize(m);
  project = addFiles(project, { ...makeFiles(m, templates), ...library });
  // Declarations are at the end of the file, settings are before them
  const config = files[CONFIG].replace(/\n*$/, "\n") + (hasDriver(m) ? "" : DECLARATION);
  project = { ...project, files: { ...project.files, [CONFIG]: config } };
  const place = findPlace(project, CONFIG, "comment", /^\/\/ Implemented in mongoose_app\.c\n|(?![^])/m);
  project = insertLines(project, CONFIG, place.start, makeConfig(m, size));
  const wrapped = replaceLines(project, "main.c", WRITE_LINE, WRAPPED_WRITE);
  if (!wrapped && /^\s*int\s+_write\s*\(/m.test(files["main.c"])) {
    throw new Error(`_write() in main.c must start with "${WRITE_LINE.trim()}"`);
  }
  project = wrapped ?? project;
  // If the user has changed mongoose_app.c, it gets no file manager
  for (const [from, to] of APP_LINES) project = replaceLines(project, APP, from, to) ?? project;
  const all = findPlace(project, "Makefile", "target all", /^all:/m);
  const lines = (wrapped ? WRAP_LINE : "") + makeSources(m);
  return reserveFlash(insertLines(project, "Makefile", all.start, lines), size);
}

// Undo addLittlefs(). Code with changes of the user stays
export function removeLittlefs(project, m, templates) {
  const undo = (path, from, to) => { project = replaceLines(project, path, from, to) ?? project; };
  const config = makeConfig(m, getSize(project.files, m));
  undo(CONFIG, config, "");
  undo(CONFIG, DECLARATION, "");
  for (const line of config.trim().split("\n")) undo(CONFIG, `${line}\n`, ""); // If some are changed
  undo("main.c", WRAPPED_WRITE, WRITE_LINE);
  if (/\b__(wrap|real)__write\b/.test(project.files["main.c"])) {
    throw new Error("_write() in main.c is changed, first rename __wrap__write() to _write() there");
  }
  undo("Makefile", makeSources(m), "");
  undo("Makefile", WRAP_LINE, "");
  for (const [from, to] of APP_LINES) undo(APP, to, from);
  return reserveFlash(removeFolder(removeFiles(project, makeFiles(m, templates)), "littlefs"), 0);
}
