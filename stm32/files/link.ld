ENTRY(Reset_Handler);
MEMORY {
${MCU_MEMORY}
}
_estack     = ORIGIN(${MCU_RAM}) + LENGTH(${MCU_RAM});
_sstack     = _estack - 16384;  /* Stack limit, MSPLIM. Used by Cortex-M33 */

SECTIONS {
  .vectors  : { KEEP(*(.isr_vector .vectors)) }  > ${MCU_FLASH}
  .text     : { *(.text* .text.*) }     > ${MCU_FLASH}
  .rodata   : { *(.rodata*) }           > ${MCU_FLASH}${MCU_STARTUP_TABLES}

  .data : { _sdata = .; *(.first_data) *(.data SORT(.data.*)) _edata = .; } > ${MCU_RAM} AT > ${MCU_FLASH}
  _sidata = LOADADDR(.data);${MCU_ETH_SECTION}

  .bss : { _sbss = .; *(.bss SORT(.bss.*) COMMON) _ebss = .; } > ${MCU_RAM}

  . = ALIGN(8);
  _end = .;${MCU_RAM_SECTIONS}
}
