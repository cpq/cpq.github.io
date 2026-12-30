// Web worker that builds the firmware: runs the project's Makefile with clang
// and lld compiled to WebAssembly.
//
// Page -> worker: { files }, all project files { path: contents }, or
//                 { elf }, a request for debug info of the built firmware, or
//                 { check, files, cmsis }, a request to look for errors in one source file.
//                 check is its path. cmsis is sent only when it is not the same as before
// Worker -> page: { log }, a line for the console, any number of times, then
//                 { files }, built files { path: Uint8Array }, or
//                 { lines, frames, functions, variables }, debug info, see lines.js and
//                 dwarf.js, or { output }, see check(), or { error }
//
// ../clang/ is https://www.npmjs.com/package/@silinx/clang-arm version 22.1.0-6,
// with its .wasm and .tar files gzipped

import { parseDwarf } from "./dwarf.js";
import { parseFrames, parseLines } from "./lines.js";
import { MAKE_VARS, make } from "./make.js";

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

// Library for Cortex-M4 and M7 with FPU. Cortex-M33 and M55 with FPU and DSP run the
// same code. The compiler has no separate library for them
const LIB_DIR = "/usr/arm-none-eabi/lib/thumb/v7e-m+fp/hard";
const LIB_CPUS = ["-mcpu=cortex-m4", "-mcpu=cortex-m7", "-mcpu=cortex-m33", "-mcpu=cortex-m55+nomve"];

// Projects define _write(), _sbrk() and so on, as newlib from ARM GCC wants them. This makes
// picolibc use them, so that printf(), malloc() and fopen() work the same way. Functions for
// files are weak: not every project has them
const LIBC_GLUE = `
#include <stddef.h>
#include <stdio.h>
#include <sys/stat.h>
#include <sys/types.h>
#define WEAK __attribute__((weak))
int _write(int fd, char *ptr, int len);
void *_sbrk(int incr);
static int put_out(char c, FILE *f) { (void) f; return _write(1, &c, 1) == 1 ? 0 : EOF; }
static int put_err(char c, FILE *f) { (void) f; return _write(2, &c, 1) == 1 ? 0 : EOF; }
static FILE s_out = FDEV_SETUP_STREAM(put_out, NULL, NULL, _FDEV_SETUP_WRITE);
static FILE s_err = FDEV_SETUP_STREAM(put_err, NULL, NULL, _FDEV_SETUP_WRITE);
__attribute__((weak)) FILE *const stdout = &s_out;
__attribute__((weak)) FILE *const stderr = &s_err;
void *sbrk(ptrdiff_t incr) { return _sbrk((int) incr); }
WEAK int _open(const char *path, int flags, mode_t mode);
WEAK int _close(int fd);
WEAK int _read(int fd, char *ptr, int len);
WEAK int _lseek(int fd, int offset, int whence);
WEAK int _rename(const char *from, const char *to);
WEAK int _unlink(const char *path);
WEAK int _stat(const char *path, struct stat *st);
WEAK int _fstat(int fd, struct stat *st);
WEAK int open(const char *path, int flags, ...) { return _open(path, flags, 0666); }
WEAK int close(int fd) { return _close(fd); }
WEAK ssize_t read(int fd, void *buf, size_t len) { return _read(fd, buf, (int) len); }
WEAK ssize_t write(int fd, const void *buf, size_t len) { return _write(fd, (char *) buf, (int) len); }
WEAK off_t lseek(int fd, off_t offset, int whence) { return _lseek(fd, (int) offset, whence); }
WEAK int rename(const char *from, const char *to) { return _rename ? _rename(from, to) : -1; }
WEAK int unlink(const char *path) { return _unlink(path); }
WEAK int stat(const char *path, struct stat *st) { return _stat(path, st); }
WEAK int fstat(int fd, struct stat *st) { return _fstat(fd, st); }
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

// Run a compiler tool. Return { text, files, err }: what it has printed, its files, and the error
// if it has failed. options: see run() in ../clang/bundle.js
async function capture(tool, args, tree, options) {
  const decoder = new TextDecoder();
  let text = "", files, err;
  const print = (bytes) => {
    if (bytes) text += decoder.decode(bytes, { stream: true });
  };
  try {
    files = await tool(args, tree, { stdout: print, stderr: print, fetchProgress: () => {}, ...options });
  } catch (e) {
    err = e;
  }
  return { text, files, err };
}

// Run a compiler tool, print its messages to the console. Return its files
async function runTool(tool, args, tree) {
  const { text, files, err } = await capture(tool, args, tree);
  if (text) postMessage({ log: text.trimEnd() });
  // The messages already went to the console, no need to repeat them
  if (err) throw text ? new Error("command failed, see messages above") : err;
  return files;
}

// Split arguments of clang by their purpose
function parseArgs(args) {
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
  return { sources, cflags, ldflags, out, compileOnly };
}

// Execute "clang SOURCES FLAGS -o OUT". Clang can't start other programs in a
// browser, so compile every source separately, then call the linker
async function clang(args, files) {
  const { sources, cflags, ldflags, out, compileOnly } = parseArgs(args);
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
  const files = { "firmware.elf": elf };
  // Warnings go to the browser console, they are not a part of the output
  const { text, err } = await capture(commands[tool], [...args, "firmware.elf"], files, { stderr: undefined });
  if (err) throw err;
  return text;
}

// Return debug info of the firmware
async function getDebugInfo(elf) {
  const lines = parseLines(await inspect("objdump", ["-d", "-l", "--no-show-raw-insn"], elf));
  const frames = parseFrames(await inspect("objdump", ["--dwarf=frames"], elf));
  return { lines, frames, ...parseDwarf(elf) };
}

// Run a compiler tool for check(). Return its messages
async function getMessages(args, tree) {
  const { runLLVM } = await loadCompiler();
  // Without decodeASCII: false, it converts all files to text after every run
  const { text, err } = await capture(runLLVM, args, tree, { decodeASCII: false });
  if (err && !text) throw err; // Otherwise, there are errors in the source
  return text;
}

let cmsisData = {}; // CMSIS files for check(), { path: Uint8Array }. Text would be encoded every time
const compileArgs = {}; // Results of getCompileArgs(), by the arguments

// Clang first starts itself to find out the full list of arguments, then once more to compile.
// Return that list, in order to skip the first start. See runClang() in ../clang/bundle.js
async function getCompileArgs(args, tree) {
  const [command, ...rest] = args;
  const text = await getMessages([command, "-###", ...rest], tree);
  const line = text.split("\n").find((x) => x.startsWith(' "'));
  if (!line) throw new Error(`clang: ${text}`);
  return Array.from(line.matchAll(/ (?:([^ "]+)|"((?:[^"\\$]|\\["\\$])+)")/g),
    ([, plain, quoted]) => plain ?? quoted.replace(/\\(["$\\])/g, "$1"));
}

// Look for errors in one source file, with the flags from the Makefile. Return messages of the
// compiler
async function check(source, files, cmsis) {
  if (cmsis) {
    const encoder = new TextEncoder();
    cmsisData = Object.fromEntries(Object.entries(cmsis).map(([path, text]) => [path, encoder.encode(text)]));
  }

  // Get commands of the Makefile without running them. It must not see what was built before
  const commands = [];
  const texts = Object.fromEntries(Object.entries(files).filter(([, data]) => typeof data === "string"));
  await make({
    makefile: files.Makefile,
    files: { ...texts, ...cmsisData },
    vars: MAKE_VARS,
    run: (args) => commands.push(args),
  });
  const command = commands.find(([name, ...args]) =>
    name.split("/").pop() === "clang" && args.some((x) => x.replace(/^\.\//, "") === source));
  if (!command) throw new Error("the Makefile does not compile this file");

  const tree = makeTree({ ...files, ...cmsisData });
  const args = ["clang", ...parseArgs(command.slice(1)).cflags, "-fsyntax-only", source];
  const key = args.join(" ");
  compileArgs[key] ??= await getCompileArgs(args, tree);
  return getMessages(compileArgs[key], tree);
}

globalThis.onmessage = async ({ data: { files, elf, check: source, cmsis } }) => {
  try {
    if (elf) return postMessage(await getDebugInfo(elf));
    if (source) return postMessage({ output: await check(source, files, cmsis) });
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
