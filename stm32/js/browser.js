// Checks that the browser has everything that the IDE needs

import { html } from "./bundle.js";
import { Link } from "./controls.js";

// Browsers that have it all, on a computer: [name, minimal version, link]
const BROWSERS = [
  ["Google Chrome", 110, "https://www.google.com/chrome/"],
  ["Microsoft Edge", 110, "https://www.microsoft.com/edge"],
  ["Opera", 96, "https://www.opera.com/"],
];

// Some features throw an error when they are blocked in the browser settings
function has(getFeature) {
  try {
    return !!getFeature();
  } catch {
    return false;
  }
}

// What is missing: [description, isRequired]. Without the required ones, the IDE can't start
const missing = [
  ["USB (flash, debug)", () => navigator.usb],
  ["serial port (logs)", () => navigator.serial],
  ["WebAssembly (build)", () => WebAssembly],
  ["web workers (build)", () => Worker],
  ["unpacking of files (build, share)", () => DecompressionStream],
  ["database (snapshots, CMSIS cache)", () => indexedDB],
  ["local storage (project files)", () => localStorage, true],
  ["recent JavaScript functions", () => Array.prototype.toReversed, true],
].filter(([, getFeature]) => !has(getFeature)).map(([name, , isRequired]) => [name, !!isRequired]);

export const canStart = !missing.some(([, isRequired]) => isRequired);

// Shown at the top of the page if something is missing
export const BrowserWarning = () => missing.length > 0 && html`<div
  class="flex-none px-3 py-1.5 border-b border-amber-400/70 text-sm text-amber-400"
>
  This browser does not support: ${missing.map(([name]) => name).join(", ")}.
  ${isSecureContext ? "" : " The page is not opened over HTTPS, that can be the reason."}
  ${" "}Please use one of these browsers on a computer:${" "}
  ${BROWSERS.map(([name, version, href], i) => html`${i > 0 && ", "}<${Link} href=${href}>${name}<//> ${version}+`)}
<//>`;
