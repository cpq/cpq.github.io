// Finds variables in the debug info of the firmware. The format is DWARF 5, see
// https://dwarfstd.org/dwarf5std.html. This is not a full reader: it knows only what
// clang makes from C code for Cortex-M

import { cleanPath } from "./lines.js";

// Numbers from the standard: kinds of entries, their attributes
const ARRAY = 0x01, ENUM = 0x04, PARAMETER = 0x05, BLOCK = 0x0b, MEMBER = 0x0d, POINTER = 0x0f;
const STRUCT = 0x13, FUNCTION_TYPE = 0x15, UNION = 0x17, INLINED = 0x1d, SUBRANGE = 0x21;
const ENUM_VALUE = 0x28, FUNCTION = 0x2e, VARIABLE = 0x34;
const LOCATION = 0x02, NAME = 0x03, BYTE_SIZE = 0x0b, BIT_SIZE = 0x0d, LINE_TABLE = 0x10;
const LOW_PC = 0x11, HIGH_PC = 0x12, CONST_VALUE = 0x1c, UPPER_BOUND = 0x2f, ORIGIN = 0x31;
const COUNT = 0x37, MEMBER_OFFSET = 0x38, DECL_FILE = 0x3a, DECL_LINE = 0x3b, ENCODING = 0x3e;
const FRAME_BASE = 0x40, SPECIFICATION = 0x47, TYPE = 0x49, RANGES = 0x55, BIT_OFFSET = 0x6b;
const STRINGS_BASE = 0x72, ADDR_BASE = 0x73, RANGES_BASE = 0x74, LOCATIONS_BASE = 0x8c;

const BOOL = 2;
const KINDS = { 4: "float", 5: "signed", 6: "signed" }; // By the encoding of a type
const SP = 13;
const ALWAYS = { start: 0, end: 2 ** 32 };
const decoder = new TextDecoder();

// Read numbers and strings one after another. pos: where to start, it moves forward
function makeReader(data, pos = 0) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const skip = (n) => (r.pos += n) - n; // Return the old position
  const leb = (isSigned) => { // Number of variable length, 7 bits in a byte
    let value = 0n, bits = 0n, byte;
    do {
      byte = data[r.pos++];
      value |= BigInt(byte & 127) << bits;
      bits += 7n;
    } while (byte & 128);
    return isSigned ? BigInt.asIntN(Number(bits), value) : value;
  };
  const r = {
    pos,
    u8: () => view.getUint8(skip(1)),
    u16: () => view.getUint16(skip(2), true),
    u32: () => view.getUint32(skip(4), true),
    bytes: (n) => data.subarray(skip(n), r.pos),
    leb,
    uleb: () => Number(leb()),
    text: () => decoder.decode(r.bytes(data.indexOf(0, r.pos) - r.pos + 1).subarray(0, -1)),
  };
  return r;
}

// Return { name: contents } of ELF sections
function getSections(elf) {
  const u32 = (pos) => makeReader(elf, pos).u32();
  const u16 = (pos) => makeReader(elf, pos).u16();
  const headers = Array.from({ length: u16(48) }, (_, i) => u32(32) + i * u16(46));
  const getData = (header) => elf.subarray(u32(header + 16), u32(header + 16) + u32(header + 20));
  const names = getData(headers[u16(50)]);
  return Object.fromEntries(headers.map((x) => [makeReader(names, u32(x)).text(), getData(x)]));
}

// Return variables of the firmware: { functions, variables }.
//   functions - a list of { start, end, variables }, parameters and local variables
//   variables - global and static variables
// A variable is { name, type, path, line, scope, places }.
//   type   - see below
//   path, line - where it is defined
//   scope  - a list of address ranges { start, end } where the variable exists
//   places - a list of { start, end, parts }: while the CPU is there, the value is in these
//            parts, one after another. Not set if it is not known
// A part has an optional size, and one of these:
//   data         - bytes, for a constant
//   addr         - address in memory
//   base, offset - address relative to a register, or to the stack frame if base is "frame"
//   reg, skip    - register, and how many bytes to skip in it
// If isValue is set, the address is the value itself, not a place in memory. casts: types to
// convert it to, a list of { bits, isSigned }
//
// A type is { kind, size }, size is in bytes. kind is one of these:
//   "signed", "unsigned", "float", "char"
//   "enum"     - and bool. names: { value: name }, isSigned
//   "pointer"  - pointsTo: type
//   "function" - only pointers point to it
//   "array"    - item: type, count
//   "struct"   - and union. members: a list of { name, type, offset, shift, bits }. The last two
//                are set for bit fields: position from the offset, and the size
// Types can refer to each other in a circle. "void" has no kind, its size is 0
export function parseDwarf(elf) {
  const sections = getSections(elf);
  const open = (name, pos) => makeReader(sections[name] ?? new Uint8Array(4), pos);
  const entries = new Map(); // Position in .debug_info -> entry

  const getAddr = (unit, i) => open(".debug_addr", unit[ADDR_BASE] + i * 4).u32();
  const getText = (unit, i) =>
    open(".debug_str", open(".debug_str_offsets", unit[STRINGS_BASE] + i * 4).u32()).text();

  // Read the value of an attribute
  function readValue(r, form, unit) {
    switch (form) {
      case 0x01: case 0x06: case 0x17: return r.u32();
      case 0x05: return r.u16();
      case 0x07: return r.bytes(8);
      case 0x08: return r.text();
      case 0x0a: return r.bytes(r.u8());
      case 0x0b: case 0x0c: return r.u8();
      case 0x0d: return r.leb(true);
      case 0x0e: return open(".debug_str", r.u32()).text();
      case 0x0f: case 0x22: case 0x23: return r.uleb();
      case 0x10: return r.u32();
      case 0x13: return unit.start + r.u32();
      case 0x18: return r.bytes(r.uleb());
      case 0x19: return 1;
      case 0x1a: return getText(unit, r.uleb());
      case 0x1b: return getAddr(unit, r.uleb());
      case 0x1e: return r.bytes(16);
      case 0x1f: return open(".debug_line_str", r.u32()).text();
      case 0x25: return getText(unit, r.u8());
      case 0x26: return getText(unit, r.u16());
      default: throw new Error(`unknown debug info, form ${form}`);
    }
  }

  // Return descriptions of entries: { code: { tag, hasChildren, attributes } }
  function readAbbreviations(pos) {
    const r = open(".debug_abbrev", pos);
    const result = {};
    for (let code; (code = r.uleb()); ) {
      const item = (result[code] = { tag: r.uleb(), hasChildren: r.u8(), attributes: [] });
      for (let name, form; (name = r.uleb()), (form = r.uleb()), name; ) {
        // Array of variable length refers to another variable, its size is not known
        if (name === COUNT && form === 0x13) name = -1;
        item.attributes.push([name, form, form === 0x21 ? Number(r.leb(true)) : null]);
      }
    }
    return result;
  }

  // Read an entry: { tag, children, attribute: value }. Return null at the end of a list
  function readEntry(r, unit, isAlone) {
    const pos = r.pos;
    const { tag, hasChildren, attributes } = unit.abbreviations[r.uleb()] ?? {};
    if (!tag) return null;
    const entry = { tag, children: [] };
    for (const [name, form, value] of attributes) entry[name] = value ?? readValue(r, form, unit);
    entries.set(pos, entry);
    for (let x; hasChildren && !isAlone && (x = readEntry(r, unit)); ) entry.children.push(x);
    return entry;
  }

  // Return names of the source files of a unit
  function readFiles(pos) {
    const r = open(".debug_line", pos + 17);
    r.bytes(r.u8() - 1); // Lengths of instructions
    const readList = () => {
      const format = Array.from({ length: r.u8() }, () => [r.uleb(), r.uleb()]);
      return Array.from({ length: r.uleb() }, () =>
        Object.fromEntries(format.map(([type, form]) => [type, readValue(r, form)])));
    };
    const dirs = readList(); // 1: name, 2: index of the directory
    return readList().map((x) => cleanPath(x[1][0] === "/" ? x[1] : `${dirs[x[2]][1]}/${x[1]}`));
  }

  // Read a list of address ranges: { start, end }, and an expression in a list of locations
  function readRanges(unit, index, hasExpression) {
    const section = hasExpression ? ".debug_loclists" : ".debug_rnglists";
    const table = unit[hasExpression ? LOCATIONS_BASE : RANGES_BASE];
    const r = open(section, table + open(section, table + index * 4).u32());
    const result = [];
    let base = unit[LOW_PC] ?? 0;
    for (let kind; (kind = r.u8()); ) {
      // Only locations have the kind 5, default location. It shifts the next ones
      if (kind >= 5 && !hasExpression) kind++;
      let range = null;
      if (kind === 1) base = getAddr(unit, r.uleb());
      else if (kind === 2) range = { start: getAddr(unit, r.uleb()), end: getAddr(unit, r.uleb()) };
      else if (kind === 3) range = addLength(getAddr(unit, r.uleb()), r.uleb());
      else if (kind === 4) range = { start: base + r.uleb(), end: base + r.uleb() };
      else if (kind === 5) range = ALWAYS;
      else if (kind === 6) base = r.u32();
      else if (kind === 7) range = { start: r.u32(), end: r.u32() };
      else range = addLength(r.u32(), r.uleb());
      if (range) result.push({ ...range, ...(hasExpression && { expression: r.bytes(r.uleb()) }) });
    }
    return result;
  }
  const addLength = (start, length) => ({ start, end: start + length });

  // Return address ranges of a function or a block, empty if the linker has dropped it
  function getScope(unit, x) {
    if (RANGES in x) return readRanges(unit, x[RANGES]);
    return x[LOW_PC] ? [addLength(x[LOW_PC], x[HIGH_PC])] : [];
  }

  // Inlined functions, and variables declared earlier, have a reference to the full entry
  const get = (x, name) => x && (x[name] ?? get(entries.get(x[ORIGIN] ?? x[SPECIFICATION]), name));

  const types = new Map(); // Position in .debug_info -> type
  const pointers = []; // [type, position of what it points to], to finish later

  function getType(pos) {
    if (!types.has(pos)) types.set(pos, makeType(entries.get(pos) ?? {}));
    return types.get(pos);
  }

  function makeType(x) {
    const size = x[BYTE_SIZE] ?? 0;
    if (x.tag === POINTER) {
      const type = { kind: "pointer", size: 4 };
      pointers.push([type, x[TYPE]]); // It can point to a type that is being made now
      return type;
    }
    if (x.tag === FUNCTION_TYPE) return { kind: "function", size: 0 };
    if (x.tag === ARRAY) {
      const counts = x.children.filter((y) => y.tag === SUBRANGE)
        .map((y) => (y[COUNT] ?? y[UPPER_BOUND] + 1) || 0); // 0: not known
      return counts.reduceRight(
        (item, count) => ({ kind: "array", size: item.size * count, item, count }), getType(x[TYPE]));
    }
    if (x.tag === STRUCT || x.tag === UNION) {
      const members = x.children.filter((y) => y.tag === MEMBER).flatMap(getMembers);
      return { kind: "struct", size, members };
    }
    if (x.tag === ENUM) {
      const values = x.children.filter((y) => y.tag === ENUM_VALUE);
      const names = Object.fromEntries(values.map((y) => [y[CONST_VALUE], y[NAME]]));
      return { kind: "enum", size, names, isSigned: getType(x[TYPE]).kind === "signed" };
    }
    if (x[ENCODING] === BOOL) return { kind: "enum", size, names: { 0: "false", 1: "true" } };
    if (x[ENCODING]) return { kind: x[NAME] === "char" ? "char" : KINDS[x[ENCODING]] ?? "unsigned", size };
    return x[TYPE] ? getType(x[TYPE]) : { size: 0 }; // Another name for a type, const or volatile
  }

  // Return a member of a struct as a list. If it is a struct without a name, return its members
  function getMembers(x) {
    const type = getType(x[TYPE]);
    const bit = x[BIT_OFFSET] ?? 0;
    const offset = x[MEMBER_OFFSET] ?? Math.floor(bit / 8);
    if (!x[NAME]) return (type.members ?? []).map((y) => ({ ...y, offset: y.offset + offset }));
    return [{ name: x[NAME], type, offset, ...(x[BIT_SIZE] && { shift: bit % 8, bits: x[BIT_SIZE] }) }];
  }

  // Only the name tells the exact size, for example "DW_ATE_unsigned_1" for bool
  const getCast = (pos) => {
    const [, sign, bits] = entries.get(pos)[NAME].match(/ATE_(unsigned|signed)\w*_(\d+)$/) ?? [];
    return sign && { bits: +bits, isSigned: sign === "signed" };
  };

  const toData = (value) => new Uint8Array(BigUint64Array.of(BigInt.asUintN(64, BigInt(value))).buffer);

  // Return parts of the value, see parseDwarf(), or null if the expression is not supported.
  // frameBase: register that holds the address of local variables
  function getParts(unit, expression, frameBase) {
    const r = makeReader(expression);
    const parts = [];
    let part = null;
    while (r.pos < expression.length) {
      const op = r.u8();
      // A static variable that can be only 0 or 1 takes one byte: the value is byte * 1 + 0
      const isFlag = op === 0x94 && expression.subarray(r.pos).join() === "1,49,30,48,34,159";
      if (isFlag && part?.addr) return [{ ...part, size: 1 }, { data: toData(0) }];
      if (op === 0x03) part = { addr: r.u32() };
      else if (op === 0xa1) part = { addr: getAddr(unit, r.uleb()) };
      else if (op === 0x91) part = { base: frameBase === SP ? "frame" : frameBase, offset: Number(r.leb(true)), casts: [] };
      else if (op >= 0x70 && op < 0x90) part = { base: op - 0x70, offset: Number(r.leb(true)), casts: [] };
      else if (op >= 0x50 && op < 0x70) part = { reg: op - 0x50 };
      else if (op === 0x90) part = { reg: r.uleb() };
      else if (op >= 0x30 && op < 0x50) part = { data: toData(op - 0x30) };
      else if (op === 0x10 || op === 0x11) part = { data: toData(r.leb(op === 0x11)) };
      else if (op === 0x9e) part = { data: r.bytes(r.uleb()) };
      else if (op === 0x23 && part?.addr) part.addr += r.uleb();
      else if (op === 0xa8 && part?.casts) part.casts.push(getCast(unit.start + r.uleb()));
      else if (op === 0x9f && part) part.isValue = true;
      else if (op === 0x93 && part) parts.push({ ...part, size: r.uleb() }), (part = null);
      else if (op === 0x9d && part) parts.push({ ...part, size: r.uleb() / 8, skip: r.uleb() / 8 }), (part = null);
      else return null;
    }
    if (part?.casts?.includes(undefined)) return null; // To a floating point number
    return part ? [part] : parts;
  }

  function getPlaces(unit, x, frameBase) {
    const place = x[LOCATION], value = get(x, CONST_VALUE);
    if (value !== undefined) return [{ ...ALWAYS, parts: [{ data: value.length ? value : toData(value) }] }];
    if (place === undefined) return [];
    const list = place instanceof Uint8Array ? [{ ...ALWAYS, expression: place }] : readRanges(unit, place, true);
    return list.map(({ start, end, expression }) => ({ start, end, parts: getParts(unit, expression, frameBase) }));
  }

  // Return variables in the given entry and in its blocks. scope: address ranges of the entry
  function getVariables(unit, parent, scope, frameBase) {
    return parent.children.flatMap((x) => {
      if (x.tag === BLOCK || x.tag === INLINED) {
        return getVariables(unit, x, getScope(unit, x), frameBase);
      }
      if ((x.tag !== VARIABLE && x.tag !== PARAMETER) || !get(x, NAME)) return [];
      if (!get(x, DECL_LINE)) return []; // Made by the compiler
      return {
        name: get(x, NAME), type: getType(get(x, TYPE)), path: unit.files[get(x, DECL_FILE)],
        line: get(x, DECL_LINE), scope, places: getPlaces(unit, x, frameBase),
      };
    });
  }

  const units = [];
  const info = open(".debug_info");
  while (info.pos + 12 < (sections[".debug_info"]?.length ?? 0)) {
    const start = info.pos;
    const end = start + 4 + info.u32();
    if (info.u16() === 5) {
      info.bytes(2); // Type of the unit, size of an address
      const unit = { start, abbreviations: readAbbreviations(info.u32()) };
      // The first entry tells where strings and addresses are. It uses them itself
      const pos = info.pos;
      Object.assign(unit, readEntry(info, unit, true));
      info.pos = pos;
      units.push({ ...unit, ...readEntry(info, unit), files: readFiles(unit[LINE_TABLE]) });
    }
    info.pos = end;
  }

  const functions = [], variables = [];
  for (const unit of units) {
    variables.push(...getVariables(unit, unit, [ALWAYS]));
    for (const x of unit.children) {
      const [range] = x.tag === FUNCTION ? getScope(unit, x) : [];
      if (!range) continue;
      const base = x[FRAME_BASE]?.[0] - 0x50; // The expression is a register
      functions.push({ ...range, variables: getVariables(unit, x, [range], base) });
    }
  }
  for (const [type, pos] of pointers) type.pointsTo = getType(pos); // The list can grow meanwhile

  // Static variables of functions are listed, too. Dropped ones have zero address
  const isStatic = (part) => part?.addr && !part.isValue;
  const all = [...variables, ...functions.flatMap((x) => x.variables)];
  return { functions, variables: all.filter((x) => isStatic(x.places[0]?.parts?.[0])) };
}
