export const Boards = [
  { name: "Nucleo-F756ZG", micro: "stm32f756zg" },
  { name: "Nucleo-H723ZG", micro: "stm32h723zg", leds: "B0,E1,B14" },
  { name: "Nucleo-H743ZI", micro: "stm32h743zi", leds: "B0,E1,B14" },
  { name: "Nucleo-H755ZI-Q", micro: "stm32h755zi", leds: "B0,E1,B14" },
  { name: "Nucleo-H563ZI", micro: "stm32h563zi", leds: "B0,F4,G4" },
  { name: "Nucleo-H5E5ZJ", micro: "stm32h5e5zj", leds: "A3,F0,E5" },
  { name: "Nucleo-L432KC", micro: "stm32l432kc", leds: "B3", uart_pins: "A2,A15" },
  { name: "Nucleo-C5A3ZG", micro: "stm32c5a3zg", leds: "A5,G1,G2" },
  { name: "Nucleo-N657X0-Q", micro: "stm32n657x0" },
];

// Reference manuals describe registers. Micros has their file names, by MCU family
const MANUALS_URL = "https://www.st.com/resource/en/reference_manual";

// ram and flash of an MCU are either a size in KB, or a list of regions with lengths in KB.
// Data, heap and stack go to the first RAM region. Others get a section in link.ld each,
// for variables with __attribute__((section(".dtcm"))), where .dtcm is the region name.
// eth is set for MCUs with Ethernet. Its region is the RAM for .eth_ram, for Ethernet DMA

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
        { models: "ve,ze,ie", ram: 320, flash: 512, eth: { region: "ram" } },
        { models: "vg,zg,ig", ram: 320, flash: 1024, eth: { region: "ram" } },
      ],
      46: [
        { models: "ve,ze,ie,be,ne", ram: 320, flash: 512, eth: { region: "ram" } },
        { models: "vg,zg,ig,bg,ng", ram: 320, flash: 1024, eth: { region: "ram" } },
      ],
      50: [{ models: "v8,z8,n8", ram: 320, flash: 64, eth: { region: "ram" } }],
      56: [{ models: "vg,zg,ig,bg,ng", ram: 320, flash: 1024, eth: { region: "ram" } }],
      65: [
        { models: "vg,zg,ig,bg,ng", ram: 512, flash: 1024, eth: { region: "ram" } },
        { models: "vi,zi,ii,bi,ni", ram: 512, flash: 2048, eth: { region: "ram" } },
      ],
      67: [
        { models: "vg,zg,ig,bg,ng", ram: 512, flash: 1024, eth: { region: "ram" } },
        { models: "vi,zi,ii,bi,ni", ram: 512, flash: 2048, eth: { region: "ram" } },
      ],
      69: [
        { models: "ig,bg,ng", ram: 512, flash: 1024, eth: { region: "ram" } },
        { models: "ii,ai,bi,ni", ram: 512, flash: 2048, eth: { region: "ram" } },
      ],
      77: [{ models: "vi,zi,ii,bi,ni", ram: 512, flash: 2048, eth: { region: "ram" } }],
      79: [{ models: "ii,ai,bi,ni", ram: 512, flash: 2048, eth: { region: "ram" } }],
    },
  },
  h7: {
    arch: ["m4f", "m7f"],
    cmsis_repo_version: "v1.10.6",
    cpu_flags: "-mcpu=cortex-m7 -mthumb -mfloat-abi=hard -mfpu=fpv5-d16 --target=thumbv7em-none-eabihf",
    uart: "USART3",
    uart_pins: "D8,D9", // TX, RX
    leds: "B0",
    eth: { region: "sram" },
    manuals: {
      "23,25,30,33,35": "rm0468-stm32h723733-stm32h725735-and-stm32h730-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "42,43,50,53": "rm0433-stm32h742-stm32h743753-and-stm32h750-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "a3,b0,b3": "rm0455-stm32h7a37b3-and-stm32h7b0-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
      "45,47,55,57": "rm0399-stm32h745755-and-stm32h747757-advanced-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    // device is set if CMSIS files are not named after the family. Q is for chips with SMPS.
    // a3, b0 and b3 have packages with and without it: STM32H7A3ZIT6Q and STM32H7A3ZIT6
    families: {
      23: [
        { models: "ve,ze", ram: H72_RAM, flash: 512 },
        { models: "vg,zg", ram: H72_RAM, flash: 1024 },
      ],
      25: [
        { models: "ae,ie,re,ve,ze", ram: H72_RAM, flash: 512 },
        { models: "ag,ig,rg,vg,zg", ram: H72_RAM, flash: 1024 },
      ],
      30: [
        { models: "vb,zb", ram: H72_RAM, flash: 128 },
        { models: "ab,ib", ram: H72_RAM, flash: 128, device: "stm32h730xxq" },
      ],
      33: [{ models: "vg,zg", ram: H72_RAM, flash: 1024 }],
      35: [{ models: "ag,ig,rg,vg,zg", ram: H72_RAM, flash: 1024 }],
      42: [
        { models: "ag,bg,ig,vg,xg,zg", ram: H742_RAM, flash: H7_FLASH_1MB },
        { models: "ai,bi,ii,vi,xi,zi", ram: H742_RAM, flash: 2048 },
      ],
      43: [
        { models: "ag,bg,ig,vg,xg,zg", ram: H74_RAM, flash: H7_FLASH_1MB },
        { models: "ai,bi,ii,vi,xi,zi", ram: H74_RAM, flash: 2048 },
      ],
      45: [
        { models: "bg,ig,xg,zg", ram: H74_RAM, flash: H7_FLASH_1MB, device: "stm32h745xg" },
        { models: "bi,ii,xi,zi", ram: H74_RAM, flash: H7_FLASH_DUAL_CORE },
      ],
      47: [
        { models: "ag,bg,ig,xg", ram: H74_RAM, flash: H7_FLASH_1MB, device: "stm32h747xg" },
        { models: "ai,bi,ii,xi,zi", ram: H74_RAM, flash: H7_FLASH_DUAL_CORE },
      ],
      50: [{ models: "ib,vb,xb,zb", ram: H74_RAM, flash: 128 }],
      53: [{ models: "ai,bi,ii,vi,xi,zi", ram: H74_RAM, flash: 2048 }],
      55: [{ models: "bi,ii,xi,zi", ram: H74_RAM, flash: H7_FLASH_DUAL_CORE }],
      57: [{ models: "ai,bi,ii,xi,zi", ram: H74_RAM, flash: H7_FLASH_DUAL_CORE }],
      a3: [
        { models: "ig,ng,rg,vg,zg", ram: H7AB_RAM, flash: H7_FLASH_1MB, eth: null },
        { models: "ii,ni,ri,vi,zi", ram: H7AB_RAM, flash: 2048, eth: null },
        { models: "agq,igq,lgq,vgq,zgq", ram: H7AB_RAM, flash: H7_FLASH_1MB, eth: null, device: "stm32h7a3xxq" },
        { models: "aiq,iiq,liq,qiq,viq,ziq", ram: H7AB_RAM, flash: 2048, eth: null, device: "stm32h7a3xxq" },
      ],
      b0: [
        { models: "ib,rb,vb,zb", ram: H7AB_RAM, flash: 128, eth: null },
        { models: "abq,ibq", ram: H7AB_RAM, flash: 128, eth: null, device: "stm32h7b0xxq" },
      ],
      b3: [
        { models: "ii,ni,ri,vi,zi", ram: H7AB_RAM, flash: 2048, eth: null },
        { models: "aiq,iiq,liq,qiq,viq,ziq", ram: H7AB_RAM, flash: 2048, eth: null, device: "stm32h7b3xxq" },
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
    eth: { region: "ram" },
    manuals: {
      "63": "rm0481-stm32h563h573-and-stm32h562-armbased-32bit-mcus-stmicroelectronics.pdf",
      "e5": "rm0517-stm32h5e45f4-and-stm32h5e55f5-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    families: {
      63: [
        { models: "rg,vg,zg,ag,ig", ram: 640, flash: 1024 },
        { models: "ri,mi,vi,zi,ai,ii,li", ram: 640, flash: 2048 },
      ],
      e5: [{ models: "ij,lj,vj,zj", ram: 1536, flash: 4096 }],
    },
  },
  u0: { arch: ["m0"] },
  c0: { arch: ["m0+"] },
  c5: {
    arch: ["m33f"],
    cmsis_repo_version: "2.2.0",
    cpu_flags: "-mcpu=cortex-m33 -mthumb -mfloat-abi=hard -mfpu=fpv5-sp-d16 --target=thumbv8m.main-none-eabihf",
    uart: "USART2",
    uart_pins: "A2,A3", // TX, RX
    leds: "A5",
    manuals: {
      "31,32,42,51,52,62,91,93,a3": "rm0522-stm32c5-series-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    families: {
      31: [
        { models: "cb,eb,fb,kb,rb", ram: 64, flash: 128 },
        { models: "cc,ec,fc,kc,rc", ram: 64, flash: 256 },
      ],
      32: [
        { models: "cb,eb,fb,kb,rb", ram: 64, flash: 128 },
        { models: "cc,ec,fc,kc,rc", ram: 64, flash: 256 },
      ],
      42: [{ models: "cc,ec,fc,kc,rc", ram: 64, flash: 256 }],
      51: [
        { models: "cc,kc,mc,rc,vc", ram: 128, flash: 256 },
        { models: "ce,ke,me,re,ve", ram: 128, flash: 512 },
      ],
      52: [
        { models: "cc,kc,mc,rc,vc", ram: 128, flash: 256 },
        { models: "ce,ke,me,re,ve", ram: 128, flash: 512 },
      ],
      62: [{ models: "ce,ke,me,re,ve", ram: 128, flash: 512 }],
      91: [
        { models: "ce,ke,me,re,ve,ze", ram: 256, flash: 512 },
        { models: "cg,kg,mg,rg,vg,zg", ram: 256, flash: 1024 },
      ],
      93: [
        { models: "ce,ke,me,re,ve,ze", ram: 256, flash: 512, eth: { region: "ram" } },
        { models: "cg,kg,mg,rg,vg,zg", ram: 256, flash: 1024, eth: { region: "ram" } },
      ],
      a3: [{ models: "cg,kg,mg,rg,vg,zg", ram: 256, flash: 1024, eth: { region: "ram" } }],
      j1: [
        { models: "c8,k8,r8", ram: 60, flash: 64 },
        { models: "cb,kb,rb", ram: 60, flash: 128 },
        { models: "cc,kc,rc", ram: 60, flash: 256 },
      ],
      k1: [{ models: "cc,kc,rc", ram: 60, flash: 256 }],
      p1: [
        { models: "cc,kc,mc,rc,vc,zc", ram: 128, flash: 256 },
        { models: "ce,ke,me,re,ve,ze", ram: 128, flash: 512 },
        { models: "cg,kg,mg,rg,vg,zg", ram: 128, flash: 1024 },
      ],
      q1: [{ models: "cg,kg,mg,rg,vg,zg", ram: 128, flash: 1024 }],
    },
  },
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
        { models: "re,ve,qe,ze", ram: L47_RAM, flash: 512 },
        { models: "rg,vg,qg,zg", ram: L47_RAM, flash: 1024 },
      ],
      75: [
        { models: "rc,vc", ram: L47_RAM, flash: 256 },
        { models: "re,ve", ram: L47_RAM, flash: 512 },
        { models: "rg,vg", ram: L47_RAM, flash: 1024 },
      ],
      76: [
        { models: "rc,vc", ram: L47_RAM, flash: 256 },
        { models: "re,je,me,ve,qe,ze", ram: L47_RAM, flash: 512 },
        { models: "rg,jg,mg,vg,qg,zg", ram: L47_RAM, flash: 1024 },
      ],
      85: [
        { models: "jc", ram: L47_RAM, flash: 256 },
        { models: "je", ram: L47_RAM, flash: 512 },
      ],
      86: [{ models: "rg,jg,vg,qg,zg", ram: L47_RAM, flash: 1024 }],
      96: [
        { models: "re,ve,qe,ze,ae", ram: L49_RAM, flash: 512 },
        { models: "rg,vg,wg,qg,zg,ag", ram: L49_RAM, flash: 1024 },
      ],
      a6: [{ models: "rg,vg,qg,zg,ag", ram: L49_RAM, flash: 1024 }],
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
  n6: {
    arch: ["m55f"],
    cmsis_repo_version: "v1.3.0",
    // The firmware runs in the secure mode, -mcmse selects secure register addresses
    cpu_flags: "-mcpu=cortex-m55+nomve -mthumb -mcmse -mfloat-abi=hard -mfpu=fpv5-d16 --target=thumbv8.1m.main-none-eabihf",
    uart: "USART1",
    uart_pins: "E5,E6", // TX, RX
    leds: "G0,G8,G10",
    eth: { region: "ram" },
    manuals: {
      "47,57": "rm0486-stm32n647657xx-armbased-32bit-mcus-stmicroelectronics.pdf",
    },
    families: {
      45: [{ models: "a0,b0,i0,l0,x0,z0", ram: N6_RAM, flash: N6_FLASH }],
      47: [{ models: "a0,b0,i0,l0,x0,z0", ram: N6_RAM, flash: N6_FLASH }],
      55: [{ models: "a0,b0,i0,l0,x0,z0", ram: N6_RAM, flash: N6_FLASH }],
      57: [{ models: "a0,b0,i0,l0,x0,z0", ram: N6_RAM, flash: N6_FLASH }],
    },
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
const makeEthSection = ({ region }) => `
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
  const findModel = (model) => f?.find((a) => a.models.split(',').includes(model));
  const m = (name.endsWith("q") && findModel(`${x[3]}q`)) || findModel(x[3]);
  if (!m) return null;
  const manual = Object.entries(s.manuals ?? {}).find(([key]) => key.split(",").includes(x[2]))?.[1];
  return {
    name,
    series: x[1],
    family: x[2],
    model: x[3],
    device: m.device ?? `stm32${x[1]}${x[2]}xx`,
    cmsis_repo_version: s.cmsis_repo_version,
    cpu_flags: s.cpu_flags,
    ram: getRegions(m.ram, "ram", 0x20000000),
    flash: getRegions(m.flash, "flash", 0x08000000),
    eth: m.eth === undefined ? s.eth : m.eth,
    manual: manual && `${MANUALS_URL}/${manual}`,
    leds: b.leds ?? s.leds,
    uart: b.uart ?? s.uart,
    uart_pins: b.uart_pins ?? s.uart_pins,
  };
}

function expandSubstitutions(text, micro, board) {
  const m = getMicro(micro, board);
  if (!m) return text;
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
    MCU_CMSIS_REPO: isC5 ? "stm32c5xx-dfp" : `cmsis-device-${m.series}`,
    MCU_CMSIS_REPO_VERSION: m.cmsis_repo_version,
    MCU_MAIN_DEFINES: makeDefinitions(m),
    MCU_FLASH_COMMANDS: m.series === "n6" ? N6_FLASH_COMMANDS : FLASH_COMMANDS,
  };
  for (const [key, value] of Object.entries(substitutions)) {
    text = text.replaceAll(`\${${key}}`, () => value);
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
