// Copyright (c) 2022-2025 Cesanta Software Limited
// Datasheet: RM0468 (H72x, H73x), RM0433 (H742, H743, H750, H753), RM0399 (H745,
// H747, H755, H757), RM0455 (H7A3, H7B0, H7B3), devboard manual: UM2407. Sections
// below refer to RM0468
// https://www.st.com/resource/en/reference_manual/rm0468-stm32h723733-stm32h725735-and-stm32h730-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf
// https://www.st.com/resource/en/user_manual/um2407-stm32h7-nucleo144-boards-mb1364-stmicroelectronics.pdf
// Alternate functions: https://www.st.com/resource/en/datasheet/stm32h723.pdf

#pragma once

#define CORE_CM7  // Chips with two cores have M4, too
#include <${MCU_DEVICE}.h>

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#ifdef PWR_SRDCR_VOS  // H7A3, H7B0, H7B3 have the same registers with other names
#define D1CFGR CDCFGR1
#define D2CFGR CDCFGR2
#define D3CFGR SRDCFGR
#define D3CR SRDCR
#define D2CCIP2R CDCCIP2R
#define RCC_D2CCIP2R_USBSEL RCC_CDCCIP2R_USBSEL
#endif

extern bool hal_timer_expired(volatile uint64_t *t, uint64_t prd, uint64_t now);
extern uint64_t hal_get_tick(void);
extern size_t hal_ram_free(void);
extern size_t hal_ram_used(void);
extern uint32_t SystemCoreClock;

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

// Power supply of the CPU core, on chips with SMPS. It depends on the board:
// PWR_CR3_SMPSEN if SMPS powers the core directly, PWR_CR3_LDOEN if LDO does
#if defined(PWR_CR3_SMPSEN) && !defined(HAL_PWR_SUPPLY)
#define HAL_PWR_SUPPLY PWR_CR3_SMPSEN
#endif

// System clock (2.1, Figure 1; 8.5, Figure 45; 8.5.5, Figure 47; 8.5.6, Figure
// 49; 8.5.8 Table 56; datasheet) CPU_FREQUENCY <= 550 MHz; hclk = CPU_FREQUENCY
// / HAL_HPRE ; hclk <= 275 MHz; APB clocks <= 137.5 MHz. D1 domain bus matrix (and
// so flash) runs at hclk frequency. Configure flash latency (WS) in accordance
// to hclk freq (4.3.8, Table 16) The Ethernet controller is in D2 domain and
// runs at hclk frequency
enum {
  HAL_D1CPRE = 1,  // actual divisor value
  HAL_D1PPRE = 4,  // register values, divisor value = BIT(value - 3) = / 2
  HAL_D2PPRE1 = 4,
  HAL_D2PPRE2 = 4,
  HAL_D3PPRE = 4
};
// PLL1_P: odd division factors are not allowed (8.7.12) (except for '1')
// HAL_HPRE: actual divisor value
#if defined(PWR_SRDCR_VOS)
// H7A3, H7B0, H7B3: 280 MHz, both CPU and hclk
enum { PLL1_HSI = 64, PLL1_M = 32, PLL1_N = 280, PLL1_P = 2, HAL_HPRE = 1 };
#define HAL_FLASH_LATENCY 0x36  // WRHIGHFREQ LATENCY
#define HAL_PWR_VOS 3           // VOS0
#elif defined(SYSCFG_PWRCR_ODEN)
// H74x, H75x: 400 MHz. It suits all chip revisions, powered by LDO or SMPS
enum { PLL1_HSI = 64, PLL1_M = 32, PLL1_N = 400, PLL1_P = 2, HAL_HPRE = 2 };
#define HAL_FLASH_LATENCY 0x22  // WRHIGHFREQ LATENCY
#define HAL_PWR_VOS 3           // VOS1
#else
enum { PLL1_HSI = 64, PLL1_M = 32, PLL1_N = 225, PLL1_P = 1, HAL_HPRE = 2 };
#define HAL_FLASH_LATENCY 0x33  // WRHIGHFREQ LATENCY
#define HAL_PWR_VOS 0           // VOS0
#endif
#define SYS_FREQUENCY ((PLL1_HSI * PLL1_N / PLL1_M / PLL1_P / HAL_D1CPRE) * 1000000)
#define AHB_FREQUENCY (SYS_FREQUENCY / HAL_HPRE)
#define APB2_FREQUENCY (AHB_FREQUENCY / (BIT(HAL_D2PPRE2 - 3)))
#define APB1_FREQUENCY (AHB_FREQUENCY / (BIT(HAL_D2PPRE1 - 3)))

static inline void hal_spin(volatile uint32_t n) {
  while (n--) (void) 0;
}

enum { HAL_GPIO_MODE_INPUT, HAL_GPIO_MODE_OUTPUT, HAL_GPIO_MODE_AF, HAL_GPIO_MODE_ANALOG };
enum { HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_OTYPE_OPEN_DRAIN };
enum { HAL_GPIO_SPEED_LOW, HAL_GPIO_SPEED_MEDIUM, HAL_GPIO_SPEED_HIGH, HAL_GPIO_SPEED_INSANE };
enum { HAL_GPIO_PULL_NONE, HAL_GPIO_PULL_UP, HAL_GPIO_PULL_DOWN };

#define HAL_GPIO(N) ((GPIO_TypeDef *) (0x40000000 + 0x18020000UL + 0x400 * (N)))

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
  RCC->AHB4ENR |= BIT(PINBANK(pin));  // Enable GPIO clock
  (void) RCC->AHB4ENR;  // Delay after an RCC peripheral clock enabling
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

// D2 Kernel clock (8.7.21) USART1 defaults to pclk2 (APB2), while USART2,3
// default to pclk1 (APB1). Even if using other kernel clocks, the APBx clocks
// must be enabled for CPU access, as the kernel clock drives the BRR, not the
// APB bus interface
// Initialise UART. TX and RX pins must have this UART on alternate function 7
static inline void hal_uart_init(USART_TypeDef *uart, uint16_t tx, uint16_t rx,
                                 unsigned long baud) {
  uint8_t af = 7;     // Alternate function
  uint32_t freq = 0;  // Bus frequency. UART1 is on APB2, rest on APB1

  if (uart == USART1) freq = APB2_FREQUENCY, RCC->APB2ENR |= BIT(4);
  if (uart == USART2) freq = APB1_FREQUENCY, RCC->APB1LENR |= BIT(17);
  if (uart == USART3) freq = APB1_FREQUENCY, RCC->APB1LENR |= BIT(18);

#if 0  // CONSTANT BAUD RATE FOR REMOTE DEBUGGING WHILE SETTING THE PLL
  CLRSET(RCC->D2CCIP2R, 7 << 3, 3 << 3);  // use HSI for UART1
  freq = 64000000;
#endif

  hal_gpio_init(tx, HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH, 0, af);
  hal_gpio_init(rx, HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_HIGH, 0, af);
  uart->CR1 = 0;                         // Disable this UART
  uart->BRR = freq / baud;               // Set baud rate
  uart->CR1 = BIT(0) | BIT(2) | BIT(3);  // Set UE, RE, TE
}
static inline void hal_uart_write_byte(USART_TypeDef *uart, uint8_t byte) {
  uart->TDR = byte;
  while ((uart->ISR & BIT(7)) == 0) hal_spin(1);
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

// RNG clock (rng_clk) defaults to HSI48 and is characterized at this frequency.
// Enable at SystemInit. (STM32CubeMX) It won't work with a 275MHz (AHB)
static inline void hal_rng_init(void) {
  RCC->AHB2ENR |= RCC_AHB2ENR_RNGEN;  // Enable RNG AHB clock (hal_rng_hclk)
  (void) RCC->AHB2ENR;  // Delay after an RCC peripheral clock enabling
#ifdef RNG_CR_CONDRST
  // 39.6.2 Table 320 init
  RNG->CR = RNG_CR_CONDRST | (0x0F << RNG_CR_RNG_CONFIG1_Pos) |
            (0 << RNG_CR_RNG_CONFIG2_Pos) | (0xD << RNG_CR_RNG_CONFIG3_Pos);
  RNG->HTCR = 0x17590abc;
#ifdef RNG_VER_3_1
  RNG->HTCR = 0xcaa74;  // H7A3, H7B0, H7B3
#else
  RNG->HTCR = 0xaa74;
#endif
  RNG->CR &= ~RNG_CR_CONDRST ;
  while(RNG->CR & RNG_CR_CONDRST) hal_spin(1); // 39.7.1
#endif
  RNG->CR |= RNG_CR_RNGEN;  // Enable RNG
}

static inline uint32_t hal_rng_read(void) {
  while ((RNG->SR & RNG_SR_DRDY) == 0) (void) 0;
  return RNG->DR;
}

#ifdef ETH_BASE
// Hw pull-ups on PHY RXD0,1,DV to enable autonegotiation
static inline void hal_ethernet_init(void) {
  // Initialise Ethernet. Enable MAC GPIO pins, see
  // https://www.st.com/resource/en/user_manual/um2407-stm32h7-nucleo144-boards-mb1364-stmicroelectronics.pdf
  uint16_t pins[] = {HAL_ETH_PINS};
  for (size_t i = 0; i < sizeof(pins) / sizeof(pins[0]); i++) {
    hal_gpio_init(pins[i], HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_INSANE,
        HAL_GPIO_PULL_NONE, 11);  // 11 is the Ethernet function
  }
  NVIC_EnableIRQ(ETH_IRQn);                     // Setup Ethernet IRQ handler
  CLRSET(SYSCFG->PMCR, 7 << 21, 4 << 21);      // Use RMII (12.3.1)
  RCC->AHB1ENR |= BIT(15) | BIT(16) | BIT(17);  // Enable Ethernet clocks
  RCC->AHB2ENR |= BIT(29) | BIT(30);            // Enable SRAM1, SRAM2: .eth_ram
}
#endif

// USB device at full speed, on the pins of the built-in PHY. H74x and H75x have
// two USB controllers, these pins are of the second one. The clock is HSI48,
// hal_clock_init() turns it on. The rest is done by the USB driver
static inline void hal_usb_init(void) {
  uint16_t pins[] = {PIN('A', 11), PIN('A', 12)};  // DM, DP
  for (size_t i = 0; i < sizeof(pins) / sizeof(pins[0]); i++) {
    hal_gpio_init(pins[i], HAL_GPIO_MODE_AF, HAL_GPIO_OTYPE_PUSH_PULL, HAL_GPIO_SPEED_INSANE,
        HAL_GPIO_PULL_NONE, 10);  // 10 is the USB function
  }
  PWR->CR3 |= PWR_CR3_USB33DEN;              // Turn on the USB supply detector
  RCC->D2CCIP2R |= RCC_D2CCIP2R_USBSEL;      // Set clock source to HSI48
  RCC->APB1HENR |= RCC_APB1HENR_CRSEN;       // Enable clock recovery system, CRS
  (void) RCC->APB1HENR;  // Delay after an RCC peripheral clock enabling
#ifdef RCC_AHB1ENR_USB2OTGFSEN
  RCC->AHB1ENR |= RCC_AHB1ENR_USB2OTGFSEN;   // Enable USB2 clock
  CLRSET(CRS->CFGR, CRS_CFGR_SYNCSRC, CRS_CFGR_SYNCSRC_1 | CRS_CFGR_SYNCSRC_0);  // Sync to USB2
#else
  RCC->AHB1ENR |= RCC_AHB1ENR_USB1OTGHSEN;   // Enable USB1 clock
  CLRSET(CRS->CFGR, CRS_CFGR_SYNCSRC, CRS_CFGR_SYNCSRC_1);  // Sync to USB1
#endif
  // HSI48 is not precise enough for USB. Adjust it by the packets from the computer
  CRS->CR |= CRS_CR_AUTOTRIMEN | CRS_CR_CEN;
}

static inline unsigned int hal_div2prescval(unsigned int div) {
  // 0 --> /1; 8 --> /2 ... 11 --> /16;  12 --> /64 ... 15 --> /512
  if (div == 1) return 0;
  if (div > 16) div /= 2;
  unsigned int val = 7;
  while (div >>= 1) ++val;
  return val;
}

static inline unsigned int hal_pllrge(unsigned int f) {
  unsigned int val = 0;
  while (f >>= 1) ++val;
  return val - 1;
}

static inline void hal_system_init(void) {
  SCB->CPACR |= ((3UL << 10 * 2) | (3UL << 11 * 2));  // Enable FPU
  __DSB();
  __ISB();
}

static inline void hal_clock_init(void) {
  hal_system_init();  // Enable FPU

#ifdef HAL_PWR_SUPPLY
  CLRSET(PWR->CR3, 7, HAL_PWR_SUPPLY);         // both SMPS and LDO are on after reset
#else
  PWR->CR3 |= BIT(1);                          // select LDO (reset value)
#endif
  while ((PWR->CSR1 & BIT(13)) == 0) hal_spin(1);  // ACTVOSRDY
  CLRSET(PWR->D3CR, 3 << 14, HAL_PWR_VOS << 14);   // Select voltage scaling
  while ((PWR->D3CR & BIT(13)) == 0) hal_spin(1);  // VOSRDY
  RCC->APB4ENR |= RCC_APB4ENR_SYSCFGEN;      // Enable SYSCFG
  (void) RCC->APB4ENR;  // Delay after an RCC peripheral clock enabling
#if defined(SYSCFG_PWRCR_ODEN) && !defined(PWR_CR3_SMPSEN)
  SYSCFG->PWRCR |= BIT(0);                   // ODEN: higher core voltage, up to 480 MHz
  (void) SYSCFG->PWRCR;
  while ((PWR->D3CR & BIT(13)) == 0) hal_spin(1);  // VOSRDY
#endif
  CLRSET(
      RCC->D1CFGR, (0x0F << 8) | (7 << 4) | (0x0F << 0),
      (hal_div2prescval(HAL_D1CPRE) << 8) | (HAL_D1PPRE << 4) | (hal_div2prescval(HAL_HPRE) << 0));
  RCC->D2CFGR = (HAL_D2PPRE2 << 8) | (HAL_D2PPRE1 << 4);
  RCC->D3CFGR = (HAL_D3PPRE << 4);
  CLRSET(RCC->PLLCFGR, 3 << 2,
          hal_pllrge(PLL1_HSI / PLL1_M)
              << 2);  // keep reset config (DIVP1EN, !PLL1VCOSEL), PLL1RGE
  CLRSET(RCC->PLL1DIVR, (0x7F << 9) | (0x1FF << 0),
          ((PLL1_P - 1) << 9) | ((PLL1_N - 1) << 0));  // Set PLL1_P PLL1_N
  CLRSET(RCC->PLLCKSELR, 0x3F << 4,
          PLL1_M << 4);          // Set PLL1_M (source defaults to HSI)
  FLASH->ACR = HAL_FLASH_LATENCY;  // Before the clock goes up: default can be smaller
  RCC->CR |= BIT(24) | BIT(12);  // Enable PLL1 and HSI48 (for RNG)
  while ((RCC->CR & BIT(25)) == 0) hal_spin(1);  // Wait until done
  RCC->CFGR |= (3 << 0);                     // Set clock source to PLL1
  while ((RCC->CFGR & (7 << 3)) != (3 << 3)) hal_spin(1);  // Wait until done
  while ((RCC->CR & BIT(13)) == 0) hal_spin(1);  // Make sure HSI48 is ready

  SystemCoreClock = SYS_FREQUENCY;
  SysTick_Config(SystemCoreClock / 1000);  // Sys tick every 1ms
}
