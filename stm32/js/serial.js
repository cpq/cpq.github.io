// Serial console of the connected board, over the Web Serial API

import { html, signal, useEffect } from "./bundle.js";
import { Button, Tooltip } from "./controls.js";
import { findProbe } from "./flash.js";
import { addEntries, appendLog } from "./log.js";
import { sleep, update } from "./util.js";

const BAUD_RATE = 115200; // The same as in main.c
const DIALOG_DELAY = 500; // Milliseconds. A dialog that gets closed faster was not closed by the user
const RETRY_DELAY = 250;  // Milliseconds between the attempts to connect
const RETRIES = 40;
const HINT = "Press the connect button to see the serial output";

// USB IDs of the port. Browsers give no other way to tell one port from another
function getPortId(port) {
  const { usbVendorId, usbProductId } = port.getInfo();
  return `${usbVendorId}:${usbProductId}`;
}

// Device name to show, like "ST-LINK". Browsers do not tell the port name
export function getPortName(port) {
  const { usbVendorId: vendorId, usbProductId: productId } = port.getInfo();
  if (vendorId === undefined) return "Serial port";
  const ids = [vendorId, productId].map((id) => id.toString(16).padStart(4, "0"));
  return findProbe({ vendorId, productId })?.name ?? `USB ${ids.join(":")}`;
}

let openId = null; // Log entry of the last line, if its end has not arrived yet

// Add received text to the logs, return new logs
export function addText(logs, text) {
  const lines = text.replaceAll("\r", "").split("\n");
  const last = logs.at(-1);
  if (last?.isSerial && last.id === openId) {
    lines[0] = last.text + lines[0];
    logs = logs.slice(0, -1);
  }
  const isComplete = lines.at(-1) === "";
  if (isComplete) lines.pop();
  const result = addEntries(logs, lines, true);
  openId = isComplete ? null : result.at(-1).id;
  return result;
}

// Open the port, call ontext() for the received text, and onclose() when the
// port gets closed or unplugged. Return a function that closes the port
export async function openPort(port, ontext, onclose) {
  await port.open({ baudRate: BAUD_RATE });
  const decoder = new TextDecoder();
  let isClosing = false;
  let reader = null;

  const readAll = async () => {
    // After a recoverable error, like a wrong baud rate, port.readable is a new
    // stream. When the port is unplugged, it is null
    while (port.readable && !isClosing) {
      reader = port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          ontext(decoder.decode(value, { stream: true }));
        }
      } catch (err) {
        console.log("Serial:", err.message);
      } finally {
        reader.releaseLock();
      }
    }
    await port.close().catch(() => {});
    onclose();
  };
  const closed = readAll();

  return () => {
    isClosing = true;
    reader?.cancel().catch(() => {});
    return closed;
  };
}

const sigDevice = signal(""); // Name of the connected device
let closePort = null;         // Closes the current port, null if not connected
let isAdapter = false;        // The current port is not of a debug probe, the user has chosen it
let opening = null;           // Promise of openPort() in progress
let attaching = null;         // Unique object of the last attach() call, null to stop trying
let asking = Promise.resolve(true); // Result of the last askPort() call
let wanted = null;            // Probe whose port we could not ask for, ask at the next click
const declined = new Set();   // Serial numbers of probes whose port the user has refused to choose
let pending = "";             // Received text which is not in the logs yet

const savePort = (sigState, id) => update(sigState, { serial: id });
const getProbeId = (dev) => `${dev.vendorId}:${dev.productId}`;

// Return the port with the given ID, if it is plugged in and the user has allowed to use it
async function findPort(id) {
  const ports = (await navigator.serial?.getPorts()) ?? [];
  return ports.find((port) => port.connected !== false && getPortId(port) === id);
}

// Open the port and show its output in the console
async function open(sigState, port) {
  const log = (text) => appendLog(sigState, text);
  // Updating the state for every received piece is slow, do it 10 times a second
  const flush = () => {
    const logs = addText(sigState.value.logs ?? [], pending);
    pending = "";
    update(sigState, { logs });
  };
  const ontext = (text) => {
    if (!pending && text) setTimeout(flush, 100);
    pending += text;
  };
  const onclose = () => {
    closePort = null;
    sigDevice.value = "";
    log("Serial port disconnected");
  };
  closePort = await openPort(port, ontext, onclose);
  const { usbVendorId: vendorId, usbProductId: productId } = port.getInfo();
  isAdapter = !findProbe({ vendorId, productId });
  sigDevice.value = getPortName(port);
  savePort(sigState, getPortId(port));
  log(`Connected to ${sigDevice.value}, ${BAUD_RATE} baud`);
}

// Connect the console to the port, unless it is already connected. Return an error, or null
async function connect(sigState, port) {
  if (closePort) return null;
  opening ??= open(sigState, port).then(() => null, (err) => err).finally(() => (opening = null));
  return opening;
}

// Connect the console to the port with the given ID. After the board was flashed or plugged in,
// its port can be missing or busy for a while. So if the first try fails, continue in background
async function attach(sigState, id) {
  const current = (attaching = {});
  const connectOnce = async () => {
    const port = await findPort(id);
    if (attaching !== current) return null;
    return port ? connect(sigState, port) : new Error("not found");
  };
  const retry = async (err) => {
    for (let i = 0; err && i < RETRIES; i++) {
      await sleep(RETRY_DELAY);
      err = await connectOnce();
    }
    if (err) appendLog(sigState, `Serial port error: ${err.message}. ${HINT}`);
  };
  retry(await connectOnce());
}

// Make sure we can use the serial port of the debug probe. If the user has not
// allowed that yet, ask. Browsers remember the answer for every board separately,
// and let us ask only shortly after a click. If it is too late, ask at the next click.
// Return true if the port is allowed
async function askPort(sigState, dev) {
  wanted = null;
  if (!navigator.serial || (closePort && isAdapter) || declined.has(dev.serialNumber)) return false;
  if (await findPort(getProbeId(dev))) return true;
  const log = (text) => appendLog(sigState, text);
  const filters = [{ usbVendorId: dev.vendorId, usbProductId: dev.productId }];
  log("New board: choose its serial port in the browser dialog");
  for (let i = 0; i < 3; i++) {
    // The dialog that has asked for the USB device is still closing, and closes this one too
    await sleep(DIALOG_DELAY);
    const start = Date.now();
    const err = await navigator.serial.requestPort({ filters }).then(() => null, (e) => e);
    if (!err) return true;
    if (err.name === "SecurityError") {
      wanted = dev;
      log("The browser needs a click to show that dialog, click anywhere on this page");
      return false;
    }
    if (Date.now() - start < DIALOG_DELAY) continue; // Closed by the browser
    declined.add(dev.serialNumber);
    return false;
  }
  return false;
}

// Call askPort() when the previous call is finished
function allowProbePort(sigState, dev) {
  asking = asking.then(() => askPort(sigState, dev)).catch((err) => console.log("Serial:", err.message));
  return asking;
}

// Disconnect the console, unless the user has connected it to something else than a debug
// probe. Flashing resets the probe, after that an open port does not receive anything
async function closeProbePort() {
  attaching = null;
  await opening;
  if (!isAdapter) await closePort?.();
}

// Connect the console to the serial port of the debug probe
async function connectProbePort(sigState, dev) {
  const isAllowed = await asking;
  if (!navigator.serial || closePort || wanted) return;
  if (isAllowed) await attach(sigState, getProbeId(dev));
  else appendLog(sigState, HINT);
}

// Options for flashFirmware(), which let it use the serial port of the debug probe.
// The console gets connected before the firmware starts, to show all its output
export const getPortOptions = (sigState) => ({
  onselect: (dev) => allowProbePort(sigState, dev),
  onopen: closeProbePort,
  onstart: (dev) => connectProbePort(sigState, dev),
});

// Connect / disconnect button. When connected, shows the device name. The ID of
// the connected port is stored in sigState.value.serial, in order to reconnect
// when the page is refreshed, or when the board is plugged back
// It is joined with the button on the left, like in ButtonSet
export function ConnectButton({ sigState }) {
  const { serial } = navigator;
  const log = (text) => appendLog(sigState, text);

  const onclick = async () => {
    attaching = wanted = null;
    if (closePort) {
      savePort(sigState, null);
      return closePort();
    }
    if (!serial) return log("This browser has no serial port support, use Chrome or Edge");
    const port = await serial.requestPort().catch(() => null); // Null if cancelled
    const err = port && (await connect(sigState, port));
    if (err) log(`Serial port error: ${err.message}`);
  };

  useEffect(() => {
    if (!serial) return;
    const onplugged = (ev) => {
      const id = getPortId(ev.target);
      if (id === sigState.value.serial) attach(sigState, id);
    };
    // Other click handlers are called before this one
    const onanyclick = async () => {
      const dev = wanted;
      if (!dev) return;
      await allowProbePort(sigState, dev);
      await connectProbePort(sigState, dev);
    };
    serial.addEventListener("connect", onplugged);
    window.addEventListener("click", onanyclick);
    if (sigState.value.serial) attach(sigState, sigState.value.serial);
    return () => {
      serial.removeEventListener("connect", onplugged);
      window.removeEventListener("click", onanyclick);
    };
  }, []);

  const title = `${sigDevice.value ? "Disconnect" : "Connect"} serial console`;
  return html`<${Tooltip} text=${title} align="right">
    <${Button}
      icon="plug"
      title=${sigDevice.value}
      classes="text-xs rounded-l-none -ml-px focus-visible:z-10"
      aria-label=${title}
      onclick=${onclick}
    />
    ${sigDevice.value && html`<span class="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-green-400" />`}
  <//>`;
}
