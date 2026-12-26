// Writes firmware to the STM32 flash memory via a USB debug probe

import { signal } from "./bundle.js";
import { AIRCR, CPUID, DEMCR, DHCSR, FP_CTRL } from "./cpu.js";
import { openJlink } from "./jlink.js";
import { getMicro } from "./micro.js";
import * as n6 from "./n6.js";
import { openStlink } from "./stlink.js";
import { hex, sleep } from "./util.js";

const bit = (n) => 2 ** n;

// Supported debug probes. ST uses its USB vendor ID for other devices too,
// that is why ST-LINK is recognised by its product IDs
const STLINK_IDS = [
  0x3748, 0x374b, 0x3752, 0x374d, 0x374e, 0x374f, 0x3753, 0x3754, 0x3755, 0x3757,
];
const PROBES = [
  {
    name: "ST-LINK",
    filters: STLINK_IDS.map((productId) => ({ vendorId: 0x0483, productId })),
    open: openStlink,
  },
  { name: "J-Link", filters: [{ vendorId: 0x1366 }], open: openJlink },
];

// MCU names by the device ID, to refuse flashing a wrong chip
const DEVICES = {
  0x413: { name: "STM32F40x/F41x", match: /^f4(05|07|15|17)$/ },
  0x419: { name: "STM32F42x/F43x", match: /^f4(27|29|37|39)$/ },
  0x421: { name: "STM32F446", match: /^f446$/ },
  0x423: { name: "STM32F401xB/C", match: /^f401$/ },
  0x431: { name: "STM32F411", match: /^f411$/ },
  0x433: { name: "STM32F401xD/E", match: /^f401$/ },
  0x434: { name: "STM32F469/F479", match: /^f4[67]9$/ },
  0x441: { name: "STM32F412", match: /^f412$/ },
  0x458: { name: "STM32F410", match: /^f410$/ },
  0x463: { name: "STM32F413/F423", match: /^f4[12]3$/ },
  0x44e: { name: "STM32C55x/C562", match: /^c5(51|52|62)$/ },
  0x44f: { name: "STM32C53x/C542", match: /^c5(31|32|42)$/ },
  0x45a: { name: "STM32C59x/C5A3", match: /^c5(91|93|a3)$/ },
  0x45c: { name: "STM32C5J1/C5K1", match: /^c5[jk]/ },
  0x45e: { name: "STM32C5P1/C5Q1", match: /^c5[pq]/ },
  0x449: { name: "STM32F74x/F75x", match: /^f7(45|46|50|56)$/ },
  0x450: { name: "STM32H74x/H75x", match: /^h7(42|43|45|47|50|53|55|57)$/ },
  0x451: { name: "STM32F76x/F77x", match: /^f7(65|67|68|69|77|78|79)$/ },
  0x452: { name: "STM32F72x/F73x", match: /^f7(22|23|30|32|33)$/ },
  0x415: { name: "STM32L47x/L48x", match: /^l4(71|75|76|85|86)$/ },
  0x435: { name: "STM32L43x/L44x", match: /^l4(31|32|33|42|43)$/ },
  0x461: { name: "STM32L49x/L4Ax", match: /^l4(96|a6)$/ },
  0x462: { name: "STM32L45x/L46x", match: /^l4(51|52|62)$/ },
  0x464: { name: "STM32L41x/L42x", match: /^l4(12|22)$/ },
  0x468: { name: "STM32G43x/G44x", match: /^g4(31|41)$/ },
  0x479: { name: "STM32G49x/G4Ax", match: /^g4(91|a1)$/ },
  0x47a: { name: "STM32H5Ex/H5Fx", match: /^h5[ef]/ },
  0x480: { name: "STM32H7A3/B0/B3", match: /^h7(a3|b0|b3)$/ },
  0x483: { name: "STM32H72x/H73x", match: /^h7(23|25|30|33|35)$/ },
  0x484: { name: "STM32H56x/H57x", match: /^h563$/ },
  0x486: { name: "STM32N6", match: /^n6/ },
};

// Split flash into sectors of the same length. getSelect(i): the value for sector i
const makeSectors = (size, length, getSelect) =>
  Array.from({ length: size / length }, (_, i) => ({ offset: i * length, select: getSelect(i) }));

// Split flash of a given size into 4 x unit, 1 x 4 units, the rest is 8 units.
// first: number of the first sector
function f7Bank(offset, size, unit, first) {
  const sectors = [];
  for (let pos = 0, n = 0; pos < size; n++) {
    const length = (n < 4 ? 1 : n === 4 ? 4 : 8) * unit;
    sectors.push({ offset: offset + pos, select: (first + n) * bit(3) });
    pos += length;
  }
  return sectors;
}

// Like f7Bank(), but the flash consists of two banks. Sectors of the second one are
// numbered from 16
const f7TwoBanks = (size, unit) =>
  [...f7Bank(0, size / 2, unit, 0), ...f7Bank(size / 2, size / 2, unit, 16)];

// Flash controllers, by the MCU series:
//   ap: access port number of the CPU core
//   id: address of the device ID register, or readId: function that returns it
//   key, status, control, clear: addresses of the flash registers
//   busy, errors: masks for the status register
//   clearEmpty: optional function. If flash was empty at power on, the MCU starts its
//     bootloader after every reset, not the firmware. It clears the flag for that
//   clearErrors: value for the clear register
//   lock, program, erase, start: values for the control register
//   block: how many bytes to program at once
//   bank: optional, flash bank size. Registers of the second bank are 0x100 bytes further
//   sectors: function, can be async, returns a list of { offset, select }. select is
//     a control register value that selects the sector
const CONTROLLERS = {
  f7: {  // RM0385, 3.7
    ap: 0,
    id: 0xe0042000,
    key: 0x40023c04, status: 0x40023c0c, control: 0x40023c10, clear: 0x40023c0c,
    busy: bit(16), errors: 0xf2, clearErrors: 0xf3,
    lock: bit(31), program: bit(9) + bit(0), erase: bit(9) + bit(1), start: bit(16),
    block: 4,
    sectors: async (mcu, m, size) => {
      if (/^[23]/.test(m.family)) return f7Bank(0, size, 16 * 1024, 0);
      const hasTwoBanks = /^[67]/.test(m.family) && !((await mcu.read32(0x40023c14)) & bit(29));
      return hasTwoBanks ? f7TwoBanks(size, 16 * 1024) : f7Bank(0, size, 32 * 1024, 0);
    },
  },
  h7: {  // RM0468, 4.9
    ap: 0,
    id: 0x5c001000,
    key: 0x52002004, status: 0x52002010, control: 0x5200200c, clear: 0x52002014,
    busy: bit(2) + bit(0), errors: 0x3ff * bit(17), clearErrors: 0x7ff * bit(16),
    lock: bit(0), program: bit(5) + bit(1), erase: bit(5) + bit(2), start: bit(7),
    block: 32, bank: 0x100000,
    sectors: (mcu, m, size) => makeSectors(size, 0x20000, (i) => (i % 8) * bit(8)),
  },
  h5: {  // RM0481, 7.11
    ap: 1,
    id: 0x44024000,
    key: 0x40022004, status: 0x40022020, control: 0x40022028, clear: 0x40022030,
    busy: bit(3) + bit(1) + bit(0), errors: 0x7f * bit(17), clearErrors: 0xff * bit(16),
    lock: bit(0), program: bit(1), erase: bit(2), start: bit(5),
    block: 16,
    sectors: async (mcu, m, size) => {
      const half = size / 0x2000 / 2;
      const isSwapped = (await mcu.read32(0x4002201c)) >= bit(31);
      return makeSectors(size, 0x2000, (i) =>
        (i % half) * bit(6) + ((i >= half) !== isSwapped ? bit(31) : 0));
    },
  },
  l4: {  // RM0394, 3.7
    ap: 0,
    id: 0xe0042000,
    key: 0x40022008, status: 0x40022010, control: 0x40022014, clear: 0x40022010,
    busy: bit(16), errors: 0xfa, clearErrors: 0xc3fb,
    lock: bit(31), program: bit(0), erase: bit(1), start: bit(16),
    block: 8,
    clearEmpty: async (mcu) => {  // Writing 1 toggles it
      if ((await mcu.read32(0x40022010)) & bit(17)) await mcu.write32(0x40022010, bit(17));
    },
    sectors: async (mcu, m, size) => {
      const count = size / 0x800;
      // Chips with 1 MB always have two banks. Smaller ones have an option bit for that
      const hasTwoBanks = /^[789a]/.test(m.family) &&
        (size === 0x100000 || !!((await mcu.read32(0x40022020)) & bit(21)));
      const half = hasTwoBanks ? count / 2 : count;
      return makeSectors(size, 0x800, (i) => (i % half) * bit(3) + (i >= half ? bit(11) : 0));
    },
  },
};

// No internal flash, see n6.js
CONTROLLERS.n6 = { ap: 1, readId: n6.readId };

// F4: like F7, but has other sectors
CONTROLLERS.f4 = {  // RM0090
  ...CONTROLLERS.f7,
  sectors: async (mcu, m, size) => {
    // Chips with 2 MB always have two banks. Some with 1 MB have an option bit for that
    const hasTwoBanks = size === 0x200000 || (size === 0x100000 && /^(2[79]|3|69|79)/.test(m.family) &&
      !!((await mcu.read32(0x40023c14)) & bit(30)));
    return hasTwoBanks ? f7TwoBanks(size, 16 * 1024) : f7Bank(0, size, 16 * 1024, 0);
  },
};

// G4: like L4, but has no "empty" flag, and one bank. G47x and G48x have two banks, and are
// not supported
CONTROLLERS.g4 = {  // RM0440
  ...CONTROLLERS.l4,
  clearEmpty: null,
  sectors: (mcu, m, size) => makeSectors(size, 0x800, (i) => i * bit(3)),
};

// C5: like H5
CONTROLLERS.c5 = {  // RM0522
  ...CONTROLLERS.h5,
  clearEmpty: async (mcu) => {
    const acr = await mcu.read32(0x40022000);
    if (acr & bit(16)) await mcu.write32(0x40022000, acr - bit(16));
  },
};

// H7A3, H7B0, H7B3: other bits in the control register, smaller sectors and blocks
CONTROLLERS.h7ab = {  // RM0455
  ...CONTROLLERS.h7,
  program: bit(1), erase: bit(2), start: bit(5),
  block: 16,
  sectors: (mcu, m, size) => makeSectors(size, 0x2000, (i) => (i % 128) * bit(6)),
};

// Return the flash controller, or undefined if it is not supported. m: see getMicro()
function getController(m) {
  const name = `${m?.series}${m?.family}`;
  if (/^g4[78]/.test(name)) return undefined;
  return CONTROLLERS[/^h7[ab]/.test(name) ? "h7ab" : m?.series];
}

const isMatching = (dev) => (filter) =>
  dev.vendorId === filter.vendorId && dev.productId === (filter.productId ?? dev.productId);

// Return a debug probe for the given USB IDs { vendorId, productId }, if it is known
export const findProbe = (dev) => PROBES.find((probe) => probe.filters.some(isMatching(dev)));

// Return a connected USB probe. If the user has already allowed exactly one,
// take it. Otherwise, let the user choose. Browsers allow to ask only shortly after a click,
// that's why it fails when an AI agent starts flashing with a new probe
async function selectDevice() {
  if (!navigator.usb) throw new Error("this browser has no WebUSB support, use Chrome or Edge");
  const devices = (await navigator.usb.getDevices()).filter(findProbe);
  if (devices.length === 1) return devices[0];
  const filters = PROBES.flatMap((probe) => probe.filters);
  return navigator.usb.requestDevice({ filters }).catch((err) => {
    if (err.name === "NotFoundError") throw new Error("no debug probe selected");
    if (err.name !== "SecurityError") throw err;
    throw new Error("the browser needs the user to press the flash button once, and choose the probe");
  });
}

// Reset the MCU and stop it before it runs the first instruction. This way,
// the old firmware does not interfere
async function resetAndHalt(mcu) {
  await mcu.write32(DHCSR, 0xa05f0003);  // Enable debug, halt
  await mcu.write32(DEMCR, 1);           // Halt after reset
  await mcu.write32(AIRCR, 0x5fa0004).catch(() => {});  // Can fail due to reset
  for (let i = 0; i < 50; i++) {
    await sleep(20);
    const status = await mcu.read32(DHCSR).catch(() => 0);
    if (status & bit(17)) return;
  }
  throw new Error("cannot halt the MCU");
}

// Reset the MCU and let it run
async function resetAndRun(mcu) {
  await mcu.write32(DEMCR, 0);
  // Turn off breakpoints: they stay on if the page was closed while debugging
  await mcu.write32(FP_CTRL, 2).catch(() => {});
  await mcu.write32(AIRCR, 0x5fa0004).catch(() => {});
  await sleep(50);
  await mcu.write32(DHCSR, 0xa05f0000).catch(() => {});  // Disable debug
}

// Wait until the flash controller is ready, throw on error
async function waitReady(mcu, c) {
  const deadline = Date.now() + 10000;
  for (;;) {
    const status = await mcu.read32(c.status);
    if ((status & c.busy) === 0) {
      if (status & c.errors) throw new Error(`flash error, status ${hex(status)}`);
      return;
    }
    if (Date.now() > deadline) throw new Error(`flash is busy, status ${hex(status)}`);
  }
}

// Throw if memory at the given address does not contain the firmware
async function verify(mcu, addr, bin) {
  for (let i = 0; i < bin.length; i += 1024) {
    const expected = bin.subarray(i, i + 1024);
    const data = await mcu.read(addr + i, Math.ceil(expected.length / 4) * 4);
    const bad = expected.findIndex((byte, j) => byte !== data[j]);
    if (bad >= 0) throw new Error(`verification failed @${hex(addr + i + bad)}`);
  }
}

// Erase given sectors and write bytes [start, end) of the firmware
async function programBank(mcu, c, addr, sectors, bin, start, end, log) {
  if ((await mcu.read32(c.control)) & c.lock) {
    await mcu.write32(c.key, 0x45670123);
    await mcu.write32(c.key, 0xcdef89ab);
    if ((await mcu.read32(c.control)) & c.lock) throw new Error("cannot unlock flash");
  }
  await mcu.write32(c.clear, c.clearErrors);
  await waitReady(mcu, c);

  log(`Erasing ${sectors.length} sector(s)`);
  for (const { select } of sectors) {
    await mcu.write32(c.control, c.erase + select);
    await mcu.write32(c.control, c.erase + select + c.start);
    await waitReady(mcu, c);
  }

  await mcu.write32(c.control, c.program);
  for (let i = start; i < end; i += c.block) {
    if (i > 0 && i % 16384 === 0) log(`Written ${i / 1024} of ${Math.ceil(bin.length / 1024)} KB`);
    const block = new Uint8Array(c.block).fill(0xff);
    block.set(bin.subarray(i, i + c.block));
    await mcu.write(addr + i, block);
    // A single word gets written faster than we send the next one
    if (c.block > 4 || i % 4096 === 0) await waitReady(mcu, c);
  }
  await waitReady(mcu, c);
  await c.clearEmpty?.(mcu);
  await mcu.write32(c.control, c.lock);
}

// Erase required sectors, write the firmware, read it back and compare
async function program(mcu, c, m, bin, log) {
  const addr = m.flash[0].origin;
  const size = m.flash[0].length * 1024, bank = c.bank ?? size;
  const sectors = await c.sectors(mcu, m, size);
  for (let start = 0, shift = 0; start < bin.length; start += bank, shift += 0x100) {
    const end = Math.min(start + bank, bin.length);
    const used = sectors.filter(({ offset }) => offset >= start && offset < end);
    const regs = Object.fromEntries(
      ["key", "status", "control", "clear"].map((name) => [name, c[name] + shift]),
    );
    await programBank(mcu, { ...c, ...regs }, addr, used, bin, start, end, log);
  }

  log("Verifying");
  await verify(mcu, addr, bin);
}

// N6: write the firmware to the external flash, and load it to RAM
async function programN6(mcu, m, bin, log) {
  await n6.writeFlash(mcu, bin, verify, log);
  const addr = m.flash[0].origin;
  for (let i = 0; i < bin.length; i += 1024) {
    const block = new Uint8Array(Math.ceil(Math.min(1024, bin.length - i) / 4) * 4);
    block.set(bin.subarray(i, i + 1024));
    await mcu.write(addr + i, block);
  }
  await verify(mcu, addr, bin);
}

// Open the probe. Return access to the memory of the MCU. isAttach: do not reset the MCU
async function openMcu(dev, ap, isAttach) {
  const mcu = await findProbe(dev).open(dev, ap, isAttach);
  mcu.read32 = async (addr) => {
    const { buffer, byteOffset } = await mcu.read(addr, 4);
    return new DataView(buffer, byteOffset).getUint32(0, true);
  };
  mcu.write32 = (addr, value) =>
    mcu.write(addr, new Uint8Array([value, value >>> 8, value >>> 16, value >>> 24]));
  return mcu;
}

// Throw if the connected MCU is not the selected one, m: see getMicro()
async function checkDevice(mcu, c, m, log) {
  const cpuid = await mcu.read32(CPUID);
  const id = (await (c.readId?.(mcu) ?? mcu.read32(c.id))) & 0xfff;
  const device = DEVICES[id];
  log(`CPU ID ${hex(cpuid)}, device ID ${hex(id)} ${device?.name ?? ""}`.trimEnd());
  if (!device?.match.test(m.series + m.family)) {
    throw new Error(`the connected MCU is not ${m.name}`);
  }
}

export const sigIsFlashing = signal(false);
let isBusy = false; // The probe is in use: flashing, or debugging

// Disconnect the probe
const closeProbe = (dev) => dev.close().catch(() => {}).finally(() => (isBusy = false));

// Connect to the MCU which is being debugged, without a reset. Its flash memory must
// contain the firmware. Return { mcu, close } like flashFirmware() does, or null if
// getFirmware() returns null. Does not need a click: the user has already chosen the probe
export async function attachFirmware(getFirmware, micro, log) {
  const m = getMicro(micro);
  const c = getController(m);
  const devices = ((await navigator.usb?.getDevices()) ?? []).filter(findProbe);
  if (!c || devices.length !== 1) throw new Error("the debug probe is not connected");
  if (isBusy) throw new Error("the debug probe is busy");
  isBusy = true;
  const [dev] = devices;
  let mcu = null;
  let isKept = false; // The probe stays connected
  try {
    for (let i = 0; !mcu; i++) {
      try {
        const opened = await openMcu(dev, c.ap, true);
        await opened.read32(CPUID);
        mcu = opened;
      } catch (err) {
        if (i === 4) throw err;
        // The probe can hold an answer which the old page did not read
        const isClaimed = dev.configuration?.interfaces.some((x) => x.claimed);
        if (isClaimed) await dev.reset().catch(() => {});
        await dev.close().catch(() => {});
        await sleep(200); // The old page can still hold the probe
      }
    }
    await checkDevice(mcu, c, m, log);
    if (!((await mcu.read32(DHCSR)) & 1)) throw new Error("the MCU is not in the debug mode");
    const bin = await getFirmware();
    if (!bin) return null;
    await verify(mcu, m.flash[0].origin, bin);
    isKept = true;
    return { mcu, close: () => closeProbe(dev) };
  } finally {
    if (!isKept) await closeProbe(dev);
  }
}

// Detect the connected debug probe and flash the firmware through it.
// Must be called from a click handler, as the browser may ask to choose a device.
// getFirmware() returns a promise of the firmware, null means do not flash. It is
// called after the device is chosen, because browsers do not ask long after a click.
// onselect(dev) is called when the probe is known. onopen(dev) is called just
// before using it. onstart(dev) is called when the firmware is written, just
// before it starts. If flashing has failed, it is called too.
// isDebug: do not start the firmware, leave the MCU halted at reset, and return
// { mcu, close }: access to its memory, and a function that disconnects the probe
export async function flashFirmware(
  getFirmware, micro, log, { onselect, onopen, onstart, isDebug = false } = {},
) {
  const m = getMicro(micro);
  const c = getController(m);
  if (!c) throw new Error(`flashing ${micro} is not supported`);
  if (isBusy) throw new Error("the debug probe is busy");

  const dev = await selectDevice();
  const probe = findProbe(dev);
  log(`Using ${probe.name}: ${dev.productName}`);
  await onselect?.(dev);

  const bin = await getFirmware();
  if (bin === null) return;
  if (!bin) throw new Error("no firmware.bin");
  const size = m.flash[0].length;
  if (bin.length > size * 1024) throw new Error(`firmware does not fit in ${size} KB`);
  if (isBusy) throw new Error("the debug probe is busy");
  isBusy = true;
  sigIsFlashing.value = true;
  const close = () => closeProbe(dev);
  let isStarted = false; // onstart() is called
  let isKept = false; // The probe stays connected
  try {
    await onopen?.(dev);
    const isN6 = m.series === "n6";
    const mcu = await openMcu(dev, c.ap, isN6); // N6 closes the debug port on reset
    await (isN6 ? n6.resetAndHalt : resetAndHalt)(mcu).catch((err) => {
      throw new Error(`cannot access ${micro}. Is the right board selected? (${err.message})`);
    });
    await checkDevice(mcu, c, m, log);
    await (isN6 ? programN6(mcu, m, bin, log) : program(mcu, c, m, bin, log));
    isStarted = true;
    await onstart?.(dev);
    if (isN6) await n6.start(mcu, m.flash[0].origin, isDebug);
    else await (isDebug ? resetAndHalt(mcu) : resetAndRun(mcu));
    log(`Flashed ${bin.length} bytes`);
    isKept = isDebug;
    return isDebug ? { mcu, close } : undefined;
  } finally {
    sigIsFlashing.value = false;
    if (!isKept) await close();
    if (!isStarted) await onstart?.(dev);
  }
}
