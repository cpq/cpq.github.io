// Adds Mongoose, a TCP/IP stack with a web server, to the project, and removes it. See ../mongoose/
// The code that uses it is in mongoose/net.c, main.c gets only MAIN_LINES

import { html } from "./bundle.js";
import { showError } from "./build.js";
import { Toggle } from "./controls.js";
import { sigDebug } from "./debug.js";
import { shiftLines } from "./lines.js";
import { appendLog } from "./log.js";
import { getMicro } from "./micro.js";
import { update } from "./util.js";

// Ethernet drivers, by MCU series
const DRIVERS = { c5: "STM32C", f4: "STM32F", f7: "STM32F", h5: "STM32H", h7: "STM32H", n6: "STM32N" };

const makeConfig = (driver) => `\
#pragma once
#include "hal.h"

// See https://mongoose.ws/docs/getting-started/build-options/
#define MG_ARCH MG_ARCH_ARMGCC
#define MG_TLS MG_TLS_BUILTIN

#define MG_ENABLE_TCPIP 1
#define MG_ENABLE_CUSTOM_MILLIS 1
#define MG_ENABLE_CUSTOM_RANDOM 1
#define MG_ENABLE_DRIVER_${driver} 1

// Place Ethernet driver's buffers into the DMA-accessible RAM, see link.ld
#define MG_ETH_RAM __attribute__((section(".eth_ram")))

// For static IP configuration, define MG_TCPIP_{IP,MASK,GW}
// By default, those are set to zero, meaning that DHCP is used
//
// #define MG_TCPIP_IP MG_IPV4(192, 168, 0, 10)
// #define MG_TCPIP_GW MG_IPV4(192, 168, 0, 1)
// #define MG_TCPIP_MASK MG_IPV4(255, 255, 255, 0)

// Construct MAC address from the MCU unique ID
#define MGUID ((uint32_t *) UID_BASE)
#define MG_SET_MAC_ADDRESS(mac)      \\
  do {                               \\
    mac[0] = 2;                      \\
    mac[1] = MGUID[0] & 255;         \\
    mac[2] = (MGUID[0] >> 10) & 255; \\
    mac[3] = (MGUID[0] >> 19) & 255; \\
    mac[4] = MGUID[1] & 255;         \\
    mac[5] = MGUID[2] & 255;         \\
  } while (0)

// Implemented in net.c
void mongoose_init(USART_TypeDef *uart);  // Start Ethernet, TCP/IP and a web server. Logs go to uart
void mongoose_poll(void);                 // Do the pending work, call it in the main loop
`;

const NET_C = `\
#include "mongoose.h"

static struct mg_mgr s_mgr;  // Mongoose event manager, holds all connections

// Print Mongoose logs to serial console
static void log_fn(char ch, void *param) {
  hal_uart_write_buf(param, &ch, 1);
}

uint64_t mg_millis(void) {
  return hal_get_tick();
}

bool mg_random(void *buf, size_t len) {
  for (size_t n = 0; n < len; n += sizeof(uint32_t)) {
    uint32_t r = hal_rng_read();
    memcpy((char *) buf + n, &r, n + sizeof(r) > len ? len - n : sizeof(r));
  }
  return true;
}

static void http_ev_handler(struct mg_connection *c, int ev, void *ev_data) {
  if (ev == MG_EV_HTTP_MSG) {
    struct mg_http_message *hm = (struct mg_http_message *) ev_data;
    if (mg_match(hm->uri, mg_str("/api/hi"), NULL)) {
      mg_http_reply(c, 200, "", "{%m:%lu}\\n", MG_ESC("message"), 42);
    } else {
      mg_http_reply(c, 500, "", "Tick: %llu", hal_get_tick());
    }
  }
}

void mongoose_init(USART_TypeDef *uart) {
  hal_ethernet_init();
  mg_log_set_fn(log_fn, uart);
  mg_mgr_init(&s_mgr);
  mg_http_listen(&s_mgr, "http://0.0.0.0", http_ev_handler, NULL);
}

void mongoose_poll(void) {
  mg_mgr_poll(&s_mgr, 0);
}
`;

// Lines that main.c gets: after #include "hal.h", before the superloop, and at its start
const MAIN_LINES = ['#include "mongoose.h"\n', "  mongoose_init(DEBUG_UART);\n", "    mongoose_poll();\n"];
const MAKE_LINES = "SOURCES += mongoose/net.c mongoose/mongoose.c\nCFLAGS += -Imongoose\n\n";

// Return the match of a regular expression in the file, starting from the given offset
function find(name, text, what, regex, from = 0) {
  const m = (text ?? "").slice(from).match(regex);
  if (!m) throw new Error(`no ${what} in ${name}`);
  return { start: from + m.index, end: from + m.index + m[0].length };
}

// Insert texts at the given offsets: [[offset, text], ...], ordered by the offset.
// Every text is one or more whole lines. Return the new text and breakpoints
function insert(text, lines, insertions) {
  for (const [offset, added] of insertions.reverse()) {
    const row = text.slice(0, offset).split("\n").length - 1;
    const end = { row: row + added.split("\n").length - 1, column: 0 };
    lines = shiftLines(lines, { action: "insert", start: { row, column: 0 }, end });
    text = text.slice(0, offset) + added + text.slice(offset);
  }
  return [text, lines];
}

function patchMain(text, lines) {
  const include = find("main.c", text, '#include "hal.h"', /^#include "hal\.h"[^\n]*\n/m);
  const main = find("main.c", text, "main()", /^int\s+main\s*\(/m);
  const loop = find("main.c", text, "endless loop with { }",
    /^[ \t]*(for\s*\(\s*;\s*;\s*\)|while\s*\(\s*(1|true)\s*\))\s*\{[^\n]*\n/m, main.end);
  // The user can change these lines, then they stay when Mongoose is removed. Do not add them again
  const existing = [/^#include "mongoose\.h"/m, /\bmongoose_init\s*\(/, /\bmongoose_poll\s*\(/];
  const insertions = [include.end, loop.start, loop.end].map((offset, i) => [offset, MAIN_LINES[i]]);
  return insert(text, lines, insertions.filter((x, i) => !existing[i].test(text)));
}

// Undo patchMain(). Lines that the user has changed stay
function restoreMain(text, lines) {
  for (const line of MAIN_LINES) {
    const offset = `\n${text}`.indexOf(`\n${line}`); // Only a whole line
    if (offset < 0) continue;
    const row = text.slice(0, offset).split("\n").length - 1;
    lines = shiftLines(lines, { action: "remove", start: { row, column: 0 }, end: { row: row + 1, column: 0 } });
    text = text.slice(0, offset) + text.slice(offset + line.length);
  }
  return [text, lines];
}

function patchMakefile(text) {
  if (text?.includes(MAKE_LINES)) return text; // Already patched
  const all = find("Makefile", text, "target all", /^all:/m);
  return insert(text, [], [[all.start, MAKE_LINES]])[0];
}

async function load(name) {
  const res = await fetch(`mongoose/${name}`);
  if (!res.ok) throw new Error(`failed to fetch ${name}: ${res.status}`);
  return res.text();
}

export const MONGOOSE_FILES = ["mongoose/mongoose.c", "mongoose/mongoose.h"];

// Return { path: text } of MONGOOSE_FILES
export async function loadMongoose() {
  const texts = await Promise.all(["mongoose.c", "mongoose.h"].map(load));
  return Object.fromEntries(MONGOOSE_FILES.map((path, i) => [path, texts[i]]));
}

export const hasMongoose = (files) => Object.hasOwn(files, MONGOOSE_FILES[0]);

// Mongoose can be removed only if addMongoose() has added it. In older projects, and in those from
// .zip files, its code is in main.c
const canRemove = (files) => String(files.Makefile ?? "").includes(MAKE_LINES);

// Files that use Mongoose: { path: text }. The user can change them
const makeNetFiles = (micro) => ({
  "mongoose/net.c": NET_C,
  "mongoose/mongoose_config.h": makeConfig(DRIVERS[getMicro(micro).series]),
});

// Add Mongoose files to the project, and start a web server in main.c. If something
// goes wrong, nothing is changed
async function addMongoose(sigState) {
  const { micro, board } = sigState.value;
  try {
    const library = await loadMongoose();
    // Things can change during the download
    const { files, breakpoints = {}, openDirs, file, ...state } = sigState.value;
    if (state.micro !== micro || state.board !== board || hasMongoose(files) || sigDebug.value) return;
    if (/\bmg_mgr_init\s*\(/.test(files["main.c"])) throw new Error("main.c already has code for it");
    const [main, lines] = patchMain(files["main.c"], breakpoints["main.c"] ?? []);
    const makefile = patchMakefile(files.Makefile);
    update(sigState, {
      // Files with changes of the user could stay from the last time, use them
      files: { ...makeNetFiles(micro), ...files, "main.c": main, Makefile: makefile, ...library },
      breakpoints: { ...breakpoints, "main.c": lines },
      openDirs: { ...openDirs, mongoose: true },
      file: file in files ? file : "main.c", // The open file stays open
      moveTo: null,
      isEdited: true,
      isStale: true,
    });
    appendLog(sigState, "Added Mongoose. Build, flash, and open the IP address of the board in a browser");
  } catch (err) {
    showError(sigState, `Can't add Mongoose: ${err.message}`);
  }
}

// Undo addMongoose(). Files with changes of the user stay, but they are not built
function removeMongoose(sigState) {
  const { files, breakpoints = {}, file, micro } = sigState.value;
  const added = makeNetFiles(micro);
  const isKept = (path) => !MONGOOSE_FILES.includes(path) && !(path in added && files[path] === added[path]);
  const keep = (obj) => Object.fromEntries(Object.entries(obj).filter(([path]) => isKept(path)));
  const [main, lines] = restoreMain(files["main.c"] ?? "", breakpoints["main.c"] ?? []);
  update(sigState, {
    files: {
      ...keep(files),
      ...("main.c" in files && { "main.c": main }),
      Makefile: files.Makefile.replace(MAKE_LINES, ""),
    },
    breakpoints: { ...keep(breakpoints), "main.c": lines },
    messages: [],
    file: isKept(file ?? "") ? file : "main.c",
    moveTo: null,
    isEdited: true,
    isStale: true,
  });
  const changed = Object.keys(added).filter((path) => path in files && isKept(path));
  const note = changed.length ? `. Your changes are kept in ${changed.join(", ")}` : "";
  appendLog(sigState, `Removed Mongoose${note}`);
}

// Adds and removes Mongoose
export function MongooseToggle({ sigState }) {
  const { files, micro } = sigState.value;
  const hasFiles = Object.keys(files).length > 0;
  const hasEthernet = !!micro && !!getMicro(micro)?.eth;
  const isAdded = hasMongoose(files);
  const canSwitch = isAdded ? canRemove(files) : hasFiles && hasEthernet;
  const isDisabled = !canSwitch || !!sigDebug.value;
  const onchange = async ({ target }) => {
    if (isAdded) removeMongoose(sigState);
    else await addMongoose(sigState);
    target.checked = hasMongoose(sigState.value.files); // It can fail
  };
  return html`<${Toggle}
    name="Mongoose TCP/IP"
    note=${hasFiles && !hasEthernet && "no Ethernet"}
    checked=${isAdded}
    disabled=${isDisabled}
    onchange=${onchange}
  />`;
}
