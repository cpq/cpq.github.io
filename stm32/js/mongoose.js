// Mongoose, a TCP/IP stack with a web server: adds it to the project, removes it, and selects its
// network interface. See ../mongoose/ and libpanel.js. The code that uses Mongoose is in
// mongoose_app.c, main.c gets only MAIN_LINES

import { hasMongoose } from "./libs.js";
import { makePin } from "./micro.js";
import { addFiles, findPlace, insertLines, removeFiles, removeFolder, replaceLines } from "./patch.js";

const CONFIG = "mongoose_config.h";
const APP = "mongoose_app.c";

// Drivers of the built-in Ethernet, by MCU series
const DRIVERS = { c5: "STM32C", f4: "STM32F", f7: "STM32F", h5: "STM32H", h7: "STM32H", n6: "STM32N" };

// Lines of ../files/mongoose_app.c before MONGOOSE_GLOBALS and after MONGOOSE_INIT. setInterface()
// finds the place by them, so keep them the same there
const MGR_LINE = "static struct mg_mgr s_mgr;  // Mongoose event manager, holds all connections\n";
const LOG_LINE = "  mg_log_set_fn(log_fn, uart);\n";

// Return files that use Mongoose, { path: text }. The user can change them. m: see getMicro(),
// x: network interface, see INTERFACES, templates: see loadTemplates(), every placeholder there takes
// a whole line
function makeAppFiles(m, x, templates) {
  const lines = { MONGOOSE_DRIVER: x.config(m), MONGOOSE_GLOBALS: x.globals(m), MONGOOSE_INIT: x.init };
  const fill = (text) => text.replace(/^\$\{(\w+)\}\n/gm, (all, name) => lines[name] ?? all);
  return { [APP]: fill(templates[APP]), [CONFIG]: fill(templates[CONFIG]) };
}

// Return C code with the SPI bus of the W5500 module
function makeSpi({ leds, uart_pins }) {
  const used = `${leds},${uart_pins}`.split(",");
  const isFree = (pins) => !pins.some((x) => used.includes(x));
  const [sck, miso, mosi, cs] = [["A5", "A6", "A7", "A4"], ["B3", "B4", "B5", "A4"]].find(isFree)
    ?? ["A5", "A6", "A7", "A4"];
  return `
// SPI bus of the W5500 module, Mongoose's driver uses it. Any pins will do
#define W5500_SCK ${makePin(sck)}
#define W5500_MISO ${makePin(miso)}
#define W5500_MOSI ${makePin(mosi)}
#define W5500_CS ${makePin(cs)}
static struct hal_spi s_spi = {W5500_SCK, W5500_MISO, W5500_MOSI, W5500_CS};
struct mg_spi mg_spi = {&s_spi, hal_spi_begin, hal_spi_end, hal_spi_txn};
`;
}

// H74x and H75x have two USB controllers. hal_usb_init() starts the second one there
const hasTwoUsb = ({ family }) => /^[45]/.test(family);

const makeUsbConfig = (m) => `\
#define MG_ENABLE_DRIVER_USB_DWC2 1
#define MG_ENABLE_USB_ETHERNET 1
#define MG_USB_DWC2_BASE ${m.series === "l4" || hasTwoUsb(m) ? "USB_OTG_FS_PERIPH_BASE" : "USB_OTG_HS_PERIPH_BASE"}
#define MG_USB_DWC2_GCCFG USB_OTG_GCCFG_PWRDWN  // Power up the USB transceiver
#define MG_TCPIP_IP MG_IPV4(192, 168, 7, 1)     // The computer gets its address from the board
#define MG_TCPIP_MASK MG_IPV4(255, 255, 255, 0)
`;

// Network interfaces. m: see getMicro()
//   title: name for the user
//   isAvailable(m): does this MCU have it
//   config(m): lines for mongoose_config.h
//   globals(m), init: lines for mongoose_app.c. init calls a function from hal.h
const INTERFACES = {
  none: {
    title: "none",
    isAvailable: () => true,
    config: () => "#define MG_ENABLE_TCPIP_DRIVER_INIT 0  // No network driver\n",
    globals: () => "",
    init: "",
  },
  ethernet: {
    title: "built-in Ethernet",
    isAvailable: (m) => !!m.eth,
    config: (m) => `#define MG_ENABLE_DRIVER_${DRIVERS[m.series]} 1\n`,
    globals: () => "",
    init: "  hal_ethernet_init();\n",
  },
  // Mongoose's driver is for the controller that F4, F7 and other L4 have, too. But the clock setup
  // in their hal.h is not precise enough for USB
  usb: {
    title: "USB Ethernet",
    isAvailable: (m) => m.series === "h7" || (m.series === "l4" && ["96", "a6"].includes(m.family)),
    config: makeUsbConfig,
    globals: () => "",
    init: "  hal_usb_init();\n",
  },
  w5500: {
    title: "W5500 Ethernet",
    isAvailable: () => true,
    config: () => "#define MG_ENABLE_DRIVER_W5500 1\n",
    globals: makeSpi,
    init: "  hal_spi_init(&s_spi);\n",
  },
};

// Options for the selector: [value, title, is it disabled]
export const listInterfaces = (m) =>
  Object.entries(INTERFACES).map(([name, x]) => [name, x.title, !m || !x.isAvailable(m)]);

// Return the name of the interface that the project uses. Without Mongoose, the one it would use
export function getInterface(files, m) {
  const text = String(files[CONFIG] ?? files[APP] ?? "");
  if (/^[^/\n]*\b(MG_ENABLE_DRIVER_W5500|hal_spi_init)\b/m.test(text)) return "w5500";
  if (/^[^/\n]*\b(MG_ENABLE_DRIVER_USB_DWC2|hal_usb_init)\b/m.test(text)) return "usb";
  if (CONFIG in files && /^#define MG_ENABLE_TCPIP_DRIVER_INIT 0\b/m.test(text)) return "none";
  return text || m?.eth ? "ethernet" : "w5500";
}

// Lines that main.c gets: after #include "hal.h", before the superloop, and at its start
const MAIN_LINES = ['#include "mongoose.h"\n', "  mongoose_init(DEBUG_UART);\n", "    mongoose_poll();\n"];
const MAKE_LINES = "SOURCES += mongoose_app.c mongoose/mongoose.c\nCFLAGS += -Imongoose\n\n";

function patchMain(project) {
  const include = findPlace(project, "main.c", '#include "hal.h"', /^#include "hal\.h"[^\n]*\n/m);
  const main = findPlace(project, "main.c", "main()", /^int\s+main\s*\(/m);
  const loop = findPlace(project, "main.c", "endless loop with { }",
    /^[ \t]*(for\s*\(\s*;\s*;\s*\)|while\s*\(\s*(1|true)\s*\))\s*\{[^\n]*\n/m, main.end);
  // The user can change these lines, then they stay when Mongoose is removed. Do not add them again
  const existing = [/^#include "mongoose\.h"/m, /\bmongoose_init\s*\(/, /\bmongoose_poll\s*\(/];
  const text = project.files["main.c"];
  // Start from the last one, it does not move the others
  return [include.end, loop.start, loop.end].reduceRight((x, offset, i) =>
    (existing[i].test(text) ? x : insertLines(x, "main.c", offset, MAIN_LINES[i])), project);
}

function patchMakefile(project) {
  if (project.files.Makefile?.includes(MAKE_LINES)) return project;
  const all = findPlace(project, "Makefile", "target all", /^all:/m);
  return insertLines(project, "Makefile", all.start, MAKE_LINES);
}

// Mongoose can be removed only if addMongoose() has added it. In older projects, and in those from
// .zip files, its code is in main.c
export const canRemoveMongoose = (files) => String(files.Makefile ?? "").includes(MAKE_LINES);

// Projects that were made with an older version of the IDE have an older hal.h
function checkHal({ files }, { init }) {
  const name = init.match(/\w+/)?.[0];
  if (name && !new RegExp(`\\b${name}\\b`).test(files["hal.h"])) {
    throw new Error(`hal.h of this project has no ${name}(). New projects have it`);
  }
}

// Add Mongoose files to the project, and start a web server in main.c. For the project, see patch.js.
// m: see getMicro(), templates: see loadTemplates(), library: files of Mongoose
export function addMongoose(project, m, templates, library) {
  if (hasMongoose(project.files)) return project;
  if (/\bmg_mgr_init\s*\(/.test(project.files["main.c"])) throw new Error("main.c already has code for it");
  // If the user already has some of these files, use them
  const x = INTERFACES[getInterface(project.files, m)];
  checkHal(project, x);
  project = addFiles(project, { ...makeAppFiles(m, x, templates), ...library });
  return patchMakefile(patchMain(project));
}

// Undo addMongoose(). If the user has changed mongoose_app.c or mongoose_config.h, they stay
export function removeMongoose(project, m, templates) {
  project = removeFiles(project, makeAppFiles(m, INTERFACES[getInterface(project.files, m)], templates));
  for (const line of MAIN_LINES) project = replaceLines(project, "main.c", line, "") ?? project;
  project = replaceLines(project, "Makefile", MAKE_LINES, "") ?? project;
  return removeFolder(project, "mongoose");
}

// Select another network interface, see INTERFACES
export function setInterface(project, m, name) {
  const from = INTERFACES[getInterface(project.files, m)], to = INTERFACES[name];
  checkHal(project, to);
  const replace = (project, path, from, to) => {
    const result = replaceLines(project, path, from, to);
    if (!result) throw new Error(`${path} is changed, there is no "${from.trim().split("\n")[0]}"`);
    return result;
  };
  project = replace(project, CONFIG, from.config(m), to.config(m));
  project = replace(project, APP, MGR_LINE + from.globals(m), MGR_LINE + to.globals(m));
  return replace(project, APP, from.init + LOG_LINE, to.init + LOG_LINE);
}
