// ST's HAL drivers, compiled as one file, and functions that the C library needs.
// To use a driver, enable its module in stm32l4xx_hal_conf.h. Files of other modules
// compile to nothing

#include "stm32l4xx_hal.c"
#include "stm32l4xx_hal_adc.c"
#include "stm32l4xx_hal_adc_ex.c"
#include "stm32l4xx_hal_can.c"
#include "stm32l4xx_hal_comp.c"
#include "stm32l4xx_hal_cortex.c"
#include "stm32l4xx_hal_crc.c"
#include "stm32l4xx_hal_crc_ex.c"
#include "stm32l4xx_hal_cryp.c"
#include "stm32l4xx_hal_cryp_ex.c"
#include "stm32l4xx_hal_dac.c"
#include "stm32l4xx_hal_dac_ex.c"
#include "stm32l4xx_hal_dcmi.c"
#include "stm32l4xx_hal_dfsdm.c"
#include "stm32l4xx_hal_dfsdm_ex.c"
#include "stm32l4xx_hal_dma.c"
#include "stm32l4xx_hal_dma2d.c"
#include "stm32l4xx_hal_dma_ex.c"
#include "stm32l4xx_hal_dsi.c"
#include "stm32l4xx_hal_exti.c"
#include "stm32l4xx_hal_firewall.c"
#include "stm32l4xx_hal_flash.c"
#include "stm32l4xx_hal_flash_ex.c"
#include "stm32l4xx_hal_gfxmmu.c"
#include "stm32l4xx_hal_gpio.c"
#include "stm32l4xx_hal_hash.c"
#include "stm32l4xx_hal_hash_ex.c"
#include "stm32l4xx_hal_hcd.c"
#include "stm32l4xx_hal_i2c.c"
#include "stm32l4xx_hal_i2c_ex.c"
#include "stm32l4xx_hal_irda.c"
#include "stm32l4xx_hal_iwdg.c"
#include "stm32l4xx_hal_lcd.c"
#include "stm32l4xx_hal_lptim.c"
#include "stm32l4xx_hal_ltdc.c"
#include "stm32l4xx_hal_ltdc_ex.c"
#include "stm32l4xx_hal_mmc.c"
#include "stm32l4xx_hal_mmc_ex.c"
#include "stm32l4xx_hal_nand.c"
#include "stm32l4xx_hal_nor.c"
#include "stm32l4xx_hal_opamp.c"
#include "stm32l4xx_hal_opamp_ex.c"
#include "stm32l4xx_hal_ospi.c"
#include "stm32l4xx_hal_pcd.c"
#include "stm32l4xx_hal_pcd_ex.c"
#include "stm32l4xx_hal_pka.c"
#include "stm32l4xx_hal_pssi.c"
#include "stm32l4xx_hal_pwr.c"
#include "stm32l4xx_hal_pwr_ex.c"
#include "stm32l4xx_hal_qspi.c"
#include "stm32l4xx_hal_rcc.c"
#include "stm32l4xx_hal_rcc_ex.c"
#include "stm32l4xx_hal_rng.c"
#include "stm32l4xx_hal_rng_ex.c"
#include "stm32l4xx_hal_rtc.c"
#include "stm32l4xx_hal_rtc_ex.c"
#include "stm32l4xx_hal_sai.c"
#include "stm32l4xx_hal_sai_ex.c"
#include "stm32l4xx_hal_sd.c"
#include "stm32l4xx_hal_sd_ex.c"
#include "stm32l4xx_hal_smartcard.c"
#include "stm32l4xx_hal_smartcard_ex.c"
#include "stm32l4xx_hal_smbus.c"
#include "stm32l4xx_hal_smbus_ex.c"
#include "stm32l4xx_hal_spi.c"
#include "stm32l4xx_hal_spi_ex.c"
#include "stm32l4xx_hal_sram.c"
#include "stm32l4xx_hal_swpmi.c"
#include "stm32l4xx_hal_tim.c"
#include "stm32l4xx_hal_tim_ex.c"
#include "stm32l4xx_hal_tsc.c"
#include "stm32l4xx_hal_uart.c"
#include "stm32l4xx_hal_uart_ex.c"
#include "stm32l4xx_hal_usart.c"
#include "stm32l4xx_hal_usart_ex.c"
#include "stm32l4xx_hal_wwdg.c"
#include "stm32l4xx_ll_fmc.c"
#include "stm32l4xx_ll_sdmmc.c"
#include "stm32l4xx_ll_usb.c"

// SystemInit() and SystemCoreClock
#include "cmsis_stm32/Source/Templates/system_stm32l4xx.c"

void SysTick_Handler(void) {  // SysTick IRQ handler, triggered every 1ms
  HAL_IncTick();
}

void __libc_init_array(void) {  // Called by startup code before main()
}                                // There are no static constructors to run

struct stat;
__attribute__((weak)) int _fstat(int fd, struct stat *st) {
  (void) fd, (void) st;
  return -1;
}

extern unsigned char _end[];  // End of data section, start of heap. See link.ld
static unsigned char *s_current_heap_end = _end;

void *_sbrk(int incr) {
  unsigned char *prev_heap;
  unsigned char *heap_end = (unsigned char *) ((size_t) &heap_end - 256);
  prev_heap = s_current_heap_end;
  // Check how much space we  got from the heap end to the stack end
  if (s_current_heap_end + incr > heap_end) return (void *) -1;
  s_current_heap_end += incr;
  return prev_heap;
}

__attribute__((weak)) int _open(const char *path) {
  (void) path;
  return -1;
}

__attribute__((weak)) int _close(int fd) {
  (void) fd;
  return -1;
}

__attribute__((weak)) int _isatty(int fd) {
  (void) fd;
  return 1;
}

__attribute__((weak)) int _lseek(int fd, int ptr, int dir) {
  (void) fd, (void) ptr, (void) dir;
  return 0;
}

__attribute__((weak)) void _exit(int status) {
  (void) status;
  for (;;) asm volatile("BKPT #0");
}

__attribute__((weak)) void _kill(int pid, int sig) {
  (void) pid, (void) sig;
}

__attribute__((weak)) int _getpid(void) {
  return -1;
}

__attribute__((weak)) int _write(int fd, char *ptr, int len) {
  (void) fd, (void) ptr, (void) len;
  return -1;
}

__attribute__((weak)) int _read(int fd, char *ptr, int len) {
  (void) fd, (void) ptr, (void) len;
  return -1;
}

__attribute__((weak)) int _link(const char *a, const char *b) {
  (void) a, (void) b;
  return -1;
}

__attribute__((weak)) int _unlink(const char *a) {
  (void) a;
  return -1;
}

__attribute__((weak)) int _stat(const char *path, struct stat *st) {
  (void) path, (void) st;
  return -1;
}

__attribute__((weak)) int mkdir(const char *path, int mode) {
  (void) path, (void) mode;
  return -1;
}

__attribute__((weak)) void _init(void) {
}
