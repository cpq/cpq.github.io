// Starts firmware on STM32N6, and writes it to the external flash. The chip has no internal
// flash. At power on, its boot ROM copies the firmware from the external flash to RAM.
// We do that, too: then the firmware starts regardless of the boot mode jumpers

const CPUID = 0xe000ed00, AIRCR = 0xe000ed0c;
const DHCSR = 0xe000edf0, DCRSR = 0xe000edf4, DCRDR = 0xe000edf8, DEMCR = 0xe000edfc;
const FP_CTRL = 0xe0002000; // Hardware breakpoints
const SYSTICK = 0xe000e010, ICER = 0xe000e180, ICPR = 0xe000e280; // Interrupts
const RCC = 0x56028000, PWR = 0x56024800, SYSCFG = 0x56008000, GPION = 0x56023400;
const XSPIM = 0x5802b400, XSPI = 0x5802a000; // Flash interface, XSPI2

// Registers of the flash interface
const CR = XSPI, DCR1 = XSPI + 0x8, DCR2 = XSPI + 0xc, SR = XSPI + 0x20, FCR = XSPI + 0x24;
const DLR = XSPI + 0x40, AR = XSPI + 0x48, DR = XSPI + 0x50;
const CCR = XSPI + 0x100, TCR = XSPI + 0x108, IR = XSPI + 0x110;

const FLASH_START = 0x70000000;
const HEADER_SIZE = 0x400, SECTOR_SIZE = 0x1000, PAGE_SIZE = 256;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Reset the MCU and stop it. Only the boot ROM, or the firmware, opens the debug port, see
// hal_debug_init(). So let it start, and halt it then
export async function resetAndHalt(mcu) {
  const isOpen = async () => (((await mcu.read32(CPUID)) >>> 4) & 0xfff) === 0xd22; // Cortex-M55
  const hint = "no access. Set the BOOT1 jumper to position 1, press the reset button, try again";
  if (await isOpen().catch(() => false)) {
    await mcu.write32(DEMCR, 0);
    await mcu.write32(FP_CTRL, 2);  // Turn off breakpoints
    await mcu.write32(DHCSR, 0xa05f0000);
    await mcu.write32(AIRCR, 0x5fa0004).catch(() => {});  // Can fail due to reset
  } else {
    await mcu.pressReset?.();  // The debug port can be stuck in a memory access
  }
  for (let i = 0; i < 30; i++) {
    await sleep(100);
    try {
      await mcu.reconnect();
      if (!(await isOpen())) continue;
      await mcu.write32(DHCSR, 0xa05f0003);
      if (!((await mcu.read32(DHCSR)) & (1 << 17))) continue;
      await mcu.write32(DEMCR, 0);
      await mcu.write32(FP_CTRL, 2);
      return;
    } catch {
      // The debug port is still closed
    }
  }
  throw new Error(hint);
}

// Return the device ID. It is only available through access port 0, the CPU is on port 1
export async function readId(mcu) {
  await mcu.reconnect(0);
  const id = await mcu.read32(0x80001000);
  await mcu.reconnect(1);
  return id;
}

// Let the halted MCU run the firmware that is in RAM at the given address. isDebug: leave
// it halted at the first instruction
export async function start(mcu, addr, isDebug) {
  const setRegister = async (n, value) => {
    await mcu.write32(DCRDR, value);
    await mcu.write32(DCRSR, 0x10000 + n);
    if (!((await mcu.read32(DHCSR)) & (1 << 16))) throw new Error("cannot set CPU registers");
  };
  // Make the CPU look like after a reset
  await mcu.write32(SYSTICK, 0);
  await mcu.write(ICER, new Uint8Array(28).fill(255));
  await mcu.write(ICPR, new Uint8Array(28).fill(255));
  await mcu.write32(AIRCR, 0x5fa0002);  // Leave the interrupt handler
  await setRegister(0x1c, 0);  // MSPLIM
  await setRegister(0x14, 0);  // CONTROL, FAULTMASK, BASEPRI, PRIMASK
  await setRegister(13, await mcu.read32(addr));  // Stack pointer
  await setRegister(16, 0x1000000);  // xPSR
  await setRegister(15, ((await mcu.read32(addr + 4)) & ~1) >>> 0);  // PC
  if (isDebug) return;
  await mcu.write32(DHCSR, 0xa05f0001);
  await mcu.write32(DHCSR, 0xa05f0000);  // Disable debug
}

// Return the firmware with the header that the boot ROM needs. This is what
// "STM32_SigningTool_CLI -nk -of 0x80000000 -t fsbl -hv 2.3 -align" does
export function addHeader(bin) {
  const size = Math.ceil(bin.length / 32) * 32;
  const image = new Uint8Array(HEADER_SIZE + size);
  image.set(bin, HEADER_SIZE);
  const view = new DataView(image.buffer);
  const set = (offset, value) => view.setUint32(offset, value, true);
  set(0, 0x324d5453);  // "STM2"
  set(0x64, bin.reduce((sum, x) => sum + x, 0));  // Checksum
  set(0x68, 0x20300);  // Header version
  set(0x6c, size + HEADER_SIZE - 0x240);  // Image size
  set(0x70, view.getUint32(HEADER_SIZE + 4, true));  // Entry point
  set(0x78, 0xffffffff);
  set(0x84, 0x80000000);
  set(0x88, 0x1a0);
  set(0x8c, 0x10);  // Type: first stage bootloader
  set(0xa0, 0xffff5453);  // Padding
  set(0xa4, 0x1a0);
  return image;
}

// Set up the flash interface, like fsbl.c in the Mongoose tutorial for Nucleo-N657X0-Q
async function initFlash(mcu) {
  const setBits = async (addr, mask) => mcu.write32(addr, (await mcu.read32(addr)) | mask);
  await mcu.write32(RCC + 0xa5c, (1 << 18) + (1 << 13));  // Enable PWR, GPION
  await mcu.write32(RCC + 0xa78, 1);                      // SYSCFG
  await mcu.write32(RCC + 0xa60, (1 << 13) + (1 << 12));  // XSPIM, XSPI2
  await mcu.write32(RCC + 0xa20, (1 << 13) + (1 << 12));  // Reset XSPIM, XSPI2
  await mcu.write32(RCC + 0x1220, (1 << 13) + (1 << 12));
  await mcu.write32(RCC + 0x158, (await mcu.read32(RCC + 0x158)) & ~0x30);  // Clock: AHB

  await setBits(PWR + 0x34, 1 << 8);  // Power of the pins is valid
  await setBits(PWR + 0x38, 1 << 8);
  await setBits(PWR + 0x3c, 3 << 8);
  for (let i = 0x44; i <= 0x64; i += 8) await mcu.write32(SYSCFG + i, 0x287);

  // Pins N0 - N6, N8 - N11: alternate function 9, very high speed
  await mcu.write32(GPION + 0x8, 0xff3fff);
  await mcu.write32(GPION + 0x20, 0x09999999);
  await mcu.write32(GPION + 0x24, 0x9999);
  await mcu.write32(GPION, 0xffaaeaaa);

  await mcu.write32(XSPIM, (1 << 16) + (1 << 4));
  await mcu.write32(DCR1, (1 << 24) + (25 << 16) + (3 << 8));  // Macronix, 64 MB
  await mcu.write32(DCR2, 3);  // Clock / 4. AHB is at 64 MHz after a reset, 150 MHz max
}

// Call fn(), which reads a register, until the given bit in it is 0
async function waitClear(fn, mask) {
  const deadline = Date.now() + 5000;
  while ((await fn()) & mask) {
    if (Date.now() > deadline) throw new Error("the external flash is busy");
  }
}

// Send a command to the flash. addr: optional. If size is set, then size bytes are
// received, or sent if isWrite is set. Read or write DR to do that
async function sendCommand(mcu, opcode, { addr = null, size = 0, isWrite = false } = {}) {
  await waitClear(() => mcu.read32(SR), 0x20);  // Wait until the previous one is done
  await mcu.write32(FCR, 0x1b);
  await mcu.write32(CR, (size && !isWrite ? 1 << 28 : 0) + 1);
  if (size) await mcu.write32(DLR, size - 1);
  await mcu.write32(CCR, 1 + (addr === null ? 0 : 0x3100) + (size ? 1 << 24 : 0));
  await mcu.write32(IR, opcode);
  if (addr !== null) await mcu.write32(AR, addr);
}

// Wait until the flash finishes erasing or writing
const waitFlash = (mcu) =>
  waitClear(async () => {
    await sendCommand(mcu, 0x05, { size: 4 });  // Read status, 4 times
    return mcu.read32(DR);
  }, 1);

// Write the firmware to the external flash. compare(mcu, addr, data) throws if memory does
// not contain the data
export async function writeFlash(mcu, bin, compare, log) {
  await initFlash(mcu);
  await sendCommand(mcu, 0x9f, { size: 4 });
  const id = (await mcu.read32(DR)) & 0xffffff;
  log(`External flash ID 0x${id.toString(16).padStart(6, "0")}`);
  if (id === 0 || id === 0xffffff) {
    throw new Error("the external flash does not respond, unplug the board and plug it back in");
  }

  const image = addHeader(bin);
  log(`Erasing ${Math.ceil(image.length / SECTOR_SIZE)} sector(s) of the external flash`);
  for (let i = 0; i < image.length; i += SECTOR_SIZE) {
    await sendCommand(mcu, 0x06);  // Enable writing
    await sendCommand(mcu, 0x21, { addr: i });
    await waitFlash(mcu);
  }

  for (let i = 0; i < image.length; i += PAGE_SIZE) {
    if (i > 0 && i % 32768 === 0) log(`Written ${i / 1024} of ${Math.ceil(image.length / 1024)} KB`);
    const page = image.subarray(i, i + PAGE_SIZE);
    await sendCommand(mcu, 0x06);
    await sendCommand(mcu, 0x12, { addr: i, size: page.length, isWrite: true });
    await mcu.write(DR, page, true);
    await waitFlash(mcu);
  }

  log("Verifying");
  // Map the flash to memory. The write mode does not start the read command
  await sendCommand(mcu, 0x0c, { addr: 0, size: 1, isWrite: true });
  await mcu.write32(TCR, (1 << 30) + 8);  // Has 8 dummy cycles
  await mcu.write32(CR, (3 << 28) + 1);
  await compare(mcu, FLASH_START, image);
  const isBoot1 = (await mcu.read32(SYSCFG + 0x100)) & 2;
  if (isBoot1) log("To start the firmware at power on, set the BOOT1 jumper to position 0");
}
