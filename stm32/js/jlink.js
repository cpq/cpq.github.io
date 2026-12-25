// Copyright (c) 2013-2026 Cesanta Software Limited
// SPDX-License-Identifier: GPL-2.0-only or commercial
//
// J-Link debug probe over WebUSB. Gives access to the memory of the MCU

// SWD requests: first byte of an SWD packet
const DP_ABORT = 0x81, DP_CTRL = 0xa9, DP_SELECT = 0xb1;            // Write
const AP_CSW = 0xa3, AP_TAR = 0x8b, AP_WRITE = 0xbb, AP_READ = 0x9f;

function hasOddNumberOfOnes(val) {
  let count = 0;
  for (let i = 0; i < 32; i++) count += (val >>> i) & 1;
  return count % 2 !== 0;
}

// Use control transfers: on Mac, reading from an endpoint hangs
async function usbWrite(dev, iface, data) {
  const setup = { requestType: "class", recipient: "interface", request: 9, value: 512, index: iface };
  for (let i = 0; i < data.length; i += 64) {
    await dev.controlTransferOut(setup, data.slice(i, i + 64));
  }
}

async function usbRead(dev, iface) {
  const setup = { requestType: "class", recipient: "interface", request: 1, value: 256, index: iface };
  const { data } = await dev.controlTransferIn(setup, 64);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

// Clock bits out and in. dir: which bits are driven by us. Return received bits
async function transfer(dev, iface, dir, bits) {
  await usbWrite(dev, iface, new Uint8Array([0xcf, 0, 8 * bits.length, 0, ...dir, ...bits]));
  const response = await usbRead(dev, iface);
  await usbRead(dev, iface);  // Status
  return response;
}

// Get a 32-bit value from the response to an SWD read
function parseValue(response) {
  const r = response.slice(-5);
  return ((r[0] >> 3) | (r[1] << 5) | (r[2] << 13) | (r[3] << 21) | (r[4] << 29)) >>> 0;
}

async function swdRead(dev, iface, cmd) {
  const bits = [cmd, 0, 0, 0, 0, 0];
  const dir = [0xff, 0, 0, 0, 0, 0xf0];
  await transfer(dev, iface, dir, bits);
  // Access port returns the value of the previous read, hence read twice
  return parseValue(await transfer(dev, iface, dir, bits));
}

async function swdWrite(dev, iface, cmd, value) {
  const bits = [
    cmd, (value & 0xff) << 5, (value >>> 3) & 255, (value >>> 11) & 255, (value >>> 19) & 255,
    (value >>> 27) | (hasOddNumberOfOnes(value) << 5), 0, 0, 0,
  ].map((x) => x & 255);
  await transfer(dev, iface, [0xff, 0xe0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], bits);
}

// Switch the MCU to SWD, power up its debug port. ap: access port number of the CPU core
async function enterSwd(dev, iface, ap) {
  await usbWrite(dev, iface, new Uint8Array([0xc7, 1]));           // Select SWD
  await usbRead(dev, iface);
  await usbWrite(dev, iface, new Uint8Array([0x05, 0xb8, 0x0b]));  // Clock, 3000 kHz

  const ones = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
  // Line reset, JTAG to SWD switch, line reset, idle, read ID command, ID
  const bits = [...ones, 0x9e, 0xe7, ...ones, 0, 0, 0xa5, 0, 0, 0, 0, 0];
  const dir = [...ones, 0xff, 0xff, ...ones, 0xff, 0xff, 0xff, 0, 0, 0, 0, 0xf0];
  const id = parseValue(await transfer(dev, iface, dir, bits));
  if (id === 0 || id === 0xffffffff) throw new Error("J-Link does not see the MCU");

  await swdWrite(dev, iface, DP_ABORT, 0x1f);          // Clear errors
  await swdWrite(dev, iface, DP_CTRL, 0x50000f00);     // Power up
  await swdWrite(dev, iface, DP_SELECT, ap * 0x1000000);
  await swdWrite(dev, iface, AP_CSW, 0x23000052);      // 32-bit access
}

// Connect to the MCU. Return an object that reads and writes its memory.
// Address and size must be a multiple of 4. isAttach: continue the work of another page.
// isFifo: write all data to the same address. reconnect() is for MCUs that close the
// debug port on reset, it can switch to another access port
export async function openJlink(dev, ap, isAttach) {
  await dev.open();
  if (!isAttach) await dev.reset();
  if (dev.configuration === null) await dev.selectConfiguration(1);
  // Prefer interface with two or more endpoints
  let iface = 0;
  for (const x of dev.configuration.interfaces) {
    if (x.alternate.endpoints.length > 1) iface = x.interfaceNumber;
  }
  await dev.claimInterface(iface);
  await enterSwd(dev, iface, ap);

  return {
    async read(addr, size) {
      const data = new Uint8Array(size);
      const view = new DataView(data.buffer);
      for (let i = 0; i < size; i += 4) {
        await swdWrite(dev, iface, AP_TAR, addr + i);
        view.setUint32(i, await swdRead(dev, iface, AP_READ), true);
        await swdWrite(dev, iface, DP_ABORT, 0x1e);  // Clear errors
      }
      return data;
    },
    reconnect: (port = ap) => enterSwd(dev, iface, (ap = port)),
    async write(addr, data, isFifo) {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let i = 0; i < data.length; i += 4) {
        await swdWrite(dev, iface, AP_TAR, isFifo ? addr : addr + i);
        await swdWrite(dev, iface, AP_WRITE, view.getUint32(i, true));
        await swdWrite(dev, iface, DP_ABORT, 0x1e);  // Clear errors
      }
    },
  };
}
