# Copyright (c) 2025 Cesanta Software Limited
# Environment setup: https://mongoose.ws/documentation/tutorials/tools/

CLANG ?= /opt/homebrew/opt/llvm/bin/clang
OBJCOPY ?= /opt/homebrew/opt/llvm/bin/llvm-objcopy

CFLAGS  = -W -Wall -Wextra -Wundef -Wshadow -Wdouble-promotion
CFLAGS += -g3 -Og -fno-inline  # Debug flags. Use -Os for production
CFLAGS += -Wformat-truncation -fno-common -Wconversion -Wno-sign-conversion
CFLAGS += -ffunction-sections -fdata-sections
CFLAGS += -I. -Icmsis_core/CMSIS/Core/Include -Icmsis_${MCU_SERIES}/Include
CFLAGS += ${MCU_CFLAGS} $(LIBC_CFLAGS) $(CFLAGS_EXTRA)
LDFLAGS ?= -Tlink.ld -fuse-ld=lld -nostdlib -Wl,--gc-sections $(LIBC_LDFLAGS)

# Clang has no C library for ARM, take it from ARM GCC. The online IDE does not
# need ARM GCC, it sets LIBC_* variables to use its own library
ARMGCC ?= arm-none-eabi-gcc $(filter-out --target=%,${MCU_CFLAGS})
LIBC_CFLAGS ?= -isystem $(shell $(ARMGCC) -print-sysroot)/include
LIBC_LDFLAGS ?= $(shell $(ARMGCC) -print-file-name=libc.a) $(shell $(ARMGCC) -print-libgcc-file-name)

SOURCES = main.c hal.c
SOURCES += cmsis_${MCU_SERIES}/Source/Templates/gcc/startup_stm32${MCU_SERIES}${MCU_FAMILY}xx.s

all: firmware.bin

firmware.elf: cmsis_core cmsis_${MCU_SERIES} hal.h link.ld Makefile $(SOURCES)
	$(CLANG) $(SOURCES) $(CFLAGS) $(CFLAGS_EXTRA) $(LDFLAGS) -o $@

firmware.bin: firmware.elf
	$(OBJCOPY) -O binary $< $@

flash: firmware.bin
	STM32_Programmer_CLI -c port=swd -e all -w firmware.elf -hardRst

cmsis_core:
	git clone -q -c advice.detachedHead=false --depth 1 -b 5.9.0 https://github.com/ARM-software/CMSIS_5 $@

cmsis_${MCU_SERIES}:
	git clone -q -c advice.detachedHead=false --depth 1 -b ${MCU_CMSIS_REPO_VERSION} https://github.com/STMicroelectronics/cmsis_device_${MCU_SERIES} $@

clean:
	rm -rf firmware.* cmsis_*
