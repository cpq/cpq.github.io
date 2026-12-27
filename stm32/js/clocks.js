// Clocks section: shows the CPU speed that hal.h sets up, and changes it there

import { html, useMemo } from "./bundle.js";
import { Input } from "./controls.js";
import { sigDebug } from "./debug.js";
import { getMicro } from "./micro.js";
import { setText } from "./util.js";

const FILE = "hal.h";

// PLL settings: enum { PLL_HSI = 16, PLL_M = 8, PLL_N = 216, PLL_P = 2, ... };  // Run at 216 MHz
const PLL = /^enum \{ *PLL1?_HSI = (\d+), *PLL1?_M = (\d+), *PLL1?_N = (\d+), *PLL1?_[PR] = (\d+)\b.*/gm;
const N6_SPEED = /^#define HAL_SYS_FREQUENCY \((\d+)U \* 1000U \* 1000U\)/m;

// Return the line of hal.h that sets the CPU speed: { line, offset, speed, input }. input: frequency
// of the PLL input. Frequencies are in MHz. Return null if there is no such line
export function findClock(text, { series, clock }) {
  if (series === "n6") {
    const m = text.match(N6_SPEED);
    return m && { line: m[0], offset: m.index, speed: +m[1] };
  }
  // If there are several, in #if and #else, they go in the same order as in micro.js
  const all = [...text.matchAll(PLL)];
  const m = all[all.length > 1 ? clock.index : 0];
  if (!m) return null;
  const [hsi, div, n, p] = m.slice(1).map(Number);
  return { line: m[0], offset: m.index, speed: (hsi / div) * n / p, input: hsi / div };
}

// Find PLL settings for the CPU speed: { n, p, vco }, or undefined if the PLL can't make it. vco is the
// frequency inside of the PLL. It does not exceed the original one, as PLL_Q divides it, too. If
// there are several, the highest vco is the best one. 192 MHz is the lowest one that suits all chips,
// L4 can do less
function findPll({ series, family, clock }, input, speed) {
  const min = series === "l4" ? 128 : 192;
  // H5E5 needs 25 MHz for the Ethernet PHY, see PLL1_Q
  const step = family === "e5" ? 50 : input;
  const dividers = /^h/.test(series) ? [1, ...Array.from({ length: 64 }, (x, i) => i * 2 + 2)] : [2, 4, 6, 8];
  const p = dividers.findLast((x) => {
    const vco = speed * x;
    return vco >= min && vco <= clock.vco && vco % step === 0 && vco % input === 0;
  });
  return p && { n: speed * p / input, p, vco: speed * p };
}

// Set the CPU speed. If the chip can't run at it, take the closest lower one, or the lowest one.
// Return { text, offset, speed }: new hal.h, the place of the change and the speed that is set
export function setSpeed(text, micro, wanted) {
  const { line, offset, input } = findClock(text, micro);
  const find = (x) => (micro.series === "n6" ? x % 8 === 0 && {} : findPll(micro, input, x));
  // At less than 8 MHz, the UART of H7 can't work at 115200 baud
  const speeds = Array.from({ length: micro.clock.speed }, (x, i) => i + 1).filter((x) => x >= 8 && find(x));
  const speed = speeds.findLast((x) => x <= wanted) ?? speeds[0];
  const { n, p, vco } = find(speed);
  const changed = line
    .replace(/(HAL_SYS_FREQUENCY \()\d+/, `$1${speed}`)
    .replace(/(PLL1?_N = )\d+/, `$1${n}`)
    .replace(/(PLL1?_[PR] = )\d+/, `$1${p}`)
    .replace(/(Run at )\d+/, `$1${speed}`);
  let rest = text.slice(offset + line.length);
  if (micro.family === "e5") rest = rest.replace(/(PLL1_Q = )\d+(?=.*25 MHz)/, `$1${vco / 25}`);
  return { text: text.slice(0, offset) + changed + rest, offset, speed };
}

export function Clocks({ sigState }) {
  const { files, micro: name } = sigState.value;
  const micro = getMicro(name ?? "");
  const text = files[FILE];
  const isText = typeof text === "string";
  const found = useMemo(() => (micro && isText ? findClock(text, micro) : null), [text, name]);
  if (!micro) return null;
  // C5 has no PLL there, it runs at the speed of its oscillator
  const isFixed = isText && /^#define SYS_FREQUENCY HSI_VALUE/m.test(text);
  const speed = found?.speed ?? (isFixed ? micro.clock.speed : "");
  const onchange = (ev) => {
    const wanted = parseInt(ev.target.value, 10);
    const result = wanted > 0 && wanted !== speed ? setSpeed(text, micro, wanted) : { speed };
    ev.target.value = result.speed;
    if (result.speed !== speed) setText(sigState, FILE, result.text, result.offset);
  };
  return html`<div class="flex-grow min-h-0 overflow-auto">
    <div class="flex items-center gap-1.5 h-[22px] px-3 text-xs">
      <span class="flex-1">CPU speed<//>
      <span class="text-faint">max: ${micro.clock.speed}<//>
      <${Input}
        classes="w-12"
        height="h-5"
        aria-label="CPU speed, MHz"
        inputmode="numeric"
        value=${speed}
        disabled=${!found || !!sigDebug.value}
        onchange=${onchange}
      />
      <span class="text-faint">MHz<//>
    <//>
  <//>`;
}
