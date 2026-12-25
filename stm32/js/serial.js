// Serial console of the connected board, over the Web Serial API

import { html, signal, useEffect } from "./bundle.js";
import { Button, Tooltip } from "./controls.js";
import { findProbe } from "./flash.js";
import { addEntries, appendLog } from "./log.js";

const BAUD_RATE = 115200; // The same as in main.c
const DIALOG_DELAY = 500; // Milliseconds. A dialog that gets closed faster was not closed by the user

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
let isOpening = false;        // connect() is in progress
const declined = new Set();   // Serial numbers of probes whose port the user has refused to choose
let pending = "";             // Received text which is not in the logs yet

const savePort = (sigState, id) => (sigState.value = { ...sigState.value, serial: id });

// Connect the console to the port, unless it is already connected
async function connect(sigState, port) {
  if (closePort || isOpening) return;
  const log = (text) => appendLog(sigState, text);
  // Updating the state for every received piece is slow, do it 10 times a second
  const flush = () => {
    const logs = addText(sigState.value.logs ?? [], pending);
    pending = "";
    sigState.value = { ...sigState.value, logs };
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

  isOpening = true;
  try {
    closePort = await openPort(port, ontext, onclose);
    sigDevice.value = getPortName(port);
    savePort(sigState, getPortId(port));
    log(`Connected to ${sigDevice.value}, ${BAUD_RATE} baud`);
  } catch (err) {
    savePort(sigState, null);
    log(`Serial port error: ${err.message}`);
  } finally {
    isOpening = false;
  }
}

// Return the serial port of the USB debug probe, if the user has allowed to use it
async function findProbePort(dev) {
  const ports = (await navigator.serial?.getPorts()) ?? [];
  return ports.find((port) => getPortId(port) === `${dev.vendorId}:${dev.productId}`);
}

// Make sure we can use the serial port of the debug probe. If the user has not
// allowed that yet, ask. Browsers remember the answer for every board separately,
// and let us ask only shortly after a click
async function allowProbePort(sigState, dev) {
  if (!navigator.serial || closePort || declined.has(dev.serialNumber)) return;
  if (await findProbePort(dev)) return;
  const filters = [{ usbVendorId: dev.vendorId, usbProductId: dev.productId }];
  appendLog(sigState, "New board: choose its serial port in the browser dialog");
  for (let i = 0; i < 3; i++) {
    // The dialog that has asked for the USB device is still closing, and closes this one too
    await new Promise((resolve) => setTimeout(resolve, DIALOG_DELAY));
    const start = Date.now();
    const err = await navigator.serial.requestPort({ filters }).then(() => null, (e) => e);
    if (!err) return;
    const isCancelled = err.name === "NotFoundError";
    if (isCancelled && Date.now() - start < DIALOG_DELAY) continue; // Closed by the browser
    if (isCancelled) declined.add(dev.serialNumber);
    appendLog(sigState, `Serial port is not chosen: ${err.message}`);
    return;
  }
}

// Disconnect the console, if it is connected to the serial port of the debug probe.
// Flashing resets the probe, after that an open port does not receive anything
async function closeProbePort(sigState, dev) {
  if (sigState.value.serial === `${dev.vendorId}:${dev.productId}`) await closePort?.();
}

// Connect the console to the serial port of the debug probe, if it is allowed
async function connectProbePort(sigState, dev) {
  const port = await findProbePort(dev);
  if (port) await connect(sigState, port);
  else if (!closePort) appendLog(sigState, "Press the connect button to see the serial output");
}

// Options for flashFirmware(), which let it use the serial port of the debug probe.
// The console gets connected before the firmware starts, to show all its output
export const getPortOptions = (sigState) => ({
  onselect: (dev) => allowProbePort(sigState, dev),
  onopen: (dev) => closeProbePort(sigState, dev),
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
    if (closePort) {
      savePort(sigState, null);
      return closePort();
    }
    if (!serial) return log("This browser has no serial port support, use Chrome or Edge");
    const port = await serial.requestPort().catch(() => null); // Null if cancelled
    if (port) await connect(sigState, port);
  };

  useEffect(() => {
    if (!serial) return;
    const isSaved = (port) => getPortId(port) === sigState.value.serial;
    const onplugged = (ev) => {
      if (isSaved(ev.target)) connect(sigState, ev.target);
    };
    serial.addEventListener("connect", onplugged);
    if (sigState.value.serial) {
      serial.getPorts().then((ports) => {
        const port = ports.find(isSaved);
        if (port) return connect(sigState, port);
        savePort(sigState, null);
        log("Serial port not found, disconnected");
      });
    }
    return () => serial.removeEventListener("connect", onplugged);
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
    ${sigDevice.value
      ? html`<span class="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-green-400" />`
      : null}
  <//>`;
}
