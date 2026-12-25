// Words for autocompletion in the editor

// Comments and strings are matched in order to skip them
const TOKENS = /\/\*[^]*?\*\/|\/\/.*|"(?:\\.|[^"\\\n])*"|\b[A-Za-z_]\w{2,}/g;
const parseWords = (text) => (text.match(TOKENS) ?? []).filter((x) => /^\w/.test(x));

// Return words of the project files, then of the CMSIS files for the selected chip:
// [{ value, score }], see Ace completers. CMSIS files are loaded with the project
export function getWords(files, micro) {
  const chip = micro ? micro.slice(0, 9) : "none"; // stm32f756zg -> stm32f756
  const texts = Object.entries(files).filter(([, text]) => typeof text === "string");
  const isCmsis = ([path]) => path.startsWith("cmsis_");
  const own = texts.filter((x) => !isCmsis(x) && !x[0].startsWith("firmware."));
  // The chip header, and the startup file with the names of interrupt handlers
  const device = texts.filter((x) => isCmsis(x) && x[0].includes(chip) && /\.[ch]$|\/gcc\//.test(x[0]));
  const core = device.map(([, text]) => text.match(/core_\w+\.h/)?.[0]).find((x) => x);
  const isCore = ([path]) => core && (path.endsWith(`/${core}`) || path.endsWith("/cmsis_gcc.h"));

  const words = new Map();
  const add = (score) => ([, text]) => {
    for (const x of parseWords(text)) if (!words.has(x)) words.set(x, { value: x, score });
  };
  own.forEach(add(1000));
  [...device, ...texts.filter(isCore)].forEach(add(0));
  return [...words.values()];
}
