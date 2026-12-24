// Debug info of the firmware: source line table, stack frame table and variables.
//
// Line table tells which address belongs to which line. It is a list of
// { addr, path, line, name, start }, sorted by address. Each entry covers addresses
// up to the next one. name and start are the name and the address of the function.
// Code without debug info, like the C library, has null path

// "/./dir/file" -> "dir/file", as files are named in the project
const cleanPath = (path) => path.split("/").filter((x) => x && x !== ".").join("/");

// Make the line table from the output of "objdump -d -l"
export function parseLines(text) {
  const table = [];
  let name = "";
  let start = 0;
  let place = null; // Source line of the instructions that follow
  for (const s of text.split("\n")) {
    const func = s.match(/^([0-9a-f]+) <(.+)>:$/);
    const source = s.match(/^; (.+):(\d+)$/);
    const instruction = s.match(/^ *([0-9a-f]+):\s/);
    if (func) {
      name = func[2];
      start = parseInt(func[1], 16);
      place = { path: null, line: 0 };
    } else if (source && source[2] !== "0") { // Line 0: made by the compiler
      place = { path: cleanPath(source[1]), line: +source[2] };
    } else if (instruction && place) {
      table.push({ addr: parseInt(instruction[1], 16), ...place, name, start });
      place = null;
    }
  }
  return table.sort((a, b) => a.addr - b.addr);
}

// Return the entry of either table for the given address, or undefined
export const findPlace = (table, addr) => table.findLast((x) => x.addr <= addr);

// Return addresses where to stop at the given line. If the line has no code, take
// the next one that has. Inlined code gives several addresses, one per function
export function findAddresses(table, path, line) {
  const entries = table.filter((x) => x.path === path && x.line >= line);
  const nearest = Math.min(...entries.map((x) => x.line));
  const addrs = new Map(); // Function address -> its first address for that line
  for (const x of entries) {
    if (x.line === nearest && !addrs.has(x.start)) addrs.set(x.start, x.addr);
  }
  return [...addrs.values()];
}

// Make the stack frame table from the output of "objdump --dwarf=frames". It tells
// how to find the caller of the function at a given address. It is a list of
// { addr, reg, offset, saved }, sorted by address. Value of the register reg plus
// offset is the stack address before the call. saved is { register: offset from that
// address }, for registers saved on stack. Code without this info has null reg
export function parseFrames(text) {
  const table = [];
  const ends = []; // Ends of functions. Another function can start at the same address
  for (const s of text.split("\n")) {
    const func = s.match(/ FDE .*pc=[0-9a-f]+\.\.\.([0-9a-f]+)$/);
    const row = s.match(/^ *0x([0-9a-f]+): CFA=reg(\d+)([+-]\d+)?(.*)$/);
    if (func) ends.push({ addr: parseInt(func[1], 16), reg: null });
    if (!row) continue;
    const saved = {};
    for (const [, reg, offset] of row[4].matchAll(/reg(\d+)=\[CFA([+-]\d+)?\]/g)) {
      saved[reg] = +(offset ?? 0);
    }
    table.push({ addr: parseInt(row[1], 16), reg: +row[2], offset: +(row[3] ?? 0), saved });
  }
  return [...ends, ...table].sort((a, b) => a.addr - b.addr);
}

// Return global and static variables from the output of "nm -S -l": a list of
// { name, addr, size, path, line }. path and line: where the variable is defined
export function parseVariables(text) {
  const matches = text.matchAll(/^([0-9a-f]+) ([0-9a-f]+) [bd] (\S+)\t(.+):(\d+)$/gim);
  return [...matches]
    .map(([, addr, size, name, path, line]) => ({
      name, addr: parseInt(addr, 16), size: parseInt(size, 16), path: cleanPath(path), line: +line,
    }))
    .filter(({ size }) => size > 0); // Zero: made by the linker script
}

// Move line numbers after the text has been edited, in order to keep breakpoints
// at the same code. The last argument is a change event of the Ace editor
export function shiftLines(lines, { action, start, end }) {
  const count = end.row - start.row;
  const moved = lines.flatMap((line) => {
    const row = line - 1;
    if (action === "insert") {
      const isAfter = row > start.row || (row === start.row && start.column === 0);
      return isAfter ? line + count : line;
    }
    if (row <= start.row) return line;
    return row >= end.row ? line - count : []; // Drop deleted lines
  });
  return [...new Set(moved)];
}
