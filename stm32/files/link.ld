ENTRY(Reset_Handler);
MEMORY {
  flash(rx) : ORIGIN = 0x08000000, LENGTH = ${MCU_FLASH_SIZE}k
  sram(rwx) : ORIGIN = 0x20000000, LENGTH = ${MCU_RAM_SIZE}k
}
_estack     = ORIGIN(sram) + LENGTH(sram);
_sstack     = _estack - 16384;  /* Stack limit, MSPLIM. Used by Cortex-M33 */

SECTIONS {
  .vectors  : { KEEP(*(.isr_vector)) }  > flash
  .text     : { *(.text* .text.*) }     > flash
  .rodata   : { *(.rodata*) }           > flash

  .data : { _sdata = .; *(.first_data) *(.data SORT(.data.*)) _edata = .; } > sram AT > flash
  _sidata = LOADADDR(.data);

  .bss : { _sbss = .; *(.bss SORT(.bss.*) COMMON) _ebss = .; } > sram

  . = ALIGN(8);
  _end = .;
}
