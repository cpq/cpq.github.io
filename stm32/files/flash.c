// Flash driver for LittleFS, for STM32L4 and STM32G4. See the "Embedded Flash memory" chapter in
// RM0394, RM0351 and RM0440
#include "mongoose.h"

#define SECTOR_SIZE 2048U
#define ALL_ERRORS 0xc3faU  // Error bits of FLASH->SR

// Wait until the flash is ready. Return false on error
static bool flash_wait(void) {
  while (FLASH->SR & FLASH_SR_BSY) (void) 0;
  return (FLASH->SR & ALL_ERRORS) == 0;
}

static bool flash_erase(uint32_t addr) {
  uint32_t page = (addr - FLASH_BASE) / SECTOR_SIZE, bank = 0;
#ifdef FLASH_OPTR_DUALBANK
  // Chips with 1 MB always have two banks, smaller ones have an option for that
  uint32_t half = g_lfs_flash.size / SECTOR_SIZE / 2;
  bool has_two_banks = half == 256 || (FLASH->OPTR & FLASH_OPTR_DUALBANK) != 0;
  if (has_two_banks && page >= half) page -= half, bank = FLASH_CR_BKER;
#endif
  FLASH->CR = FLASH_CR_PER | bank | (page << FLASH_CR_PNB_Pos);
  FLASH->CR |= FLASH_CR_STRT;
  return flash_wait();
}

// Write len bytes, a multiple of 8. A sector is erased when its first bytes are written
static bool flash_write(void *addr, const void *buf, size_t len) {
  volatile uint32_t *dst = (uint32_t *) addr;
  bool ok = len % 8 == 0;
  uint32_t irq = __get_PRIMASK();
  __disable_irq();
  flash_wait();
  FLASH->SR = ALL_ERRORS;  // Clear old errors
  if (FLASH->CR & FLASH_CR_LOCK) {
    FLASH->KEYR = 0x45670123;
    FLASH->KEYR = 0xcdef89ab;
  }
  for (size_t i = 0; ok && i < len; i += 8, dst += 2) {
    uint32_t data[2];
    memcpy(data, (const char *) buf + i, sizeof(data));
    if ((uint32_t) dst % SECTOR_SIZE == 0) ok = flash_erase((uint32_t) dst);
    if (!ok) break;
    FLASH->CR = FLASH_CR_PG;
    dst[0] = data[0];
    dst[1] = data[1];
    ok = flash_wait();
  }
  FLASH->CR = FLASH_CR_LOCK;
  // The data cache can have old data
  FLASH->ACR &= ~FLASH_ACR_DCEN;
  FLASH->ACR |= FLASH_ACR_DCRST;
  FLASH->ACR &= ~FLASH_ACR_DCRST;
  FLASH->ACR |= FLASH_ACR_DCEN;
  __set_PRIMASK(irq);
  return ok;
}

static bool flash_init(struct mg_flash *flash) {
  flash->size = *(volatile uint16_t *) FLASHSIZE_BASE * 1024U;
  return true;
}

struct mg_flash g_lfs_flash = {
    .start = (void *) FLASH_BASE,
    .secsz = SECTOR_SIZE,
    .align = 8,
    .read_fn = mg_flash_read_xip,
    .write_fn = flash_write,
    .init_fn = flash_init,
};
