// Adds Mongoose, a TCP/IP stack with a web server, to the project. See ../mongoose/

import { html } from "./bundle.js";
import { showError } from "./build.js";
import { Button, Tooltip } from "./controls.js";
import { sigDebug } from "./debug.js";
import { takeSnapshot } from "./history.js";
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
`;

// Goes before main()
const FUNCTIONS = `\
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

`;

// Goes before the superloop
const INIT = `\
  hal_ethernet_init();

  struct mg_mgr mgr;
  mg_log_set_fn(log_fn, DEBUG_UART);
  mg_mgr_init(&mgr);
  mg_http_listen(&mgr, "http://0.0.0.0", http_ev_handler, NULL);

`;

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
  if (/^#include "mongoose\.h"/m.test(text)) return [text, lines]; // Already patched
  const include = find("main.c", text, '#include "hal.h"', /^#include "hal\.h"[^\n]*\n/m);
  const main = find("main.c", text, "main()", /^int\s+main\s*\(/m);
  const loop = find("main.c", text, "endless loop with { }",
    /^[ \t]*(for\s*\(\s*;\s*;\s*\)|while\s*\(\s*(1|true)\s*\))\s*\{[^\n]*\n/m, main.end);
  return insert(text, lines, [
    [include.end, '#include "mongoose.h"\n'],
    [main.start, FUNCTIONS],
    [loop.start, INIT],
    [loop.end, "    mg_mgr_poll(&mgr, 0);\n"],
  ]);
}

function patchMakefile(text) {
  if (/mongoose\/mongoose\.c/.test(text)) return text; // Already patched
  const all = find("Makefile", text, "target all", /^all:/m);
  return insert(text, [], [[all.start, "SOURCES += mongoose/mongoose.c\nCFLAGS += -Imongoose\n\n"]])[0];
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

const hasMongoose = (files) => Object.keys(files).some((x) => x.startsWith("mongoose/"));

// Add Mongoose files to the project, and start a web server in main.c. If something
// goes wrong, nothing is changed
async function addMongoose(sigState) {
  const { micro, board } = sigState.value;
  try {
    const library = await loadMongoose();
    // Things can change during the download
    const { files, breakpoints = {}, openDirs, ...state } = sigState.value;
    if (state.micro !== micro || state.board !== board || hasMongoose(files) || sigDebug.value) return;
    const [main, lines] = patchMain(files["main.c"], breakpoints["main.c"] ?? []);
    const makefile = patchMakefile(files.Makefile);
    takeSnapshot(sigState); // To get back to the project without Mongoose
    update(sigState, {
      files: {
        ...files,
        "main.c": main,
        Makefile: makefile,
        ...library,
        "mongoose/mongoose_config.h": makeConfig(DRIVERS[getMicro(micro).series]),
      },
      breakpoints: { ...breakpoints, "main.c": lines },
      openDirs: { ...openDirs, mongoose: true },
      file: "main.c",
      moveTo: null,
      isEdited: true,
      isStale: true,
    });
    appendLog(sigState, "Added Mongoose. Build, flash, and open the IP address of the board in a browser");
  } catch (err) {
    showError(sigState, `Can't add Mongoose: ${err.message}`);
  }
}

// Floats over the file list, in the bottom right corner
export function MongooseButton({ sigState }) {
  const { files, micro } = sigState.value;
  const hasFiles = Object.keys(files).length > 0;
  const hasEthernet = !!micro && !!getMicro(micro)?.eth;
  const title = hasFiles && !hasEthernet ? "Mongoose TCP/IP: this MCU has no Ethernet" : "Integrate mongoose TCP/IP";
  return html`<div class="absolute bottom-2 right-3 z-10 rounded bg-panel shadow-md shadow-black/40">
    <${Tooltip} text=${title} align="right" isAbove=${true}>
      <${Button}
        icon="network"
        aria-label=${title}
        disabled=${!hasFiles || !hasEthernet || hasMongoose(files) || !!sigDebug.value}
        onclick=${() => addMongoose(sigState)}
      />
    <//>
  <//>`;
}
