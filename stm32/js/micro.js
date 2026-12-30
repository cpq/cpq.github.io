// manual: file name of the user manual of the board, see DOCS_URL
export const Boards = [
  { name: "Nucleo-C5A3ZG", micro: "stm32c5a3zg", leds: "A5,G1,G2",
    manual: "um3616-stm32c5-nucleo144-board-mb2310-stmicroelectronics.pdf" },
  { name: "Nucleo-F429ZI", micro: "stm32f429zi",
    manual: "um1974-stm32-nucleo144-boards-mb1137-stmicroelectronics.pdf" },
  { name: "Nucleo-F756ZG", micro: "stm32f756zg",
    manual: "um1974-stm32-nucleo144-boards-mb1137-stmicroelectronics.pdf" },
  { name: "Nucleo-G431KB", micro: "stm32g431kb", leds: "B8",
    manual: "um2397-stm32g4-nucleo32-board-mb1430-stmicroelectronics.pdf" },
  { name: "Nucleo-H563ZI", micro: "stm32h563zi", leds: "B0,F4,G4",
    manual: "um3115-stm32h5-nucleo144-board-mb1404-stmicroelectronics.pdf" },
  { name: "Nucleo-H5E5ZJ", micro: "stm32h5e5zj", leds: "A3,F0,E5",
    manual: "um3601-stm32h5-nucleo144-board-mb2129-stmicroelectronics.pdf" },
  { name: "Nucleo-H723ZG", micro: "stm32h723zg", leds: "B0,E1,B14",
    manual: "um2407-stm32h7-nucleo144-boards-mb1364-stmicroelectronics.pdf" },
  { name: "Nucleo-H743ZI", micro: "stm32h743zi", leds: "B0,E1,B14",
    manual: "um2407-stm32h7-nucleo144-boards-mb1364-stmicroelectronics.pdf" },
  { name: "Nucleo-H755ZI-Q", micro: "stm32h755zi", leds: "B0,E1,B14",
    manual: "um2408-stm32h7-nucleo144-boards-mb1363-stmicroelectronics.pdf" },
  { name: "Nucleo-L432KC", micro: "stm32l432kc", leds: "B3", uart_pins: "A2,A15",
    manual: "um1956-stm32-nucleo32-boards-mb1180-stmicroelectronics.pdf" },
  { name: "Nucleo-N657X0-Q", micro: "stm32n657x0",
    manual: "um3417-stm32n6-nucleo144-board-mb1940-stmicroelectronics.pdf" },
];

// Documents of ST. User manuals describe boards, see Boards. Reference manuals describe registers.
// Micros has their file names, by MCU family. Datasheets describe pins and their alternate functions.
// They are named after the MCU. In Micros, datasheet is set for MCUs that have another one, it is
// null if ST has none
const DOCS_URL = "https://www.st.com/resource/en";

// ram and flash of an MCU are either a size in KB, or a list of regions with lengths in KB.
// Data, heap and stack go to the first RAM region. Others get a section in link.ld each,
// for variables with __attribute__((section(".dtcm"))), where .dtcm is the region name.
// eth is set for MCUs with Ethernet: the RAM region for .eth_ram, for Ethernet DMA

// DMA and Ethernet can't use ccm
const makeF4Ram = (ram) => [
  { name: "ram", origin: 0x20000000, length: ram },
  { name: "ccm", origin: 0x10000000, length: 64 },
];
// Serial port and LED of Nucleo-64 boards. Used for F4 chips without Ethernet, as not all
// of them have USART3
const NUCLEO64 = { uart: "USART2", uart_pins: "A2,A3", leds: "A5" };

// DMA1, DMA2 and Ethernet can't use dtcm. sram needs its clock enabled before use
const makeH7Ram = (axi, sram) => [
  { name: "axi", origin: 0x24000000, length: axi },
  { name: "dtcm", origin: 0x20000000, length: 128 },
  { name: "sram", origin: 0x30000000, length: sram },
];
const H72_RAM = makeH7Ram(320, 32);
const H742_RAM = makeH7Ram(384, 48);
const H74_RAM = makeH7Ram(512, 288);
const H7AB_RAM = makeH7Ram(1024, 128);

// Two flash banks. Chips with 1 MB have a gap between them. Dual core chips start
// the M4 core from the second one, so firmware for the M7 core must not go there
const makeH7Flash = (length) => [
  { name: "flash", origin: 0x08000000, length },
  { name: "flash2", origin: 0x08100000, length },
];
const H7_FLASH_1MB = makeH7Flash(512);
const H7_FLASH_DUAL_CORE = makeH7Flash(1024);

const L47_RAM = [
  { name: "sram1", origin: 0x20000000, length: 96 },
  { name: "sram2", origin: 0x10000000, length: 32 },
];
const L49_RAM = [
  { name: "sram1", origin: 0x20000000, length: 256 },
  { name: "sram2", origin: 0x10000000, length: 64 },
];

// No internal flash. The boot ROM copies the firmware from the external one to RAM, to this
// address, see n6.js. The size is what ST's linker script for such firmware has
const N6_FLASH = [{ name: "code", origin: 0x34180400, length: 255 }];
const N6_RAM = [{ name: "ram", origin: 0x34000000, length: 1536 }];

// clocks: CPU speed and frequency inside of the PLL (vco) that hal.h sets, in MHz, by MCU family.
// They are the maximum for that hal.h, and go in the same order as in it. See clocks.js

const Micros = {
  f4: {
    clocks: {
      "27,29,37,39,46,69,79": { speed: 180, vco: 360 },
      "05,07,15,17": { speed: 168, vco: 336 },
      "10,11,12,13,23": { speed: 100, vco: 400 },
      "01": { speed: 84, vco: 336 },
    },
    cmsis_repo_version: "v2.6.11",
    cpu_flags: "-mcpu=cortex-m4 -mthumb -mfloat-abi=hard -mfpu=fpv4-sp-d16 --target=thumbv7em-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0,B7,B14",
    manuals: {
      "01": "rm0368-stm32f401xbc-and-stm32f401xde-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "05,07,15,17,27,29,37,39": "rm0090-stm32f405415-stm32f407417-stm32f427437-and-stm32f429439-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "10": "rm0401-stm32f410-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "11": "rm0383-stm32f411xce-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "12": "rm0402-stm32f412-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "13,23": "rm0430-stm32f413423-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "46": "rm0390-stm32f446xx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "69,79": "rm0386-stm32f469xx-and-stm32f479xx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    // "?" in the device is the package letter: stm32f412zg -> stm32f412zx
    chips: [
      { families: "01", models: "cb,rb,vb", ram: 64, flash: 128, device: "stm32f401xc", ...NUCLEO64 },
      { families: "01", models: "cc,rc,vc", ram: 64, flash: 256, device: "stm32f401xc", ...NUCLEO64 },
      { families: "01", models: "cd,rd,vd", ram: 96, flash: 384, device: "stm32f401xe", ...NUCLEO64 },
      { families: "01", models: "ce,re,ve", ram: 96, flash: 512, device: "stm32f401xe", ...NUCLEO64 },
      { families: "05", models: "oe", ram: makeF4Ram(128), flash: 512, ...NUCLEO64 },
      { families: "05,15", models: "og,rg,vg,zg", ram: makeF4Ram(128), flash: 1024, ...NUCLEO64 },
      { families: "07,17", models: "ie,ve,ze", ram: makeF4Ram(128), flash: 512, eth: "ram" },
      { families: "07,17", models: "ig,vg,zg", ram: makeF4Ram(128), flash: 1024, eth: "ram" },
      { families: "10", models: "c8,r8,t8", ram: 32, flash: 64, device: "stm32f410?x", ...NUCLEO64 },
      { families: "10", models: "cb,rb,tb", ram: 32, flash: 128, device: "stm32f410?x", ...NUCLEO64 },
      { families: "11", models: "cc,rc,vc", ram: 128, flash: 256, device: "stm32f411xe", ...NUCLEO64 },
      { families: "11", models: "ce,re,ve", ram: 128, flash: 512, device: "stm32f411xe", ...NUCLEO64 },
      { families: "12", models: "ce,re,ve,ze", ram: 256, flash: 512, device: "stm32f412?x", ...NUCLEO64 },
      { families: "12", models: "cg,rg,vg,zg", ram: 256, flash: 1024, device: "stm32f412?x", ...NUCLEO64 },
      { families: "13", models: "cg,mg,rg,vg,zg", ram: 320, flash: 1024, ...NUCLEO64 },
      { families: "13,23", models: "ch,mh,rh,vh,zh", ram: 320, flash: 1536, ...NUCLEO64 },
      { families: "27,29", models: "ag", ram: makeF4Ram(192), flash: 1024, eth: "ram" },
      { families: "27,29,37,39", models: "ig,vg,zg", ram: makeF4Ram(192), flash: 1024, eth: "ram" },
      { families: "27,29,37,39", models: "ai,ii,vi,zi", ram: makeF4Ram(192), flash: 2048, eth: "ram" },
      { families: "29", models: "be,ie,ne,ve,ze", ram: makeF4Ram(192), flash: 512, eth: "ram" },
      { families: "29,39", models: "bg,ng", ram: makeF4Ram(192), flash: 1024, eth: "ram" },
      { families: "29,39", models: "bi,ni", ram: makeF4Ram(192), flash: 2048, eth: "ram" },
      { families: "46", models: "mc,rc,vc,zc", ram: 128, flash: 256, ...NUCLEO64 },
      { families: "46", models: "me,re,ve,ze", ram: 128, flash: 512, ...NUCLEO64 },
      { families: "69", models: "ae,ve,ze", ram: makeF4Ram(320), flash: 512, ...NUCLEO64 },
      { families: "69", models: "be,ie,ne", ram: makeF4Ram(320), flash: 512, eth: "ram" },
      { families: "69,79", models: "ag,vg,zg", ram: makeF4Ram(320), flash: 1024, ...NUCLEO64 },
      { families: "69,79", models: "bg,ig,ng", ram: makeF4Ram(320), flash: 1024, eth: "ram" },
      { families: "69,79", models: "ai,vi,zi", ram: makeF4Ram(320), flash: 2048, ...NUCLEO64 },
      { families: "69,79", models: "bi,ii,ni", ram: makeF4Ram(320), flash: 2048, eth: "ram" },
    ],
  },
  f7: {
    clocks: { "22,23,30,32,33,45,46,50,56,65,67,68,69,77,78,79": { speed: 216, vco: 432 } },
    cmsis_repo_version: "v1.2.10",
    cpu_flags: "-mcpu=cortex-m7 -mfloat-abi=hard -mfpu=fpv5-sp-d16 --target=thumbv7em-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0,B7,B14",
    manuals: {
      "45,46,50,56": "rm0385-stm32f75xxx-and-stm32f74xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "22,23,30,32,33": "rm0431-stm32f72xxx-and-stm32f73xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "65,67,68,69,77,78,79": "rm0410-stm32f76xxx-and-stm32f77xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    chips: [
      { families: "22,32", models: "re,ve,ze,ie", ram: 256, flash: 512 },
      { families: "22", models: "rc,vc,zc,ic", ram: 256, flash: 256 },
      { families: "23,33", models: "ve,ze,ie", ram: 256, flash: 512 },
      { families: "23", models: "re", ram: 256, flash: 512 },
      { families: "23", models: "rc,vc,zc,ic", ram: 256, flash: 256 },
      { families: "30", models: "r8,v8,z8,i8", ram: 256, flash: 64 },
      { families: "45", models: "ve,ze,ie", ram: 320, flash: 512, eth: "ram" },
      { families: "45", models: "vg,zg,ig", ram: 320, flash: 1024, eth: "ram" },
      { families: "46", models: "ve,ze,ie,be,ne", ram: 320, flash: 512, eth: "ram" },
      { families: "46,56", models: "vg,zg,ig,bg,ng", ram: 320, flash: 1024, eth: "ram" },
      { families: "50", models: "v8,z8,n8", ram: 320, flash: 64, eth: "ram" },
      { families: "65,67", models: "vg,zg,ig,bg,ng", ram: 512, flash: 1024, eth: "ram" },
      { families: "65,67,77", models: "vi,zi,ii,bi,ni", ram: 512, flash: 2048, eth: "ram" },
      { families: "69", models: "ig,bg,ng", ram: 512, flash: 1024, eth: "ram" },
      { families: "69,79", models: "ii,bi,ni", ram: 512, flash: 2048, eth: "ram" },
      { families: "69", models: "ag", ram: 512, flash: 1024, datasheet: "stm32f769ai" },
      { families: "69,79", models: "ai", ram: 512, flash: 2048 },
      { families: "68", models: "ai", ram: 512, flash: 2048, device: "stm32f769xx", datasheet: "stm32f769ai" },
      { families: "78", models: "ai", ram: 512, flash: 2048, device: "stm32f779xx" },
    ],
  },
  h7: {
    clocks: {
      "a3,b0,b3": { speed: 280, vco: 560 },
      "42,43,45,47,50,53,55,57": { speed: 400, vco: 800 },
      "23,25,30,33,35": { speed: 450, vco: 450 },
    },
    cmsis_repo_version: "v1.10.6",
    cpu_flags: "-mcpu=cortex-m7 -mthumb -mfloat-abi=hard -mfpu=fpv5-d16 --target=thumbv7em-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0",
    eth: "sram",
    manuals: {
      "23,25,30,33,35": "rm0468-stm32h723733-stm32h725735-and-stm32h730-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "42,43,50,53": "rm0433-stm32h742-stm32h743753-and-stm32h750-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "a3,b0,b3": "rm0455-stm32h7a37b3-and-stm32h7b0-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "45,47,55,57": "rm0399-stm32h745755-and-stm32h747757-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    // device is set if CMSIS files are not named after the family. Q is for chips with SMPS.
    // a3, b0 and b3 have packages with and without it: STM32H7A3ZIT6Q and STM32H7A3ZIT6
    chips: [
      { families: "23", models: "ve,ze", ram: H72_RAM, flash: 512 },
      { families: "23,33", models: "vg,zg", ram: H72_RAM, flash: 1024 },
      { families: "25", models: "ae,ie,re,ve,ze", ram: H72_RAM, flash: 512 },
      { families: "25,35", models: "ag,ig,rg,vg,zg", ram: H72_RAM, flash: 1024 },
      { families: "30", models: "vb,zb", ram: H72_RAM, flash: 128 },
      { families: "30", models: "ab,ib", ram: H72_RAM, flash: 128, device: "stm32h730xxq" },
      { families: "42", models: "ag,bg,ig,vg,xg,zg", ram: H742_RAM, flash: H7_FLASH_1MB },
      { families: "42", models: "ai,bi,ii,vi,xi,zi", ram: H742_RAM, flash: 2048 },
      { families: "43", models: "ag,bg,ig,vg,xg,zg", ram: H74_RAM, flash: H7_FLASH_1MB },
      { families: "43,53", models: "ai,bi,ii,vi,xi,zi", ram: H74_RAM, flash: 2048 },
      { families: "45", models: "bg,ig,xg,zg", ram: H74_RAM, flash: H7_FLASH_1MB, device: "stm32h745xg" },
      { families: "45,55", models: "bi,ii,xi,zi", ram: H74_RAM, flash: H7_FLASH_DUAL_CORE },
      { families: "47", models: "ag,bg,ig,xg", ram: H74_RAM, flash: H7_FLASH_1MB, device: "stm32h747xg" },
      { families: "47,57", models: "ai,bi,ii,xi,zi", ram: H74_RAM, flash: H7_FLASH_DUAL_CORE },
      { families: "50", models: "ib,vb,xb,zb", ram: H74_RAM, flash: 128 },
      { families: "a3", models: "ig,ng,rg,vg,zg", ram: H7AB_RAM, flash: H7_FLASH_1MB, eth: null },
      { families: "a3,b3", models: "ii,ni,ri,vi,zi", ram: H7AB_RAM, flash: 2048, eth: null },
      { families: "a3", models: "agq,igq,lgq,vgq,zgq", ram: H7AB_RAM, flash: H7_FLASH_1MB, eth: null, device: "stm32h7a3xxq" },
      { families: "a3", models: "aiq,iiq,liq,qiq,viq,ziq", ram: H7AB_RAM, flash: 2048, eth: null, device: "stm32h7a3xxq" },
      { families: "b0", models: "ib,rb,vb,zb", ram: H7AB_RAM, flash: 128, eth: null },
      { families: "b0", models: "abq,ibq", ram: H7AB_RAM, flash: 128, eth: null, device: "stm32h7b0xxq" },
      { families: "b3", models: "aiq,iiq,liq,qiq,viq,ziq", ram: H7AB_RAM, flash: 2048, eth: null, device: "stm32h7b3xxq" },
    ],
  },
  h5: {
    clocks: { "63,e5": { speed: 250, vco: 500 } },
    cmsis_repo_version: "v1.6.0",
    cpu_flags: "-mcpu=cortex-m33 -mthumb -mfloat-abi=hard -mfpu=fpv5-sp-d16 --target=thumbv8m.main-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0",
    eth: "ram",
    manuals: {
      "63": "rm0481-stm32h563h573-and-stm32h562-armbased-32bit-mcus-stmicroelectronics.pdf",
      "e5": "rm0517-stm32h5e45f4-and-stm32h5e55f5-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    chips: [
      { families: "63", models: "rg,vg,zg,ag,ig", ram: 640, flash: 1024 },
      { families: "63", models: "ri,mi,vi,zi,ai,ii,li", ram: 640, flash: 2048 },
      { families: "e5", models: "ij,lj,vj,zj", ram: 1536, flash: 4096 },
    ],
  },
  c5: {
    clocks: { "31,32,42,51,52,62,91,93,a3": { speed: 144 }, "j1,k1,p1,q1": { speed: 192 } },
    cmsis_repo_version: "2.2.0",
    cpu_flags: "-mcpu=cortex-m33 -mthumb -mfloat-abi=hard -mfpu=fpv5-sp-d16 --target=thumbv8m.main-none-eabihf",
    uart: "USART2",
    uart_pins: "A2,A3", // TX, RX
    leds: "A5",
    manuals: {
      "31,32,42,51,52,62,91,93,a3": "rm0522-stm32c5-series-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    chips: [
      { families: "31,32", models: "cb,eb,fb,kb,rb", ram: 64, flash: 128 },
      { families: "31,32,42", models: "cc,ec,fc,kc,rc", ram: 64, flash: 256 },
      { families: "51,52", models: "cc,kc,mc,rc,vc", ram: 128, flash: 256 },
      { families: "51,52,62", models: "ce,ke,me,re,ve", ram: 128, flash: 512 },
      { families: "91", models: "ce,ke,me,re,ve,ze", ram: 256, flash: 512 },
      { families: "91", models: "cg,kg,mg,rg,vg,zg", ram: 256, flash: 1024 },
      { families: "93", models: "ce,ke,me,re,ve,ze", ram: 256, flash: 512, eth: "ram" },
      { families: "93,a3", models: "cg,kg,mg,rg,vg,zg", ram: 256, flash: 1024, eth: "ram" },
      { families: "j1", models: "c8,k8,r8", ram: 60, flash: 64, datasheet: null },
      { families: "j1", models: "cb,kb,rb", ram: 60, flash: 128, datasheet: null },
      { families: "j1,k1", models: "cc,kc,rc", ram: 60, flash: 256, datasheet: null },
      { families: "p1", models: "cc,kc,mc,rc,vc,zc", ram: 128, flash: 256, datasheet: null },
      { families: "p1", models: "ce,ke,me,re,ve,ze", ram: 128, flash: 512, datasheet: null },
      { families: "p1,q1", models: "cg,kg,mg,rg,vg,zg", ram: 128, flash: 1024, datasheet: null },
    ],
  },
  g4: {
    clocks: { "31,41,91,a1,73,83,74,84": { speed: 170, vco: 340 } },
    cmsis_repo_version: "v1.2.5",
    cpu_flags: "-mcpu=cortex-m4 -mthumb -mfloat-abi=hard -mfpu=fpv4-sp-d16 --target=thumbv7em-none-eabihf",
    uart: "USART2",
    uart_pins: "A2,A3", // TX, RX
    leds: "A5",
    manuals: {
      "31,41,91,a1,73,83,74,84": "rm0440-stm32g4-series-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    chips: [
      { families: "31", models: "k6,c6,r6,m6,v6", ram: 32, flash: 32 },
      { families: "31", models: "k8,c8,r8,m8,v8", ram: 32, flash: 64 },
      { families: "31,41", models: "kb,cb,rb,mb,vb", ram: 32, flash: 128 },
      { families: "91", models: "kc,cc,rc,mc,vc", ram: 112, flash: 256 },
      { families: "91,a1", models: "ke,ce,re,me,ve", ram: 112, flash: 512 },
      { families: "73,74", models: "cb,rb,mb,vb,pb,qb", ram: 128, flash: 128 },
      { families: "73,74", models: "cc,rc,mc,vc,pc,qc", ram: 128, flash: 256 },
      { families: "73,83,74,84", models: "ce,re,me,ve,pe,qe", ram: 128, flash: 512 },
    ],
  },
  l4: {
    clocks: { "12,22,31,32,33,42,43,51,52,62,71,75,76,85,86,96,a6": { speed: 80, vco: 160 } },
    cmsis_repo_version: "v1.7.5",
    cpu_flags: "-mcpu=cortex-m4 -mthumb -mfloat-abi=hard -mfpu=fpv4-sp-d16 --target=thumbv7em-none-eabihf",
    uart: "USART2",
    uart_pins: "A2,A3", // TX, RX
    leds: "A5",
    manuals: {
      "12,22,31,32,33,42,43,51,52,62": "rm0394-stm32l41xxx42xxx43xxx44xxx45xxx46xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "75,76,85,86,96,a6": "rm0351-stm32l47xxx-stm32l48xxx-stm32l49xxx-and-stm32l4axxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    chips: [
      { families: "12", models: "k8,t8,c8,r8", ram: 40, flash: 64 },
      { families: "12,22", models: "kb,tb,cb,rb", ram: 40, flash: 128 },
      { families: "31", models: "kb,cb,rb", ram: 64, flash: 128 },
      { families: "31", models: "kc,cc,rc,vc", ram: 64, flash: 256 },
      { families: "32", models: "kb", ram: 64, flash: 128 },
      { families: "32,42", models: "kc", ram: 64, flash: 256 },
      { families: "33", models: "cb,rb", ram: 64, flash: 128 },
      { families: "33,43", models: "cc,rc,vc", ram: 64, flash: 256 },
      { families: "51,52", models: "cc,rc,vc", ram: 160, flash: 256 },
      { families: "51,52,62", models: "ce,re,ve", ram: 160, flash: 512 },
      { families: "71", models: "re,ve,qe,ze", ram: L47_RAM, flash: 512 },
      { families: "71", models: "rg,vg,qg,zg", ram: L47_RAM, flash: 1024 },
      { families: "75,76", models: "rc,vc", ram: L47_RAM, flash: 256 },
      { families: "75", models: "re,ve", ram: L47_RAM, flash: 512 },
      { families: "75", models: "rg,vg", ram: L47_RAM, flash: 1024 },
      { families: "76", models: "re,je,me,ve,qe,ze", ram: L47_RAM, flash: 512 },
      { families: "76", models: "rg,jg,mg,vg,qg,zg", ram: L47_RAM, flash: 1024 },
      { families: "85", models: "jc", ram: L47_RAM, flash: 256, datasheet: null },
      { families: "85", models: "je", ram: L47_RAM, flash: 512, datasheet: null },
      { families: "86", models: "rg,jg,vg,qg,zg", ram: L47_RAM, flash: 1024 },
      { families: "96", models: "re,ve,qe,ze,ae", ram: L49_RAM, flash: 512 },
      { families: "96", models: "rg,vg,wg,qg,zg,ag", ram: L49_RAM, flash: 1024 },
      { families: "a6", models: "rg,vg,qg,zg,ag", ram: L49_RAM, flash: 1024 },
    ],
  },
  n6: {
    clocks: { "45,47,55,57": { speed: 600 } },
    cmsis_repo_version: "v1.3.0",
    // The firmware runs in the secure mode, -mcmse selects secure register addresses
    cpu_flags: "-mcpu=cortex-m55+nomve -mthumb -mcmse -mfloat-abi=hard -mfpu=fpv5-d16 --target=thumbv8.1m.main-none-eabihf",
    uart: "USART1",
    uart_pins: "E5,E6", // TX, RX
    leds: "G0,G8,G10",
    eth: "ram",
    manuals: {
      "47,57": "rm0486-stm32n647657xx-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    chips: [
      { families: "45,47,55,57", models: "a0,b0,i0,l0,x0,z0", ram: N6_RAM, flash: N6_FLASH },
    ],
  },
};

// Convert memory size to the list of regions: 128 -> [{ name, origin, length: 128 }]
const getRegions = (x, name, origin) => (Array.isArray(x) ? x : [{ name, origin, length: x }]);

// Make a line of the MEMORY block in link.ld
const makeRegion = (r, access) =>
  `  ${r.name}(${access}) : ORIGIN = 0x${r.origin.toString(16).padStart(8, "0")}, LENGTH = ${r.length}k`;

// Make a section in link.ld for an additional RAM region
const makeSection = ({ name }) => `
  /* For variables with __attribute__((section(".${name}"))). Not initialised at startup */
  .${name} (NOLOAD) : { *(.${name} .${name}.*) } > ${name}`;

// Make a section in link.ld for Ethernet buffers and descriptors. It must go before .bss,
// because the heap starts after .bss, and can be in the same region
const makeEthSection = (region) => `
  /* Place .eth_ram into the ETH DMA accessible region */
  .eth_ram (NOLOAD) : { *(.eth_ram .eth_ram*) } > ${region}`;

// Startup code of C5 is in C. It uses these tables to initialise .data and .bss
const C5_STARTUP_TABLES = `

  .copy.table : ALIGN(4) {
    __copy_table_start__ = .;
    LONG(LOADADDR(.data)) LONG(ADDR(.data)) LONG((SIZEOF(.data) + 3) / 4)
    __copy_table_end__ = .;
  } > flash
  .zero.table : ALIGN(4) {
    __zero_table_start__ = .;
    LONG(ADDR(.bss)) LONG((SIZEOF(.bss) + 3) / 4)
    __zero_table_end__ = .;
  } > flash
  __StackTop = _estack;
  __StackLimit = _sstack;`;

// Commands of the "flash" target in the Makefile
const FLASH_COMMANDS = "\tSTM32_Programmer_CLI -c port=swd -e all -w firmware.elf -hardRst";
const N6_FLASH_COMMANDS = `\
\trm -f firmware.signed.bin
\tSTM32_SigningTool_CLI -s -nk -of 0x80000000 -t fsbl -hv 2.3 -align -bin $< -o firmware.signed.bin
\tSTM32_Programmer_CLI -c port=swd mode=HOTPLUG -el $(LOADER) -d firmware.signed.bin 0x70000000 -hardRst

# From the ExternalLoader directory of STM32CubeProgrammer
LOADER ?= MX25UM51245G_STM32N6570-NUCLEO.stldr`;

// Convert pin name to the C macro: "B14" -> "PIN('B', 14)". Leave names of macros alone
export const makePin = (name) => name.replace(/^([A-Z])(\d+)$/, "PIN('$1', $2)");

// Make macros for main.c: the serial port of the debug console, and the LEDs
function makeDefinitions({ uart, uart_pins, leds }) {
  const [tx, rx] = uart_pins.split(",");
  return [
    `#define DEBUG_UART ${uart}`,
    `#define UART_TX_PIN ${makePin(tx)}`,
    `#define UART_RX_PIN ${makePin(rx)}`,
    ...leds.split(",").map((led, i) => `#define LED${i + 1}_PIN ${makePin(led)}`),
  ].join("\n");
}

// Return C code that sets up a pin. func: "input", "output", "analog", or a signal with the number
// of the alternate function, like "USART3_TX:7"
export function makePinCall({ series }, pin, func) {
  if (func === "input" || func === "output") return `  hal_gpio_${func}(${makePin(pin)});\n`;
  const [signal, number] = func.split(":");
  const mode = number ? "AF" : "ANALOG";
  const [type, pull] = /I2C\d+_(SDA|SCL)$/.test(signal) ? ["OPEN_DRAIN", "UP"] : ["PUSH_PULL", "NONE"];
  const speed = !/^ETH/.test(signal) ? "HIGH" : series === "n6" ? "VERY_HIGH" : "INSANE";
  return `  hal_gpio_init(${makePin(pin)}, HAL_GPIO_MODE_${mode}, HAL_GPIO_OTYPE_${type},
                HAL_GPIO_SPEED_${speed}, HAL_GPIO_PULL_${pull}, ${number ?? 0});${number ? `  // ${signal}` : ""}\n`;
}

// Return names of all supported MCUs
export const getMicroList = () =>
  Object.entries(Micros).flatMap(([series, { chips }]) =>
    chips
      .flatMap(({ families, models }) =>
        families.split(",").flatMap((f) => models.split(",").map((m) => [f, `stm32${series}${f}${m}`])))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, name]) => name));

// Return all we know about the MCU, or null if it is not supported. board: its name, optional
export function getMicro(name, board) {
  const b = Boards.find((x) => x.name === board) ?? {};
  const [, series, family, model] = name.match(/^stm32(..)(..)(..)/) ?? [];
  const s = Micros[series];
  const has = (list, x) => list.split(",").includes(x);
  const find = (x) => s?.chips.find((c) => has(c.families, family) && has(c.models, x));
  const c = (name.endsWith("q") && find(`${model}q`)) || find(model);
  if (!c) return null;
  const { eth, leds, uart, uart_pins } = { ...s, ...c, ...b };
  const { datasheet = `stm32${series}${family}${model}` } = c;
  const manual = Object.entries(s.manuals).find(([families]) => has(families, family))?.[1];
  const clocks = Object.entries(s.clocks).map(([families, x], index) => ({ ...x, families, index }));
  const docs = [
    ["Board manual", "user_manual", b.manual],
    ["Reference manual", "reference_manual", manual],
    ["Datasheet, pin functions", "datasheet", datasheet && `${datasheet}.pdf`],
  ];
  return {
    name, series, family, model,
    device: c.device?.replace("?", model[0]) ?? `stm32${series}${family}xx`,
    cmsis_repo: series === "c5" ? "stm32c5xx-dfp" : `cmsis-device-${series}`,
    cmsis_repo_version: s.cmsis_repo_version,
    cpu_flags: s.cpu_flags,
    ram: getRegions(c.ram, "ram", 0x20000000),
    flash: getRegions(c.flash, "flash", 0x08000000),
    docs: docs.filter(([, , file]) => file).map(([title, folder, file]) => ({
      title,
      name: file.match(/^[ru]m\d+/)?.[0].toUpperCase() ?? file, // "RM0433", or "stm32h743zi.pdf"
      url: `${DOCS_URL}/${folder}/${file}`,
    })),
    clock: clocks.find((x) => has(x.families, family)), // { speed, vco, index }
    eth, leds, uart, uart_pins,
  };
}

// Replace ${NAME} in a project file. m: see getMicro()
function expandSubstitutions(text, m) {
  const isC5 = m.series === "c5";
  const substitutions = {
    MCU_FAMILY: m.family,
    MCU_SERIES: m.series,
    MCU_DEVICE: m.device,
    MCU_CFLAGS: m.cpu_flags,
    MCU_MEMORY: [
      ...m.flash.map((r) => makeRegion(r, "rx")),
      ...m.ram.map((r) => makeRegion(r, "rwx")),
    ].join("\n"),
    MCU_FLASH: m.flash[0].name,
    MCU_RAM: m.ram[0].name,
    MCU_ETH_SECTION: m.eth ? "\n" + makeEthSection(m.eth) : "",
    MCU_RAM_SECTIONS: m.ram.slice(1).map((r) => "\n" + makeSection(r)).join(""),
    MCU_STARTUP_TABLES: isC5 ? C5_STARTUP_TABLES : "",
    MCU_STARTUP: isC5 ? `Source/startup_${m.device}.c` : `Source/Templates/gcc/startup_${m.device}.s`,
    MCU_CMSIS_REPO: m.cmsis_repo,
    MCU_CMSIS_REPO_VERSION: m.cmsis_repo_version,
    MCU_MAIN_DEFINES: makeDefinitions(m),
    MCU_FLASH_COMMANDS: m.series === "n6" ? N6_FLASH_COMMANDS : FLASH_COMMANDS,
  };
  return text.replace(/\$\{(MCU_\w+)\}/g, (all, name) => substitutions[name] ?? all);
}

// Return files of a new project: { name: text }
export async function generateProjectFiles(micro, board) {
  const m = getMicro(micro, board);
  if (!m) return {};
  const names = ["Makefile", "main.c", `${m.series}/hal.h`, "hal.c", "link.ld"];
  const load = async (name) => {
    const text = await (await fetch(`files/${name}`)).text();
    return [name.split("/").at(-1), expandSubstitutions(text, m)];
  };
  return Object.fromEntries(await Promise.all(names.map(load)));
}
