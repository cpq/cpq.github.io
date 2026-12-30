// Copyright (c) 2022-2024 Cesanta Software Limited
// https://www.st.com/resource/en/reference_manual/rm0090-stm32f405415-stm32f407417-stm32f427437-and-stm32f429439-advanced-armbased-32bit-mcus-stmicroelectronics.pdf

#pragma once

#include <${MCU_DEVICE}.h>

#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>

#define BIT(x) (1UL << (x))
#define CLRSET(reg, clear, set) ((reg) = ((reg) & ~(clear)) | (set))
#define PIN(bank, num) ((((bank) - 'A') << 8) | (num))
#define PINNO(pin) (pin & 255)
#define PINBANK(pin) (pin >> 8)

#ifndef HAL_ETH_PINS
#define HAL_ETH_PINS  \
  PIN('A', 1), /* ETH_REF_CLK */ \
  PIN('A', 2), /* ETH_MDIO */ \
  PIN('A', 7), /* ETH_CRS_DV */ \
  PIN('B', 13), /* ETH_TXD1 */ \
  PIN('C', 1), /* ETH_MDC */ \
  PIN('C', 4), /* ETH_RXD0 */ \
  PIN('C', 5), /* ETH_RXD1 */ \
  PIN('G', 11), /* ETH_TX_EN */ \
  PIN('G', 13) /* ETH_TXD0 */
#endif

extern bool hal_timer_expired(volatile uint64_t *t, uint64_t prd, uint64_t now);
extern uint64_t hal_get_tick(void);
extern size_t hal_ram_free(void);
extern size_t hal_ram_used(void);
extern uint32_t SystemCoreClock;

/* System clock. The PLL input is HSI / PLL_M = 2 MHz.
CMSIS header has the maximum CPU frequency of the MCU, RCC_MAX_FREQUENCY.
PLL_Q makes a clock for RNG and USB, it must not exceed 48 MHz.
The AHB clock frequency must be at least 25 MHz when the Ethernet controller is used */
enum { HAL_APB1_PRE = 5 /* AHB clock / 4 */, HAL_APB2_PRE = 4 /* AHB clock / 2 */ };
#if RCC_MAX_FREQUENCY >= 180000000
enum { PLL_HSI = 16, PLL_M = 8, PLL_N = 180, PLL_P = 2, PLL_Q = 8 };  // Run at 180 MHz
#define FLASH_LATENCY 5
#elif RCC_MAX_FREQUENCY >= 168000000
enum { PLL_HSI = 16, PLL_M = 8, PLL_N = 168, PLL_P = 2, PLL_Q = 7 };  // Run at 168 MHz
#define FLASH_LATENCY 5
#elif RCC_MAX_FREQUENCY >= 100000000
enum { PLL_HSI = 16, PLL_M = 8, PLL_N = 200, PLL_P = 4, PLL_Q = 9 };  // Run at 100 MHz
#define FLASH_LATENCY 3
#else
enum { PLL_HSI = 16, PLL_M = 8, PLL_N = 168, PLL_P = 4, PLL_Q = 7 };  // Run at 84 MHz
#define FLASH_LATENCY 2
#endif
#define SYS_FREQUENCY ((PLL_HSI * PLL_N / PLL_M / PLL_P) * 1000000)
#define APB2_FREQUENCY (SYS_FREQUENCY / (BIT(HAL_APB2_PRE - 3)))
#define APB1_FREQUENCY (SYS_FREQUENCY / (BIT(HAL_APB1_PRE - 3)))

enum { HAL_GPIO_MODE_INPUT, HAL_GPIO_MODE_OUTPUT, HAL_GPIO_MODE_AF, HAL_GPIO_MODE_ANALOG };
enum { HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_OTYPE_OPEN_DRAIN };
enum { HAL_GPIO_SPEED_LOW, HAL_GPIO_SPEED_MEDIUM, HAL_GPIO_SPEED_HIGH, HAL_GPIO_SPEED_INSANE };
enum { HAL_GPIO_PULL_NONE, HAL_GPIO_PULL_UP, HAL_GPIO_PULL_DOWN };
#define HAL_GPIO(N) ((GPIO_TypeDef *) (0x40020000 + 0x400 * (N)))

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
  RCC->AHB1ENR |= BIT(PINBANK(pin));  // Enable GPIO clock
  (void) RCC->AHB1ENR;  // Delay after an RCC peripheral clock enabling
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

static inline void hal_irq_exti_attach(uint16_t pin) {
  uint8_t bank = (uint8_t) (PINBANK(pin)), n = (uint8_t) (PINNO(pin));
  SYSCFG->EXTICR[n / 4] &= ~(15UL << ((n % 4) * 4));
  SYSCFG->EXTICR[n / 4] |= (uint32_t) (bank << ((n % 4) * 4));
  EXTI->IMR |= BIT(n);
  EXTI->RTSR |= BIT(n);
  EXTI->FTSR |= BIT(n);
  int irqvec = n < 5 ? 6 + n : n < 10 ? 23 : 40;  // IRQ vector index
  NVIC_SetPriority(irqvec, 3);
  NVIC_EnableIRQ(irqvec);
}

// Initialise UART. TX and RX pins must have this UART on alternate function 7
static inline void hal_uart_init(USART_TypeDef *uart, uint16_t tx, uint16_t rx,
                                 unsigned long baud) {
  uint8_t af = 7;     // Alternate function
  uint32_t freq = 0;  // Bus frequency. UART1 is on APB2, rest on APB1

  if (uart == USART1) freq = APB2_FREQUENCY, RCC->APB2ENR |= BIT(4);
  if (uart == USART2) freq = APB1_FREQUENCY, RCC->APB1ENR |= BIT(17);
#ifdef USART3  // Some chips have no USART3
  if (uart == USART3) freq = APB1_FREQUENCY, RCC->APB1ENR |= BIT(18);
#endif

  hal_gpio_init(tx, HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH, 0, af);
  hal_gpio_init(rx, HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH, 0, af);
  uart->CR1 = 0;                           // Disable this UART
  uart->BRR = freq / baud;                 // Set baud rate
  uart->CR1 |= BIT(13) | BIT(2) | BIT(3);  // Set UE, RE, TE
}
static inline void hal_uart_write_byte(USART_TypeDef *uart, uint8_t byte) {
  uart->DR = byte;
  while ((uart->SR & BIT(7)) == 0) (void) 0;
}
static inline void hal_uart_write_buf(USART_TypeDef *uart, char *buf, size_t len) {
  while (len-- > 0) hal_uart_write_byte(uart, *(uint8_t *) buf++);
}
static inline int hal_uart_read_ready(USART_TypeDef *uart) {
  return uart->SR & BIT(5);  // If RXNE bit is set, data is ready
}
static inline uint8_t hal_uart_read_byte(USART_TypeDef *uart) {
  return (uint8_t) (uart->DR & 255);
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

#ifdef RNG
static inline void hal_rng_init(void) {
#ifdef RCC_AHB2ENR_RNGEN
  RCC->AHB2ENR |= RCC_AHB2ENR_RNGEN;
  (void) RCC->AHB2ENR;  // Delay after an RCC peripheral clock enabling
#else  // F410
  RCC->AHB1ENR |= RCC_AHB1ENR_RNGEN;
  (void) RCC->AHB1ENR;  // Delay after an RCC peripheral clock enabling
#endif
  RNG->CR |= RNG_CR_RNGEN;
}
static inline uint32_t hal_rng_read(void) {
  while ((RNG->SR & RNG_SR_DRDY) == 0) (void) 0;
  return RNG->DR;
}
#else  // F401, F411 and F446 have no random number generator
static inline void hal_rng_init(void) {
}
#endif

// Hw pull-ups on PHY RXD0,1,DV to enable autonegotiation
#ifdef ETH  // Some chips have no Ethernet
static inline void hal_ethernet_init(void) {
  // Initialise Ethernet. Enable MAC GPIO pins, see
  // https://www.farnell.com/datasheets/2014265.pdf section 6.10
  uint16_t pins[] = {HAL_ETH_PINS};
  for (size_t i = 0; i < sizeof(pins) / sizeof(pins[0]); i++) {
    hal_gpio_init(pins[i], HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_INSANE,
              HAL_GPIO_PULL_NONE, 11);  // 11 is the Ethernet function
  }
  NVIC_EnableIRQ(ETH_IRQn);                // Setup Ethernet IRQ handler
  SYSCFG->PMC |= SYSCFG_PMC_MII_RMII_SEL;  // Use RMII. Goes first!
  RCC->AHB1ENR |=
      RCC_AHB1ENR_ETHMACEN | RCC_AHB1ENR_ETHMACTXEN | RCC_AHB1ENR_ETHMACRXEN;
}
#endif

static inline void hal_system_init(void) {
  SCB->CPACR |= ((3UL << 10 * 2) | (3UL << 11 * 2));  // Enable FPU
  __DSB();
  __ISB();
}

static inline void hal_clock_init(void) {
  hal_system_init();  // Enable FPU

  RCC->APB1ENR |= RCC_APB1ENR_PWREN;  // Enable PWR
  (void) RCC->APB1ENR;  // Delay after an RCC peripheral clock enabling
#if RCC_MAX_FREQUENCY > 84000000
  PWR->CR |= PWR_CR_VOS;  // Voltage scale 1, for the maximum frequency
#endif

  FLASH->ACR |= FLASH_LATENCY | BIT(8) | BIT(9);    // Flash latency, prefetch
  RCC->PLLCFGR &= ~(BIT(18) - 1);                   // Clear PLL multipliers
  RCC->PLLCFGR |= (((PLL_P - 2) / 2) & 3) << 16;    // Set PLL_P
  RCC->PLLCFGR |= PLL_M | (PLL_N << 6);             // Set PLL_M and PLL_N
  CLRSET(RCC->PLLCFGR, 15UL << 24, PLL_Q << 24);    // Set PLL_Q
  RCC->CR |= BIT(24);                               // Enable PLL
  while ((RCC->CR & BIT(25)) == 0) (void) 0;        // Wait until done
#ifdef PWR_CR_ODEN  // Over-drive mode, required for 180 MHz
  PWR->CR |= PWR_CR_ODEN;
  while ((PWR->CSR & PWR_CSR_ODRDY) == 0) (void) 0;
  PWR->CR |= PWR_CR_ODSWEN;
  while ((PWR->CSR & PWR_CSR_ODSWRDY) == 0) (void) 0;
#endif
  RCC->CFGR = (HAL_APB1_PRE << 10) | (HAL_APB2_PRE << 13);  // Set prescalers
  RCC->CFGR |= 2;                                   // Set clock source to PLL
  while ((RCC->CFGR & 12) == 0) (void) 0;           // Wait until done
  RCC->APB2ENR |= RCC_APB2ENR_SYSCFGEN;    // Enable SYSCFG
  (void) RCC->APB2ENR;  // Delay after an RCC peripheral clock enabling

  SystemCoreClock = SYS_FREQUENCY;
  SysTick_Config(SystemCoreClock / 1000);  // Sys tick every 1ms
}
