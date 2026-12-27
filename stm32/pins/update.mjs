// Makes pin tables from https://github.com/STMicroelectronics/STM32_open_pin_data, see pins.js.
// Usage: node update.mjs FOLDER. The folder is for downloaded files, about 56 MB. Those that are
// already there are not downloaded again
//
// A table has all chips of a series: { chips, pinouts, signals }
//   chips    - { "43z": index in pinouts }. The key is the family and the letter of the package size,
//              with "q" at the end for chips with SMPS, if they have another pinout
//   pinouts  - a list of { "A0": index in signals }
//   signals  - a list of texts, for example "TIM2_CH1:1 ADC1_IN5". The number is the alternate
//              function, analog signals do not have it

import fs from "node:fs";
import { getMicro, getMicroList } from "../js/micro.js";

const REPO = "STMicroelectronics/STM32_open_pin_data";
const dir = process.argv[2];
if (!dir) throw new Error("Usage: node update.mjs FOLDER");

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.text();
}

const micros = getMicroList().map((name) => getMicro(name));
const allSeries = [...new Set(micros.map((x) => x.series))];

async function download() {
  const { tree } = JSON.parse(await get(`https://api.github.com/repos/${REPO}/git/trees/master?recursive=1`));
  const wanted = new RegExp(`^LICENSE$|^mcu/(IP/GPIO-)?STM32(${allSeries.join("|").toUpperCase()}).*\\.xml$`);
  const paths = tree.map((x) => x.path).filter((x) => wanted.test(x) && !fs.existsSync(`${dir}/${x}`));
  fs.mkdirSync(`${dir}/mcu/IP`, { recursive: true });
  const next = async () => {
    for (let path; (path = paths.pop());) {
      const url = `https://raw.githubusercontent.com/${REPO}/master/${encodeURI(path)}`;
      fs.writeFileSync(`${dir}/${path}`, await get(url));
    }
  };
  await Promise.all(Array.from({ length: 16 }, next));
}

// "PC14-OSC32_IN (PC14)" -> "C14". PC2_C is PC2 with a switch, which is closed after reset
const getPin = (name) => name.match(/^P([A-Z]\d+)(?![A-Z\d])/)?.[1];

// Return alternate functions: { pin: { signal: [numbers] } }
function readFunctions(version) {
  const xml = fs.readFileSync(`${dir}/mcu/IP/GPIO-${version}_Modes.xml`, "utf8");
  const pins = {};
  for (const [, name, body] of xml.matchAll(/<GPIO_Pin [^>]*\bName="([^"]+)"[^>]*>(.*?)<\/GPIO_Pin>/gs)) {
    const pin = getPin(name);
    if (!pin) continue;
    pins[pin] ??= {};
    for (const [, signal, values] of body.matchAll(/<PinSignal Name="([^"]+)">(.*?)<\/PinSignal>/gs)) {
      const numbers = Array.from(values.matchAll(/GPIO_AF(\d+)/g), (x) => x[1]);
      pins[pin][signal] = [...new Set([...(pins[pin][signal] ?? []), ...numbers])];
    }
  }
  return pins;
}

const functions = {}; // Results of readFunctions(), by the version

// Add pins of a chip to { pin: Set of signals }
function readChip(file, pins) {
  const xml = fs.readFileSync(`${dir}/mcu/${file}`, "utf8");
  const version = xml.match(/<IP [^>]*Name="GPIO"[^>]*Version="([^"]+)"/)[1];
  functions[version] ??= readFunctions(version);
  for (const [, name, body] of xml.matchAll(/<Pin Name="([^"]+)"[^>]*Type="I\/O"[^>]*(?<!\/)>(.*?)<\/Pin>/gs)) {
    const pin = getPin(name);
    if (!pin) continue;
    pins[pin] ??= new Set();
    for (const [, signal] of body.matchAll(/<Signal [^>]*Name="([^"]+)"/g)) {
      const numbers = functions[version][pin]?.[signal] ?? [];
      numbers.forEach((x) => pins[pin].add(`${signal}:${x}`));
      const isAnalog = /^(ADC|DAC|COMP|OPAMP)\d*_(?!EXTI)/.test(signal);
      if (!numbers.length && isAnalog) pins[pin].add(signal);
    }
  }
}

const compare = (a, b) => a.localeCompare(b, "en", { numeric: true });

await download();
const files = fs.readdirSync(`${dir}/mcu`).filter((x) => x.endsWith(".xml"));
const missing = new Set();
for (const series of allSeries) {
  const chips = {}, pinouts = [], signals = [];
  const indexOf = (list, x) => (list.includes(x) ? list.indexOf(x) : list.push(x) - 1);
  for (const { name, family, model } of micros.filter((x) => x.series === series)) {
    const key = family + model[0] + (name.endsWith("q") ? "q" : "");
    if (key in chips) continue;
    const all = files.filter((x) => x.startsWith(`STM32${series}${family}${model[0]}`.toUpperCase()));
    const same = all.filter((x) => x.endsWith("Q.xml") === name.endsWith("q"));
    const pins = {};
    (same.length ? same : all).forEach((x) => readChip(x, pins));
    if (!all.length) {
      missing.add(series);
      continue;
    }
    const pinout = Object.keys(pins).sort(compare)
      .map((x) => [x, indexOf(signals, [...pins[x]].sort(compare).join(" "))]);
    chips[key] = indexOf(pinouts, JSON.stringify(Object.fromEntries(pinout)));
  }
  if (!pinouts.length) continue;
  const text = JSON.stringify({ chips, pinouts: pinouts.map((x) => JSON.parse(x)), signals });
  fs.writeFileSync(new URL(`${series}.json`, import.meta.url), text);
  console.log(`${series}.json: ${text.length} bytes`);
}
console.log(`No data for: ${[...missing].join(", ")}`);
fs.copyFileSync(`${dir}/LICENSE`, new URL("LICENSE", import.meta.url));
