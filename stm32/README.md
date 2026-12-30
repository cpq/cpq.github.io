# STM32 baremetal IDE

Edit, build, flash and debug STM32 firmware in a browser tab: https://cpq.github.io/stm32/

You need Chrome, Edge or Opera on a computer, and a board with an ST-LINK or J-Link probe.

## How it works

**General**

- There is no backend. The IDE is a set of static files, everything runs in the browser
- The UI is [Preact](https://preactjs.com/) with htm and signals, and custom CSS. There is no build
  step: the browser loads the modules from [js/](js/) as they are
- The code editor is [Ace](https://ace.c9.io/)
- The project is kept in `localStorage`. Backups, unpacked CMSIS files and the last built firmware
  are in IndexedDB
- A shared link has the project in it, after `#`: the board, the files that differ from the
  generated ones, and breakpoints, as deflated JSON. Browsers do not send that part of a link to the
  server. See [share.js](js/share.js)

**Project**

- A new project is `main.c`, `hal.c`, `hal.h`, `link.ld` and `Makefile`, made from the templates in
  [files/](files/). Memory regions, CPU flags, LED and UART pins come from the tables in
  [micro.js](js/micro.js)
- There is no ST HAL and no RTOS. `hal.h` is a small API that works directly with registers
- CMSIS headers and startup files are the original ARM and ST packages, stored in [cmsis/](cmsis/)
- The pin table shows the pins that the code sets up, and edits that code. There are no other
  settings behind it. See [pins.js](js/pins.js)
- Libraries work the same way: a switch adds the files of a library and a few lines of code to the
  project, and removes them again. LittleFS works through Mongoose, on MCUs with small flash sectors:
  H5, C5, L4 and G4. See [mongoose.js](js/mongoose.js) and [littlefs.js](js/littlefs.js)
- CPU speed works the same way: the IDE calculates PLL dividers and changes them in `hal.h`. See
  [clocks.js](js/clocks.js)

**Build**

- The IDE generates a usual make-based project. You could download it and build offline using make +
  compiler. So no new build system invented, it is just a plain old make + compiler transferred to a
  browser, that's all
- The compiler is clang 22 and the lld linker, compiled to WebAssembly. They run in a web worker, see
  [clang.js](js/clang.js). It is a 28 MB download on the first build
- The Makefile is real. A small JavaScript version of `make` runs it: variables, rules and recipes.
  It stops with an error at anything it does not know. See [make.js](js/make.js)
- Clang can't start other programs in a browser, so the worker compiles the sources one by one, then
  calls the linker
- The C library is picolibc. A bit of glue code connects it to `_write()`, `_sbrk()` and
  others in the project, that is how `printf()` gets to the UART
- `firmware.bin` is made from `firmware.elf` by a few lines of JavaScript instead of `objcopy`
- Three seconds after you stop typing, clang checks the open file with `-fsyntax-only`, and the editor
  shows errors and warnings

**Flashing**

- The IDE talks the ST-LINK protocol over WebUSB. We use it for one basic thing: to read and write
  memory of the MCU over SWD. Everything else is built on top of that. See [stlink.js](js/stlink.js)
- J-Link works, too. There, we make SWD packets ourselves, bit by bit. See [jlink.js](js/jlink.js)
- Flash is written the way the firmware itself would do it: unlock the flash controller through its
  registers, erase sectors, write data. No flash loader runs on the MCU. See [flash.js](js/flash.js)
- The IDE checks the device ID first, so it does not flash a wrong chip. After writing, it reads the
  firmware back and compares
- STM32N6 has no internal flash. The IDE sets up the XSPI interface, writes the firmware with a boot
  header to the external flash, then loads it to RAM and starts it. See [n6.js](js/n6.js)
- Logs come from the virtual serial port of the probe, over Web Serial. See [serial.js](js/serial.js)

**Debugging**

- Debug registers of a Cortex-M are in its memory map, so memory access is all that a debugger needs.
  See [cpu.js](js/cpu.js)
- `DHCSR` halts, resumes and steps the CPU. `DCRSR` and `DCRDR` read the CPU registers
- Breakpoints are hardware ones, in the FPB unit. The number of them depends on the chip
- While the firmware runs, the IDE checks 10 times a second if it has stopped
- A step over a source line is a series of single instruction steps. When the line calls a function,
  the IDE sets a temporary breakpoint at the return address and lets the function run
- Addresses of source lines come from `objdump -d -l`, and call stack info from
  `objdump --dwarf=frames`. `objdump` is a part of the same WebAssembly clang package. See
  [lines.js](js/lines.js)
- Variables, their types and locations come from a small DWARF 5 parser in JavaScript. It covers what
  clang makes from C code. See [dwarf.js](js/dwarf.js). When the CPU stops, the IDE reads their values
  from RAM, or from CPU registers
- Peripheral registers, their addresses, bit fields and descriptions are parsed from the CMSIS header
  of the chip, there are no SVD files. Registers that change when they are read, like UART data, are
  not read. See [periph.js](js/periph.js)
- After a crash, the IDE decodes the fault registers, and shows the line that has crashed
- If you refresh the page, the debugger connects to the MCU again without a reset

**AI agents**

- The page has a JavaScript API, `window.ide`: read and edit files, build, flash, read logs, set
  breakpoints, step, read registers. See [tools.js](js/tools.js)
- Claude or ChatGPT calls it through its Chrome extension. `ide.help()` explains the rules and lists the
  functions
- Results are shown in the page as text, and the agent reads them there, because the extension does
  not return source code from JavaScript. See [agent.js](js/agent.js)

## Third-party components

| Link | License | Description |
| ---- | ------- | ----------- |
| [clang-arm](https://github.com/pmnmalo/clang-arm) | Apache-2.0 with LLVM exceptions, picolibc is BSD-style | Clang, lld, objdump and picolibc |
| [STM32_open_pin_data](https://github.com/STMicroelectronics/STM32_open_pin_data) | BSD-3-Clause | Pin functions, converted by [pins/update.mjs](pins/update.mjs) |
| [CMSIS_5](https://github.com/ARM-software/CMSIS_5) | Apache-2.0 | ARM core headers |
| [ST device packages](https://github.com/STMicroelectronics) | Apache-2.0, C5 is BSD-3-Clause | Device headers and startup files |
| [mongoose](https://github.com/cesanta/mongoose) | GPL-2.0 or commercial | Networking, optional |
| [littlefs](https://github.com/littlefs-project/littlefs) | BSD-3-Clause | Filesystem, optional |
| [preact](https://github.com/preactjs/preact) | MIT | UI |
| [ace](https://github.com/ajaxorg/ace) | BSD-3-Clause | Editor |
| [jszip](https://github.com/Stuk/jszip) | MIT or GPL-3.0 | Zip files |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) | OFL-1.1 | Font |

The rest is home grown, with help from Claude. Some modules were written long before the AI era.
