// Copyright (c) 2026 Cesanta Software Limited
// All rights reserved
//
// Reference manuals: RM0394 for L41 - L46, RM0351 for L47 - L4A
// https://www.st.com/resource/en/reference_manual/rm0394-stm32l41xxx42xxx43xxx44xxx45xxx46xxx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf
// Alternate functions: https://www.st.com/resource/en/datasheet/stm32l432kc.pdf

#pragma once

#include <stm32${MCU_SERIES}${MCU_FAMILY}xx.h>

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define BIT(x) (1UL << (x))
#define CLRSET(R, CLEARMASK, SETMASK) (R) = ((R) & ~(CLEARMASK)) | (SETMASK)
#define PIN(bank, num) ((((bank) - 'A') << 8) | (num))
#define PINNO(pin) (pin & 255)
#define PINBANK(pin) (pin >> 8)

extern bool hal_timer_expired(volatile uint64_t *t, uint64_t prd, uint64_t now);
extern uint64_t hal_get_tick(void);
extern size_t hal_ram_free(void);
extern size_t hal_ram_used(void);
extern uint32_t SystemCoreClock;

// System clock: HSI -> PLL, 80 MHz is the maximum. AHB and APB run at the same speed
// PLL_Q gives 40 MHz to the random number generator. It needs more than AHB / 16
enum { PLL_HSI = 16, PLL_M = 1, PLL_N = 10, PLL_R = 2, PLL_Q = 4 };
#define SYS_FREQUENCY ((PLL_HSI * PLL_N / PLL_M / PLL_R) * 1000000)
#define APB2_FREQUENCY SYS_FREQUENCY
#define APB1_FREQUENCY SYS_FREQUENCY

enum { HAL_GPIO_MODE_INPUT, HAL_GPIO_MODE_OUTPUT, HAL_GPIO_MODE_AF, HAL_GPIO_MODE_ANALOG };
enum { HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_OTYPE_OPEN_DRAIN };
enum { HAL_GPIO_SPEED_LOW, HAL_GPIO_SPEED_MEDIUM, HAL_GPIO_SPEED_HIGH, HAL_GPIO_SPEED_INSANE };
enum { HAL_GPIO_PULL_NONE, HAL_GPIO_PULL_UP, HAL_GPIO_PULL_DOWN };
#define HAL_GPIO(N) ((GPIO_TypeDef *) (GPIOA_BASE + 0x400 * (N)))

static GPIO_TypeDef *hal_gpio_bank(uint16_t pin) {
  return HAL_GPIO(PINBANK(pin));
}
static inline void hal_gpio_toggle(uint16_t pin) {
  GPIO_TypeDef *gpio = hal_gpio_bank(pin);
  uint32_t mask = BIT(PINNO(pin));
  gpio->BSRR = mask << (gpio->ODR & mask ? 16 : 0);
}
static inline int hal_gpio_read(uint16_t pin) {
  return hal_gpio_bank(pin)->IDR & BIT(PINNO(pin)) ? 1 : 0;
}
static inline void hal_gpio_write(uint16_t pin, bool val) {
  GPIO_TypeDef *gpio = hal_gpio_bank(pin);
  gpio->BSRR = BIT(PINNO(pin)) << (val ? 0 : 16);
}
static inline void hal_gpio_init(uint16_t pin, uint8_t mode, uint8_t type,
                             uint8_t speed, uint8_t pull, uint8_t af) {
  GPIO_TypeDef *gpio = hal_gpio_bank(pin);
  uint8_t n = (uint8_t) (PINNO(pin));
  RCC->AHB2ENR |= BIT(PINBANK(pin));  // Enable GPIO clock
  (void) RCC->AHB2ENR;  // Delay after an RCC peripheral clock enabling
  CLRSET(gpio->OTYPER, 1UL << n, ((uint32_t) type) << n);
  CLRSET(gpio->OSPEEDR, 3UL << (n * 2), ((uint32_t) speed) << (n * 2));
  CLRSET(gpio->PUPDR, 3UL << (n * 2), ((uint32_t) pull) << (n * 2));
  CLRSET(gpio->AFR[n >> 3], 15UL << ((n & 7) * 4),
         ((uint32_t) af) << ((n & 7) * 4));
  CLRSET(gpio->MODER, 3UL << (n * 2), ((uint32_t) mode) << (n * 2));
}
static inline void hal_gpio_input(uint16_t pin) {
  hal_gpio_init(pin, HAL_GPIO_MODE_INPUT, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH,
            HAL_GPIO_PULL_NONE, 0);
}
static inline void hal_gpio_output(uint16_t pin) {
  hal_gpio_init(pin, HAL_GPIO_MODE_OUTPUT, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH,
            HAL_GPIO_PULL_NONE, 0);
}

// Initialise UART. TX and RX pins must have this UART on alternate function 7,
// except A15. It is RX of USART2 on alternate function 3
static inline void hal_uart_init(USART_TypeDef *uart, uint16_t tx, uint16_t rx,
                                 unsigned long baud) {
  uint8_t rxaf = rx == PIN('A', 15) ? 3 : 7;
  uint32_t freq = 0;  // Bus frequency. UART1 is on APB2, rest on APB1

  if (uart == USART1) freq = APB2_FREQUENCY, RCC->APB2ENR |= RCC_APB2ENR_USART1EN;
  if (uart == USART2) freq = APB1_FREQUENCY, RCC->APB1ENR1 |= RCC_APB1ENR1_USART2EN;
#ifdef USART3  // Some chips have no USART3
  if (uart == USART3) freq = APB1_FREQUENCY, RCC->APB1ENR1 |= RCC_APB1ENR1_USART3EN;
#endif

  hal_gpio_init(tx, HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH, 0, 7);
  hal_gpio_init(rx, HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH, 0, rxaf);
  uart->CR1 = 0;                          // Disable this UART
  uart->BRR = freq / baud;                // Set baud rate
  uart->CR1 |= BIT(0) | BIT(2) | BIT(3);  // Set UE, RE, TE
}
static inline void hal_uart_write_byte(USART_TypeDef *uart, uint8_t byte) {
  uart->TDR = byte;
  while ((uart->ISR & BIT(7)) == 0) (void) 0;
}
static inline void hal_uart_write_buf(USART_TypeDef *uart, char *buf, size_t len) {
  while (len-- > 0) hal_uart_write_byte(uart, *(uint8_t *) buf++);
}
static inline int hal_uart_read_ready(USART_TypeDef *uart) {
  return uart->ISR & BIT(5);  // If RXNE bit is set, data is ready
}
static inline uint8_t hal_uart_read_byte(USART_TypeDef *uart) {
  return (uint8_t) (uart->RDR & 255);
}

// Software SPI bus, mode 0. Any pins will do
struct hal_spi {
  uint16_t sck;   // Clock
  uint16_t miso;  // Data from the device
  uint16_t mosi;  // Data to the device
  uint16_t cs;    // Chip select, active low
};

// Set up the pins. The other functions take the same struct hal_spi *
static inline void hal_spi_init(struct hal_spi *spi) {
  hal_gpio_output(spi->sck);
  hal_gpio_output(spi->mosi);
  hal_gpio_output(spi->cs);
  hal_gpio_write(spi->sck, false);
  hal_gpio_write(spi->cs, true);
  // Pull-down: without a device, read zeroes
  hal_gpio_init(spi->miso, HAL_GPIO_MODE_INPUT, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH,
                HAL_GPIO_PULL_DOWN, 0);
}

// Select the device, start of a transaction
static inline void hal_spi_begin(void *spi) {
  hal_gpio_write(((struct hal_spi *) spi)->cs, false);
}

// Deselect the device, end of a transaction
static inline void hal_spi_end(void *spi) {
  hal_gpio_write(((struct hal_spi *) spi)->cs, true);
}

// Write and read len bytes at the same time. write or read can be NULL
static inline void hal_spi_txn(void *spi, uint8_t *write, uint8_t *read, size_t len) {
  struct hal_spi *s = (struct hal_spi *) spi;
  GPIO_TypeDef *sck = hal_gpio_bank(s->sck), *mosi = hal_gpio_bank(s->mosi), *miso = hal_gpio_bank(s->miso);
  uint32_t sck_bit = BIT(PINNO(s->sck)), mosi_bit = BIT(PINNO(s->mosi)), miso_bit = BIT(PINNO(s->miso));
  for (size_t i = 0; i < len; i++) {
    uint32_t out = write == NULL ? 0xff : write[i], in = 0;
    for (int b = 7; b >= 0; b--) {
      mosi->BSRR = mosi_bit << ((out >> b) & 1 ? 0 : 16);
      sck->BSRR = sck_bit;  // Rising edge: the device samples MOSI
      in = (in << 1) | ((miso->IDR & miso_bit) ? 1 : 0);
      sck->BSRR = sck_bit << 16;  // Falling edge: the device shifts out
    }
    if (read != NULL) read[i] = (uint8_t) in;
  }
}

static inline void hal_rng_init(void) {
  CLRSET(RCC->CCIPR, RCC_CCIPR_CLK48SEL, RCC_CCIPR_CLK48SEL_1);  // Clock is PLL_Q
  RCC->AHB2ENR |= RCC_AHB2ENR_RNGEN;
  (void) RCC->AHB2ENR;  // Delay after an RCC peripheral clock enabling
  RNG->CR |= RNG_CR_RNGEN;
}
static inline uint32_t hal_rng_read(void) {
  while ((RNG->SR & RNG_SR_DRDY) == 0) (void) 0;
  return RNG->DR;
}

#if defined(USB_OTG_FS) && defined(CRS)
// USB device at full speed. The clock is HSI48, it also goes to the random number generator.
// L47x and L48x don't have it. The rest is done by the USB driver
static inline void hal_usb_init(void) {
  uint16_t pins[] = {PIN('A', 11), PIN('A', 12)};  // DM, DP
  for (size_t i = 0; i < sizeof(pins) / sizeof(pins[0]); i++) {
    hal_gpio_init(pins[i], HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_INSANE,
        HAL_GPIO_PULL_NONE, 10);  // 10 is the USB function
  }
  RCC->APB1ENR1 |= RCC_APB1ENR1_PWREN | RCC_APB1ENR1_CRSEN;  // Enable PWR and clock recovery, CRS
  (void) RCC->APB1ENR1;  // Delay after an RCC peripheral clock enabling
  PWR->CR2 |= PWR_CR2_USV;                                   // USB power supply is valid
  RCC->CRRCR |= RCC_CRRCR_HSI48ON;                           // Enable HSI48
  while ((RCC->CRRCR & RCC_CRRCR_HSI48RDY) == 0) (void) 0;   // Wait until done
  RCC->CCIPR &= ~RCC_CCIPR_CLK48SEL;                         // Set clock source to HSI48
  RCC->AHB2ENR |= RCC_AHB2ENR_OTGFSEN;                       // Enable USB clock
  // HSI48 is not precise enough for USB. Adjust it by the packets from the computer
  CLRSET(CRS->CFGR, CRS_CFGR_SYNCSRC, CRS_CFGR_SYNCSRC_1);
  CRS->CR |= CRS_CR_AUTOTRIMEN | CRS_CR_CEN;
}
#endif

static inline void hal_system_init(void) {
  SCB->CPACR |= ((3UL << 10 * 2) | (3UL << 11 * 2));  // Enable FPU
  __DSB();
  __ISB();
}

static inline void hal_clock_init(void) {
  hal_system_init();  // Enable FPU

  // Flash latency for 80 MHz is 4 wait states, set it before the clock goes up
  CLRSET(FLASH->ACR, FLASH_ACR_LATENCY, FLASH_ACR_LATENCY_4WS | FLASH_ACR_PRFTEN);
  while ((FLASH->ACR & FLASH_ACR_LATENCY) != FLASH_ACR_LATENCY_4WS) (void) 0;

  RCC->CR |= RCC_CR_HSION;                           // Enable HSI
  while ((RCC->CR & RCC_CR_HSIRDY) == 0) (void) 0;   // Wait until done
  RCC->PLLCFGR = RCC_PLLCFGR_PLLSRC_HSI |            // Set HSI as PLL source
                 ((PLL_M - 1) << RCC_PLLCFGR_PLLM_Pos) |
                 (PLL_N << RCC_PLLCFGR_PLLN_Pos) |
                 ((PLL_R / 2 - 1) << RCC_PLLCFGR_PLLR_Pos) | RCC_PLLCFGR_PLLREN |
                 ((PLL_Q / 2 - 1) << RCC_PLLCFGR_PLLQ_Pos) | RCC_PLLCFGR_PLLQEN;
  RCC->CR |= RCC_CR_PLLON;                           // Enable PLL
  while ((RCC->CR & RCC_CR_PLLRDY) == 0) (void) 0;   // Wait until done
  RCC->CFGR = RCC_CFGR_SW_PLL;                       // Set clock source to PLL
  while ((RCC->CFGR & RCC_CFGR_SWS) != RCC_CFGR_SWS_PLL) (void) 0;  // Wait until done
  RCC->APB2ENR |= RCC_APB2ENR_SYSCFGEN;              // Enable SYSCFG
  (void) RCC->APB2ENR;  // Delay after an RCC peripheral clock enabling

  SystemCoreClock = SYS_FREQUENCY;
  SysTick_Config(SystemCoreClock / 1000);  // Sys tick every 1ms
}
