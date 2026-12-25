// Peripheral registers. Names and addresses come from the CMSIS header of the chip

import { getMicro } from "./micro.js";
import { hex } from "./util.js";

const SIZES = { uint8_t: 1, uint16_t: 2, uint32_t: 4 };
const MAX_ITEMS = 64; // Longer arrays are memory, not registers

const STRUCT = /typedef struct\s*\{([^{}]*)\}\s*(\w+)\s*;/g;
const NESTED = /^\s*struct\s*\{([^{}]*)\}\s*(\w+)/gm; // A struct inside of a struct
const FIELD = /^\s*(?:(?:__\w+|const|volatile)\s+)*(\w+)\s+(\w+)\s*(?:\[\s*(\w+)\s*\])?\s*;(.*)$/gm;
const DEFINE = /^#define[ \t]+(\w+)[ \t]+(.+)$/gm;
const POINTER = /^\(\((\w+)\s*\*\)\s*(.+)\)$/; // ((GPIO_TypeDef *) GPIOA_BASE)

// Reading these registers changes them or the peripheral, e.g. takes a received byte
const UNSAFE = new RegExp(
  "^(?!RTC_|CRC_|IWDG_).*\\.(C?DR|JDR\\d|RDR|RXDR|RDWR|DOUTR?|FIFO|GRXSTSP|RLR|FLT[JR]DATAR)$|^FDCAN.*\\.(ECR|PSR)$",
);

// Return bit fields by register: { USART_CR1: [{ name, mask, text }] }. They are defined as
//   #define USART_CR1_UE_Pos (0U)
//   #define USART_CR1_UE_Msk (0x1UL << USART_CR1_UE_Pos)
//   #define USART_CR1_UE     USART_CR1_UE_Msk     (and a description in a comment)
// It is not known where the register name ends, thus USART: [{ name: "CR1_UE" }] is there, too
function parseFields(defines, comments) {
  const getMask = (name) => {
    const text = defines.get(name) ?? "";
    const [, value, pos] = text.match(/^\((\w+?)U?L?\s*<<\s*(\w+)\)$/) ?? [];
    if (value) return (Number(value) << parseInt(defines.get(pos)?.slice(1))) >>> 0;
    return /_Msk$/.test(text) && text !== name ? getMask(text) : 0; // Another name of a field
  };
  const fields = new Map();
  for (const name of defines.keys()) {
    const mask = name.endsWith("_Msk") && getMask(name);
    if (!mask) continue;
    const parts = name.split("_").slice(0, -1);
    const text = comments.get(parts.join("_")) ?? "";
    for (let i = 1; i < parts.length; i++) {
      const key = parts.slice(0, i).join("_");
      if (!fields.has(key)) fields.set(key, []);
      fields.get(key).push({ name: parts.slice(i).join("_"), mask, text });
    }
  }
  return fields;
}

// Return bit fields of a register, lowest bits first. peripheral: its name, e.g. TIM1.
// index: number of the register in the array, or null
function findFields(fields, peripheral, type, register, index) {
  const names = [register];
  if (index !== null) names.push(`${register}${index + 1}`); // EXTICR[0] is EXTICR1
  if (register === "AFR") names.push(index ? "AFRH" : "AFRL");
  // H5: NSCR and SECCR, both are CR. OPTSR_CUR and OPTSR_PRG. H7: CR1 is CR
  const base = register.replace(/^(NS|SEC)(?=[A-Z]*R)|_(CUR|PRG)\d?$/g, "");
  names.push(base, base.replace(/\d$/, ""));

  // DMA_Stream_TypeDef: DMA_Stream, DMA
  const prefixes = [type.replace(/_?(Global)?TypeDef$/, "")];
  while (prefixes.at(-1).includes("_")) prefixes.push(prefixes.at(-1).replace(/_[^_]*$/, ""));
  // Registers of DMA streams, LCD layers and SAI blocks: DMA_SxCR, LTDC_LxCR, SAI_xCR1
  const keys = names.flatMap((x) => prefixes.flatMap((y) => ["", "Sx", "Lx", "x"].map((z) => `${y}_${z}${x}`)));

  const own = fields.get(`${peripheral}_${register}`) ?? []; // TIM1_AF1
  const common = fields.get(keys.find((x) => fields.has(x))) ?? [];
  const result = [...own, ...common.filter((x) => !own.some((y) => x.mask & y.mask))];
  const isFirst = (x, i) => result.findIndex((y) => y.mask === x.mask) === i; // Skip other names
  const lowest = (x) => (x.mask & -x.mask) >>> 0;
  return result.filter(isFirst).sort((a, b) => lowest(a) - lowest(b));
}

// Return positions of bits, e.g. "5", "11:10" or "16,2:0"
export function formatBits(mask) {
  const bits = mask.toString(2).padStart(32, "0");
  return [...bits.matchAll(/1+/g)]
    .map(({ index, 0: run }) => (run.length > 1 ? `${31 - index}:${32 - index - run.length}` : 31 - index))
    .join(",");
}

// Return the value of a bit field as text. value: value of the register
export function formatField(value, mask) {
  const bits = [...mask.toString(2).padStart(32, "0")];
  const own = [...value.toString(2).padStart(32, "0")].filter((_, i) => bits[i] === "1");
  const result = parseInt(own.join(""), 2);
  return own.length > 1 ? hex(result) : `${result}`;
}

const alignUp = (value, size) => Math.ceil(value / size) * size;

// Return registers of a struct: { size, align, registers: [{ name, offset, size, text,
// isUnsafe, fields }] }. text: description. structs: { type: body }. getFields: function,
// see findFields()
function getLayout(structs, type, getFields) {
  const registers = [];
  let offset = 0, align = 1;
  for (const [, fieldType, name, count = "1", comment] of structs.get(type).matchAll(FIELD)) {
    const text = comment.replace(/\/\*!?<?|\*\//g, "").replace(/,?\s*Address offset.*/i, "").trim();
    const isUnsafe = UNSAFE.test(`${type}.${name}`);
    const size = SIZES[fieldType];
    const item = size
      ? { size, align: size, registers: [{ name: "", offset: 0, size, text, isUnsafe }] }
      : getLayout(structs, fieldType, getFields);
    offset = alignUp(offset, item.align);
    align = Math.max(align, item.align);
    const isShown = !/reserved/i.test(name) && Number(count) <= MAX_ITEMS;
    for (let i = 0; isShown && i < Number(count); i++) {
      const prefix = Number(count) > 1 ? `${name}[${i}]` : name;
      for (const x of item.registers) {
        const fullName = x.name ? `${prefix}.${x.name}` : prefix;
        const fields = x.fields ?? getFields(type, name, Number(count) > 1 ? i : null);
        registers.push({ ...x, name: fullName, offset: offset + i * item.size + x.offset, fields });
      }
    }
    offset += Number(count) * item.size;
  }
  return { size: alignUp(offset, align), align, registers };
}

// Return peripherals sorted by name: [{ name, addr, getRegisters }]. Chips with TrustZone
// have two addresses for each, isSecure selects the one for secure firmware
function parseHeader(header, isSecure) {
  const nested = [...header.matchAll(NESTED)];
  const structs = new Map(
    [...nested, ...header.replace(NESTED, "\n$2 $2").matchAll(STRUCT)].map(([, body, type]) => [type, body]),
  );
  const defines = new Map(), comments = new Map();
  for (const [, name, text] of header.matchAll(DEFINE)) {
    const [value, comment = ""] = text.split("/*");
    defines.set(name, value.trim());
    comments.set(name, comment.replace(/^!?<?|\*\/.*/g, "").trim());
  }
  const fields = parseFields(defines, comments);
  // Calculate an address like (AHB1PERIPH_BASE + 0x0400UL). NaN if it is something else
  const evaluate = (text = "") =>
    text.replace(/[()\s]/g, "").split("+").reduce((sum, x) => {
      if (/^0x[\da-f]+U?L?$/i.test(x)) return sum + parseInt(x, 16);
      return sum + (/^[a-z]\w*$/i.test(x) ? evaluate(defines.get(x)) : NaN);
    }, 0);

  const result = [];
  for (const [fullName, text] of defines) {
    const [, type, base] = text.match(POINTER) ?? [];
    if (!structs.has(type) || fullName.endsWith(isSecure ? "_NS" : "_S")) continue;
    const addr = evaluate(base);
    if (!(addr >= 0x40000000)) continue; // Not a peripheral, e.g. functions in ROM
    const name = fullName.replace(/_N?S$/, "");
    const getFields = (...args) => findFields(fields, name, ...args);
    let registers = null;
    const getRegisters = () =>
      (registers ??= getLayout(structs, type, getFields).registers.map((x) => ({ ...x, addr: addr + x.offset })));
    result.push({ name, addr, getRegisters });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

let last = {}; // The last parsed header, and its peripherals

// Return peripherals of the selected MCU, see parseHeader(). Empty until CMSIS is loaded
export function getPeripherals({ files, micro }) {
  const m = getMicro(micro ?? "");
  const path = `cmsis_stm32/Include/${m?.device}.h`;
  if (!files[path]) return [];
  if (last.header !== files[path]) last = { header: files[path], list: parseHeader(files[path], m.series === "n6") };
  return last.list;
}

// Read registers of the open peripherals. Return their values as text: { address: value }
export async function readRegisters(mcu, state) {
  const values = {};
  for (const { name, getRegisters } of getPeripherals(state)) {
    if (!state.openPeripherals?.[name]) continue;
    for (const { addr, size, isUnsafe } of getRegisters()) {
      if (isUnsafe) continue;
      const skip = addr % 4; // Read whole words
      const data = await mcu.read(addr - skip, 4).catch(() => null);
      const bytes = data && [...data.subarray(skip, skip + size)].reverse();
      const text = bytes?.map((x) => x.toString(16).padStart(2, "0")).join("");
      values[addr] = text ? `0x${text}` : "unreadable";
    }
  }
  return values;
}
