// Copyright (c) 2013-2026 Cesanta Software Limited
// SPDX-License-Identifier: GPL-2.0-only or commercial
//
// ST-LINK debug probe over WebUSB. Gives access to the memory of the MCU
// https://github.com/openocd-org/openocd/blob/master/src/jtag/drivers/stlink_usb.c

const DHCSR = 0xe000edf0, DEMCR = 0xe000edfc;

// Split a number into bytes, little endian
const u16arr = (v) => [v & 255, (v >>> 8) & 255];
const u32arr = (v) => [...u16arr(v), ...u16arr(v >>> 16)];

// Standalone ST-LINK/V2 receives data on a different endpoint than on-board ones
const outEndpoint = (dev) => (dev.productId === 0x3748 ? 2 : 1);

// Send a command, then either send data or receive a response of a given size
async function request(dev, command, size, data) {
  const packet = new Uint8Array(16);
  packet.set(command);
  const endpoint = outEndpoint(dev);
  await dev.transferOut(endpoint, packet);
  if (data) await dev.transferOut(endpoint, data);
  return size > 0 ? (await dev.transferIn(1, size)).data : null;
}

// Throw if the last memory read or write has failed
async function checkStatus(dev, what, addr) {
  const status = (await request(dev, [0xf2, 0x3e], 12)).getUint16(0, true);
  if (status !== 0x80) {
    throw new Error(`${what} failed @0x${addr.toString(16)}, status 0x${status.toString(16)}`);
  }
}

// Return the firmware version of the probe. If a page was closed in the middle of a
// request, the probe does not take commands until its old answer is read, or it takes
// this command as the data it was waiting for. Therefore read the old answer, or repeat
// the command. Chrome on macOS does not really reset USB devices, so that does not help
async function getVersion(dev) {
  const command = new Uint8Array(16);
  command[0] = 0xf1;
  const end = Date.now() + 3000;
  let sending = null, reading = null; // Transfers in progress
  let isTaken = false; // The probe has received the command
  while (Date.now() < end) {
    sending ??= dev.transferOut(outEndpoint(dev), command).then(() => (isTaken = true));
    reading ??= dev.transferIn(1, 64);
    const timeout = new Promise((resolve) => setTimeout(resolve, 300));
    const response = await Promise.race([reading, sending.then(() => timeout), timeout]);
    if (response?.data.byteLength === 6) return response.data.getUint16(0);
    if (response) {
      reading = null; // Old answer, they have other sizes
    } else if (isTaken) {
      sending = null;
      isTaken = false;
    }
  }
  throw new Error("ST-LINK does not respond, unplug it and plug it back in");
}

// Set the speed of the debug wires to 1.8 MHz. After power on, ST-LINK/V2 uses a
// higher one, and Nucleo-L432KC gives wrong answers then. V3 has another command for
// that, and firmware older than V2J22 has none
async function setSpeed(dev) {
  const version = await getVersion(dev);
  if (version >>> 12 === 2 && ((version >>> 6) & 63) >= 22) {
    await request(dev, [0xf2, 0x43, 1, 0], 2);
  }
}

// Connect to the MCU while holding it in reset. That works even if the current
// firmware sleeps or reuses debug pins. ap: access port number of the CPU core.
// isAttach: do not reset the MCU
async function enterSwd(dev, ap, isAttach) {
  await setSpeed(dev);
  if (!isAttach) await request(dev, [0xf2, 0x3c, 0], 2);  // Drive NRST low
  await request(dev, [0xf2, 0x30, 0xa3], 2);      // Enter SWD, this does not reset the MCU
  await request(dev, [0xf2, 0x4b, ap, 1], 2);     // Init access port
  if (isAttach) return;
  if (ap === 0) {                                 // These work with port 0 only
    await request(dev, [0xf2, 0x35, ...u32arr(DHCSR), ...u32arr(0xa05f0003)], 2);
    await request(dev, [0xf2, 0x35, ...u32arr(DEMCR), ...u32arr(1)], 2);
  }
  await request(dev, [0xf2, 0x3c, 1], 2);         // Drive NRST high
}

// Connect to the MCU. Return an object that reads and writes its memory.
// Address and size must be a multiple of 4, size is up to 1024 bytes. isFifo: write all
// data to the same address. reconnect() is for MCUs that close the debug port on reset,
// it can switch to another access port. pressReset() resets the MCU by its reset pin.
// isAttach: do not reset the MCU
export async function openStlink(dev, ap, isAttach) {
  await dev.open();
  if (!isAttach) await dev.reset(); // Otherwise, the probe could leave the debug mode
  if (dev.configuration === null) await dev.selectConfiguration(1);
  await dev.claimInterface(0);
  await dev.selectAlternateInterface(0, 0);
  await dev.clearHalt("in", 1);
  await dev.clearHalt("out", outEndpoint(dev));
  await enterSwd(dev, ap, isAttach);

  return {
    async read(addr, size) {
      const command = [0xf2, 0x07, ...u32arr(addr), ...u16arr(size), ap];
      const { buffer, byteOffset, byteLength } = await request(dev, command, size);
      await checkStatus(dev, "Read", addr);
      return new Uint8Array(buffer, byteOffset, byteLength);
    },
    reconnect: (port = ap) => enterSwd(dev, (ap = port), true),
    async pressReset() {
      await request(dev, [0xf2, 0x3c, 0], 2);  // Drive NRST low
      await new Promise((resolve) => setTimeout(resolve, 50));
      await request(dev, [0xf2, 0x3c, 1], 2);  // Drive NRST high
    },
    async write(addr, data, isFifo) {
      const command = [0xf2, isFifo ? 0x50 : 0x08, ...u32arr(addr), ...u16arr(data.length), ap];
      await request(dev, command, 0, data);
      await checkStatus(dev, "Write", addr);
    },
  };
}
