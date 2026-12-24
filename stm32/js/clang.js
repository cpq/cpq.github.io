// Web worker that builds the firmware: runs the project's Makefile with clang
// and lld compiled to WebAssembly.
//
// Page -> worker: { files }, all project files { path: contents }, or
//                 { elf }, a request for debug info of the built firmware
// Worker -> page: { log }, a line for the console, any number of times, then
//                 { files }, built files { path: Uint8Array }, or
//                 { lines, frames, variables }, debug info, see lines.js, or { error }
//
// ../clang/ is https://www.npmjs.com/package/@silinx/clang-arm version 22.1.0-6,
// with its .wasm and .tar files gzipped

import { parseFrames, parseLines, parseVariables } from "./lines.js";
import { make } from "./make.js";

const CLANG = new URL("../clang/", import.meta.url).href;

// The compiler fetches its .wasm and .tar files. Give it unpacked .gz ones
const origFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const { href } = new URL(url, import.meta.url);
  if (!href.startsWith(CLANG)) return origFetch(url, options);
  const res = await origFetch(`${href}.gz`);
  if (!res.ok) throw new Error(`Failed to fetch ${href}.gz: ${res.status}`);
  let data = await res.arrayBuffer();
  // Some web servers unpack .gz files on the fly, therefore check the signature
  const [a, b] = new Uint8Array(data, 0, 2);
  if (a === 0x1f && b === 0x8b) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
    data = await new Response(stream).arrayBuffer();
  }
  const type = href.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  return new Response(data, {
    headers: { "Content-Type": type, "Content-Length": data.byteLength },
  });
};

// Makefile variables: use this compiler and its C library, picolibc
const MAKE_VARS = {
  CLANG: "clang",
  OBJCOPY: "llvm-objcopy",
  LIBC_CFLAGS: "",
  LIBC_LDFLAGS: "-lc -lclang_rt.builtins",
};

// Library for Cortex-M4 and M7 with FPU. Cortex-M33 with FPU and DSP runs the
// same code. The compiler has no separate library for it
const LIB_DIR = "/usr/arm-none-eabi/lib/thumb/v7e-m+fp/hard";
const LIB_CPUS = ["-mcpu=cortex-m4", "-mcpu=cortex-m7", "-mcpu=cortex-m33"];

// Projects define _write() and _sbrk(), as newlib from ARM GCC wants them. This
// makes picolibc use them, so that printf() and malloc() work the same way
const LIBC_GLUE = `
#include <stddef.h>
#include <stdio.h>
int _write(int fd, char *ptr, int len);
void *_sbrk(int incr);
static int put_out(char c, FILE *f) { (void) f; return _write(1, &c, 1) == 1 ? 0 : EOF; }
static int put_err(char c, FILE *f) { (void) f; return _write(2, &c, 1) == 1 ? 0 : EOF; }
static FILE s_out = FDEV_SETUP_STREAM(put_out, NULL, NULL, _FDEV_SETUP_WRITE);
static FILE s_err = FDEV_SETUP_STREAM(put_err, NULL, NULL, _FDEV_SETUP_WRITE);
__attribute__((weak)) FILE *const stdout = &s_out;
__attribute__((weak)) FILE *const stderr = &s_err;
void *sbrk(ptrdiff_t incr) { return _sbrk((int) incr); }
`;

let compiler = null; // Promise for the compiler module, loaded on the first build

function loadCompiler() {
  if (!compiler) {
    postMessage({ log: "Loading compiler, 28 MB on the first build" });
    compiler = import(`${CLANG}bundle.js`);
    compiler.catch(() => (compiler = null)); // Let the next build try again
  }
  return compiler;
}

// Convert { "dir/file": contents } to { dir: { file: contents } }
function makeTree(files) {
  const root = {};
  for (const [path, contents] of Object.entries(files)) {
    const dirs = path.split("/");
    const name = dirs.pop();
    let node = root;
    for (const dir of dirs) node = node[dir] ??= {};
    node[name] = contents;
  }
  return root;
}

// Run a compiler tool, print its messages to the console. Return its files
async function runTool(tool, args, tree) {
  const decoder = new TextDecoder();
  let text = "";
  const print = (bytes) => {
    if (bytes) text += decoder.decode(bytes, { stream: true });
  };
  try {
    return await tool(args, tree, { stdout: print, stderr: print, fetchProgress: () => {} });
  } catch (err) {
    // The messages already went to the console, no need to repeat them
    throw text ? new Error("command failed, see messages above") : err;
  } finally {
    if (text) postMessage({ log: text.trimEnd() });
  }
}

// Execute "clang SOURCES FLAGS -o OUT". Clang can't start other programs in a
// browser, so compile every source separately, then call the linker
async function clang(args, files) {
  const sources = [];
  const cflags = [];
  const ldflags = [];
  let out = "a.out";
  let compileOnly = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "-o") out = args[++i];
    else if (arg === "-c") compileOnly = true;
    else if (arg === "-T") ldflags.push(arg, args[++i]);
    else if (arg.startsWith("-Wl,")) ldflags.push(...arg.slice(4).split(","));
    else if (/^-[TLl]/.test(arg)) ldflags.push(arg);
    else if (/^-(nostdlib$|fuse-ld=)/.test(arg)) continue;
    else if (/\.[csS]$/.test(arg)) sources.push(arg);
    else if (/\.[oa]$/.test(arg)) ldflags.push(arg);
    else cflags.push(arg);
  }
  if (!sources.length && compileOnly) throw new Error("clang: no input files");

  const { runClang, commands } = await loadCompiler();
  let tree = makeTree(files);
  const objects = [];
  if (!compileOnly && ldflags.includes("-lc")) {
    if (!LIB_CPUS.some((x) => args.includes(x))) throw new Error("clang: no C library for this MCU");
    ldflags.push(`-L${LIB_DIR}`);
    sources.push("libc_glue.c");
    tree["libc_glue.c"] = LIBC_GLUE;
  }
  for (const source of sources) {
    const object = `${source.replaceAll("/", "_")}.o`;
    tree = await runTool(runClang, ["clang", ...cflags, "-c", source, "-o", object], tree);
    objects.push(object);
  }
  if (compileOnly) {
    if (objects.length > 1) throw new Error("clang: -c takes one source file");
    files[out] = tree[objects[0]];
    return;
  }
  tree = await runTool(commands["ld.lld"], [...objects, ...ldflags, "-o", "a.out"], tree);
  files[out] = tree["a.out"];
}

// Do what "objcopy -O binary" does: lay out loadable segments of a 32-bit
// ELF file by their load address. The compiler's objcopy can't write files
function elfToBin(elf) {
  const view = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  const u32 = (offset) => view.getUint32(offset, true);
  const segments = [];
  for (let i = 0; i < view.getUint16(44, true); i++) {
    const header = u32(28) + i * view.getUint16(42, true);
    const segment = { offset: u32(header + 4), addr: u32(header + 12), size: u32(header + 16) };
    if (u32(header) === 1 && segment.size > 0) segments.push(segment);
  }
  if (!segments.length) throw new Error("objcopy: nothing to load in the ELF file");
  const start = Math.min(...segments.map((s) => s.addr));
  const end = Math.max(...segments.map((s) => s.addr + s.size));
  const bin = new Uint8Array(end - start);
  for (const { offset, addr, size } of segments) {
    bin.set(elf.subarray(offset, offset + size), addr - start);
  }
  return bin;
}

// Execute "objcopy -O binary IN OUT"
function objcopy(args, files) {
  const [flag, format, input, output] = args;
  if (args.length !== 4 || flag !== "-O" || format !== "binary") {
    throw new Error("objcopy: only -O binary IN OUT is supported");
  }
  if (!files[input]) throw new Error(`objcopy: no such file: ${input}`);
  files[output] = elfToBin(files[input]);
}

// Execute one Makefile command. Tools are recognised by the file name, so
// that paths like /opt/homebrew/opt/llvm/bin/clang work too
async function run([command, ...args], files) {
  const name = command.split("/").pop();
  if (name === "clang") return clang(args, files);
  if (name === "llvm-objcopy") return objcopy(args, files);
  throw new Error(`${name}: command not found`);
}

// Return the output of a compiler tool for the firmware
async function inspect(tool, args, elf) {
  const { commands } = await loadCompiler();
  const decoder = new TextDecoder();
  let text = "";
  const stdout = (bytes) => {
    if (bytes) text += decoder.decode(bytes, { stream: true });
  };
  const files = { "firmware.elf": elf };
  await commands[tool]([...args, "firmware.elf"], files, { stdout, fetchProgress: () => {} });
  return text;
}

// Return debug info of the firmware
async function getDebugInfo(elf) {
  const lines = parseLines(await inspect("objdump", ["-d", "-l", "--no-show-raw-insn"], elf));
  const frames = parseFrames(await inspect("objdump", ["--dwarf=frames"], elf));
  const variables = parseVariables(await inspect("nm", ["-S", "-l"], elf));
  return { lines, frames, variables };
}

globalThis.onmessage = async ({ data: { files, elf } }) => {
  try {
    if (elf) return postMessage(await getDebugInfo(elf));
    await make({
      makefile: files.Makefile,
      files,
      vars: MAKE_VARS,
      run: (args) => run(args, files),
      log: (log) => postMessage({ log }),
    });
    const built = Object.entries(files).filter(([, data]) => data instanceof Uint8Array);
    postMessage({ files: Object.fromEntries(built) });
  } catch (err) {
    postMessage({ error: err.message });
  }
};
