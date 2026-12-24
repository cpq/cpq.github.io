export const Boards = [
  { name: "Nucleo-F756ZG", micro: "stm32f756zg" },
  { name: "Nucleo-H723ZG", micro: "stm32h723zg", leds: "B0,E1,B14" },
  { name: "Nucleo-H563ZI", micro: "stm32h563zi", leds: "B0,F4,G4" },
  { name: "Nucleo-L432KC", micro: "stm32l432kc", leds: "B3", uart_pins: "A2,A15" },
];

// Reference manuals describe registers. Micros has their file names, by MCU family
const MANUALS_URL = "https://www.st.com/resource/en/reference_manual";

export const Micros = {
  f0: { arch: ["m0"] },
  f1: { arch: ["m3"] },
  f2: { arch: ["m3"] },
  f3: { arch: ["m4f"] },
  f4: { arch: ["m4f"] },
  f7: {
    arch: ["m7f"],
    cmsis_repo_version: "v1.2.10",
    xcpu_flags: "-mcpu=cortex-m7 -mthumb -mfloat-abi=hard -mfpu=fpv5-sp-d16",
    cpu_flags: "-mcpu=cortex-m7 -mfloat-abi=hard -mfpu=fpv5-sp-d16 --target=thumbv7em-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0,B7,B14",
    manuals: {
      "45,46,50,56": "rm0385-stm32f75xxx-and-stm32f74xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "22,23,30,32,33": "rm0431-stm32f72xxx-and-stm32f73xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "65,67,69,77,79": "rm0410-stm32f76xxx-and-stm32f77xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    families: {
      22: [
        { models: "re,ve,ze,ie", ram: 256, flash: 512 },
        { models: "rc,vc,zc,ic", ram: 256, flash: 256 },
      ],
      23: [
        { models: "ve,ze,ie", ram: 256, flash: 512 },
        { models: "vc,zc,ic", ram: 256, flash: 256 },
      ],
      30: [{ models: "r8,v8,z8,n8", ram: 256, flash: 64 }],
      32: [{ models: "re,ve,ze,ie", ram: 256, flash: 512 }],
      33: [{ models: "ve,ze,ie", ram: 256, flash: 512 }],
      45: [
        { models: "ve,ze,ie", ram: 320, flash: 512 },
        { models: "vg,zg,ig", ram: 320, flash: 1024 },
      ],
      46: [
        { models: "ve,ze,ie,be,ne", ram: 320, flash: 512 },
        { models: "vg,zg,ig,bg,ng", ram: 320, flash: 1024 },
      ],
      50: [{ models: "v8,z8,n8", ram: 320, flash: 64 }],
      56: [{ models: "vg,zg,ig,bg,ng", ram: 320, flash: 1024 }],
      65: [
        { models: "vg,zg,ig,bg,ng", ram: 512, flash: 1024 },
        { models: "vi,zi,ii,bi,ni", ram: 512, flash: 2048 },
      ],
      67: [
        { models: "vg,zg,ig,bg,ng", ram: 512, flash: 1024 },
        { models: "vi,zi,ii,bi,ni", ram: 512, flash: 2048 },
      ],
      69: [
        { models: "ig,bg,ng", ram: 512, flash: 1024 },
        { models: "ii,ai,bi,ni", ram: 512, flash: 2048 },
      ],
      77: [{ models: "vi,zi,ii,bi,ni", ram: 512, flash: 2048 }],
      79: [{ models: "ii,ai,bi,ni", ram: 512, flash: 2048 }],
    },
  },
  h7: {
    arch: ["m4f", "m7f"],
    cmsis_repo_version: "v1.10.6",
    cpu_flags: "-mcpu=cortex-m7 -mthumb -mfloat-abi=hard -mfpu=fpv5-d16 --target=thumbv7em-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0",
    manuals: {
      "23": "rm0468-stm32h723733-stm32h725735-and-stm32h730-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    families: {
      23: [
        { models: "ve,ze", ram: 564, flash: 512 },
        { models: "vg,zg", ram: 564, flash: 1024 },
      ],
    }
  },
  h5: {
    arch: ["m33f"],
    cmsis_repo_version: "v1.6.0",
    cpu_flags: "-mcpu=cortex-m33 -mthumb -mfloat-abi=hard -mfpu=fpv5-sp-d16 --target=thumbv8m.main-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0",
    manuals: {
      "63": "rm0481-stm32h563h573-and-stm32h562-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    families: {
      63: [
        { models: "rg,vg,zg,ag,ig", ram: 640, flash: 1024 },
        { models: "ri,mi,vi,zi,ai,ii,li", ram: 640, flash: 2048 },
      ],
    },
  },
  u0: { arch: ["m0"] },
  c0: { arch: ["m0+"] },
  g0: { arch: ["m0+"] },
  g4: {
    arch: ["m4f"],
    cmsis_repo_version: "v1.2.5",
    cpu_flags: "-mcpu=cortex-m4 -mthumb -mfloat-abi=hard -mfpu=fpv4-sp-d16",
    uart: "USART3",
    leds: "B0,B7,B13",
    manuals: {
      "31,41,91,a1,73,83,74,84": "rm0440-stm32g4-series-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    families: {
      31: [
        { models: "k6,c6,r6,m6,v6", ram: 32, flash: 32 },
        { models: "k8,c8,r8,m8,v8", ram: 32, flash: 64 },
        { models: "kb,cb,rb,mb,vb", ram: 32, flash: 128 },
      ],
      41: [{ models: "kb,cb,rb,mb,vb", ram: 32, flash: 128 }],
      91: [
        { models: "kc,cc,rc,mc,vc", ram: 112, flash: 256 },
        { models: "ke,ce,re,me,ve", ram: 112, flash: 512 },
      ],
      a1: [{ models: "ke,ce,re,me,ve", ram: 112, flash: 512 }],
      73: [
        { models: "cb,rb,mb,vb,pb,qb", ram: 128, flash: 128 },
        { models: "cc,rc,mc,vc,pc,qc", ram: 128, flash: 256 },
        { models: "ce,re,me,ve,pe,qe", ram: 128, flash: 512 },
      ],
      83: [{ models: "ce,re,me,ve,pe,qe", ram: 128, flash: 512 }],
      74: [
        { models: "cb,rb,mb,vb,pb,qb", ram: 128, flash: 128 },
        { models: "cc,rc,mc,vc,pc,qc", ram: 128, flash: 256 },
        { models: "ce,re,me,ve,pe,qe", ram: 128, flash: 512 },
      ],
      84: [{ models: "ce,re,me,ve,pe,qe", ram: 128, flash: 512 }],
    },
  },
  l0: { arch: ["m0+"] },
  l1: { arch: ["m3"] },
  l4: {
    arch: ["m4f"],
    cmsis_repo_version: "v1.7.5",
    cpu_flags: "-mcpu=cortex-m4 -mthumb -mfloat-abi=hard -mfpu=fpv4-sp-d16 --target=thumbv7em-none-eabihf",
    uart: "USART2",
    uart_pins: "A2,A3", // TX, RX
    leds: "A5",
    manuals: {
      "12,22,31,32,33,42,43,51,52,62": "rm0394-stm32l41xxx42xxx43xxx44xxx45xxx46xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "75,76,85,86,96,a6": "rm0351-stm32l47xxx-stm32l48xxx-stm32l49xxx-and-stm32l4axxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    // ram is what follows 0x20000000 without gaps. 47, 48, 49 and 4a have another
    // 32 or 64 KB at 0x10000000
    families: {
      12: [
        { models: "k8,t8,c8,r8", ram: 40, flash: 64 },
        { models: "kb,tb,cb,rb", ram: 40, flash: 128 },
      ],
      22: [{ models: "kb,tb,cb,rb", ram: 40, flash: 128 }],
      31: [
        { models: "kb,cb,rb", ram: 64, flash: 128 },
        { models: "kc,cc,rc,vc", ram: 64, flash: 256 },
      ],
      32: [
        { models: "kb", ram: 64, flash: 128 },
        { models: "kc", ram: 64, flash: 256 },
      ],
      33: [
        { models: "cb,rb", ram: 64, flash: 128 },
        { models: "cc,rc,vc", ram: 64, flash: 256 },
      ],
      42: [{ models: "kc", ram: 64, flash: 256 }],
      43: [{ models: "cc,rc,vc", ram: 64, flash: 256 }],
      51: [
        { models: "cc,rc,vc", ram: 160, flash: 256 },
        { models: "ce,re,ve", ram: 160, flash: 512 },
      ],
      52: [
        { models: "cc,rc,vc", ram: 160, flash: 256 },
        { models: "ce,re,ve", ram: 160, flash: 512 },
      ],
      62: [{ models: "ce,re,ve", ram: 160, flash: 512 }],
      71: [
        { models: "re,ve,qe,ze", ram: 96, flash: 512 },
        { models: "rg,vg,qg,zg", ram: 96, flash: 1024 },
      ],
      75: [
        { models: "rc,vc", ram: 96, flash: 256 },
        { models: "re,ve", ram: 96, flash: 512 },
        { models: "rg,vg", ram: 96, flash: 1024 },
      ],
      76: [
        { models: "rc,vc", ram: 96, flash: 256 },
        { models: "re,je,me,ve,qe,ze", ram: 96, flash: 512 },
        { models: "rg,jg,mg,vg,qg,zg", ram: 96, flash: 1024 },
      ],
      85: [
        { models: "jc", ram: 96, flash: 256 },
        { models: "je", ram: 96, flash: 512 },
      ],
      86: [{ models: "rg,jg,vg,qg,zg", ram: 96, flash: 1024 }],
      96: [
        { models: "re,ve,qe,ze,ae", ram: 256, flash: 512 },
        { models: "rg,vg,wg,qg,zg,ag", ram: 256, flash: 1024 },
      ],
      a6: [{ models: "rg,vg,qg,zg,ag", ram: 256, flash: 1024 }],
    },
  },
  l4plus: { arch: ["m4f"] },
  l5: { arch: ["m33f"] },
  u0: { arch: ["m0+"] },
  u5: { arch: ["m33f"] },
  wl: { arch: ["m0+", "m4"] },
  wb: { arch: ["m0"] },
  wb0: { arch: ["m0+", "m4f"] },
  wba: { arch: ["m33f"] },
  n6: { arch: ["m55f"] },
};

// Convert pin name to the C macro: "B14" -> "PIN('B', 14)"
const pin = (name) => `PIN('${name[0]}', ${name.slice(1)})`;

function makeDefinitions(m) {
  const lines = [];
  if (m.uart) lines.push(`#define DEBUG_UART ${m.uart}`);
  if (m.uart_pins) {
    const [tx, rx] = m.uart_pins.split(',');
    lines.push(`#define UART_TX_PIN ${pin(tx)}`, `#define UART_RX_PIN ${pin(rx)}`);
  }
  if (m.leds) lines.push(...m.leds.split(',')
    .map((led, i) => `#define LED${i+1}_PIN ${pin(led)}`));
  // console.log(m, lines);
  return lines.join('\n');
};

export function getMicroList() {
  const result = [];
  for (const [seriesName, series] of Object.entries(Micros)) {
    for (const [familyName, family] of Object.entries(series.families ?? {})) {
      for (const variant of family) {
        const mcus = variant.models.split(',').map(
          (m) => `stm32${seriesName}${familyName}${m}`,
        );
        result.push(...mcus);
      }
    }
  }
  return result;
}

export function getMicro(name, board) {
  const b = Boards.filter(x => x.name === board)?.[0] ?? {};
  const x = name.match(/^stm32(..)(..)(..)/) || [];
  const s = Micros[x[1]];
  const f = s?.families?.[x[2]];
  const m = f?.find((a) => a.models.split(',').includes(x[3]));
  if (!m) return null;
  const manual = Object.entries(s.manuals ?? {}).find(([key]) => key.split(",").includes(x[2]))?.[1];
  return {
    name,
    series: x[1],
    family: x[2],
    model: x[3],
    cmsis_repo_version: s.cmsis_repo_version,
    cpu_flags: s.cpu_flags,
    ram: m.ram,
    flash: m.flash,
    manual: manual && `${MANUALS_URL}/${manual}`,
    leds: b.leds ?? s.leds,
    uart: b.uart ?? s.uart,
    uart_pins: b.uart_pins ?? s.uart_pins,
  };
}

function expandSubstitutions(text, micro, board) {
  const m = getMicro(micro, board);
  if (!m) return text;
  const substitutions = {
    MCU_FAMILY: m.family,
    MCU_SERIES: m.series,
    MCU_CFLAGS: m.cpu_flags,
    MCU_FLASH_SIZE: m.flash,
    MCU_RAM_SIZE: m.ram,
    MCU_CMSIS_REPO_VERSION: m.cmsis_repo_version,
    MCU_MAIN_DEFINES: makeDefinitions(m),
  };
  for (const [key, value] of Object.entries(substitutions)) {
    text = text.replace(new RegExp(`\\$\\{${key}\\}`, "g"), value);
  }
  return text;
}

const fetchFile = (name, micro, board) =>
  fetch(`files/${name}`)
    .then((x) => x.text())
    .then((text) => expandSubstitutions(text, micro, board));

export function generateProjectFiles(micro, board) {
  // console.log(1, micro, board);
  const m = getMicro(micro);
  if (!m) return Promise.resolve({});
  const FILES = [
    "Makefile",
    // `${m.series}/main.h`,
    "main.c",
    `${m.series}/hal.h`,
    "hal.c",
    "link.ld",
  ];
  const basename = (name) => name.replace(/^.+\//g, "");
  const files = {};
  for (const name of FILES) files[basename(name)] = "";
  return Promise.all(
    FILES.map((name) =>
      fetchFile(name, micro, board).then((text) => (files[basename(name)] = text)),
    ),
  ).then(() => files);
}
