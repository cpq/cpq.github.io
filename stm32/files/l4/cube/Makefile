# Copyright (c) 2025 Cesanta Software Limited
# Environment setup: https://mongoose.ws/documentation/tutorials/tools/

CLANG ?= /opt/homebrew/opt/llvm/bin/clang
OBJCOPY ?= /opt/homebrew/opt/llvm/bin/llvm-objcopy

CFLAGS  = -W -Wall -Wextra -Wundef -Wshadow -Wdouble-promotion
CFLAGS += -g3 -O0  # Debug flags. Use -Os for production
CFLAGS += -Wformat-truncation -fno-common -Wconversion -Wno-sign-conversion
CFLAGS += -ffunction-sections -fdata-sections
CFLAGS += -I. -Icmsis_arm/CMSIS/Core/Include -Icmsis_stm32/Include
CFLAGS += -isystem cube/Inc -isystem cube/Src  # No warnings about ST's code
CFLAGS += -DUSE_HAL_DRIVER -D${MCU_DEVICE_MACRO}
CFLAGS += ${MCU_CFLAGS} $(LIBC_CFLAGS) $(CFLAGS_EXTRA)
LDFLAGS ?= -Tlink.ld -fuse-ld=lld -nostdlib -Wl,--gc-sections $(LIBC_LDFLAGS)

# Clang has no C library for ARM, take it from ARM GCC. The online IDE does not
# need ARM GCC, it sets LIBC_* variables to use its own library
ARMGCC ?= arm-none-eabi-gcc $(filter-out --target=%,${MCU_CFLAGS})
LIBC_CFLAGS ?= -isystem $(shell $(ARMGCC) -print-sysroot)/include
LIBC_LDFLAGS ?= $(shell $(ARMGCC) -print-file-name=libc.a) $(shell $(ARMGCC) -print-libgcc-file-name)

SOURCES = main.c cube.c
SOURCES += cmsis_stm32/${MCU_STARTUP}

all: firmware.bin

firmware.elf: cmsis_arm cmsis_stm32 cube stm32l4xx_hal_conf.h link.ld Makefile $(SOURCES)
	$(CLANG) $(SOURCES) $(CFLAGS) $(CFLAGS_EXTRA) $(LDFLAGS) -o $@

firmware.bin: firmware.elf
	$(OBJCOPY) -O binary $< $@

flash: firmware.bin
${MCU_FLASH_COMMANDS}

cmsis_arm:
	git clone -q -c advice.detachedHead=false --depth 1 -b 5.9.0 https://github.com/ARM-software/CMSIS_5 $@

cmsis_stm32:
	git clone -q -c advice.detachedHead=false --depth 1 -b ${MCU_CMSIS_REPO_VERSION} https://github.com/STMicroelectronics/${MCU_CMSIS_REPO} $@

cube:
	git clone -q -c advice.detachedHead=false --depth 1 -b ${MCU_CUBE_VERSION} https://github.com/STMicroelectronics/stm32${MCU_SERIES}xx-hal-driver $@

clean:
	rm -rf firmware.* cmsis_* cube
