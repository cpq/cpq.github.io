// Copyright (c) 2026 Cesanta Software Limited
// All rights reserved

#include <stdio.h>

#include "stm32l4xx_hal.h"

${MCU_CUBE_DEFINES}

static UART_HandleTypeDef s_uart;  // Serial console

// Stop if a HAL function has failed. The debugger shows where it was called
static void check(HAL_StatusTypeDef status) {
  while (status != HAL_OK) (void) 0;
}

// Redirect printf() to serial console
int _write(int fd, char *ptr, int len) {
  if (fd == 1) {
    HAL_UART_Transmit(&s_uart, (uint8_t *) ptr, (uint16_t) len, HAL_MAX_DELAY);
  }
  return len;
}

// HSI 16 MHz -> PLL -> 80 MHz, the maximum. AHB and APB run at the same speed
static void SystemClock_Config(void) {
  RCC_OscInitTypeDef osc = {0};
  osc.OscillatorType = RCC_OSCILLATORTYPE_HSI;
  osc.HSIState = RCC_HSI_ON;
  osc.HSICalibrationValue = RCC_HSICALIBRATION_DEFAULT;
  osc.PLL.PLLState = RCC_PLL_ON;
  osc.PLL.PLLSource = RCC_PLLSOURCE_HSI;
  osc.PLL.PLLM = 1;
  osc.PLL.PLLN = 10;
  osc.PLL.PLLQ = RCC_PLLQ_DIV4;
  osc.PLL.PLLR = RCC_PLLR_DIV2;
  check(HAL_RCC_OscConfig(&osc));

  RCC_ClkInitTypeDef clk = {0};
  clk.ClockType = RCC_CLOCKTYPE_SYSCLK | RCC_CLOCKTYPE_HCLK |
                  RCC_CLOCKTYPE_PCLK1 | RCC_CLOCKTYPE_PCLK2;
  clk.SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK;
  clk.AHBCLKDivider = RCC_SYSCLK_DIV1;
  clk.APB1CLKDivider = RCC_HCLK_DIV1;
  clk.APB2CLKDivider = RCC_HCLK_DIV1;
  check(HAL_RCC_ClockConfig(&clk, FLASH_LATENCY_4));
}

static void led_init(void) {
  GPIO_InitTypeDef gpio = {0};
  gpio.Pin = LED1_PIN;
  gpio.Mode = GPIO_MODE_OUTPUT_PP;
  gpio.Pull = GPIO_NOPULL;
  gpio.Speed = GPIO_SPEED_FREQ_LOW;
  HAL_GPIO_Init(LED1_PORT, &gpio);
}

// Called by HAL_UART_Init() to set up the clock and pins
void HAL_UART_MspInit(UART_HandleTypeDef *uart) {
  if (uart->Instance != DEBUG_UART) return;
  DEBUG_UART_CLK_ENABLE();

  GPIO_InitTypeDef gpio = {0};
  gpio.Mode = GPIO_MODE_AF_PP;
  gpio.Pull = GPIO_NOPULL;
  gpio.Speed = GPIO_SPEED_FREQ_VERY_HIGH;
  gpio.Pin = UART_TX_PIN;
  gpio.Alternate = UART_TX_AF;
  HAL_GPIO_Init(UART_TX_PORT, &gpio);
  gpio.Pin = UART_RX_PIN;
  gpio.Alternate = UART_RX_AF;
  HAL_GPIO_Init(UART_RX_PORT, &gpio);
}

static void uart_init(void) {
  s_uart.Instance = DEBUG_UART;
  s_uart.Init.BaudRate = 115200;
  s_uart.Init.WordLength = UART_WORDLENGTH_8B;
  s_uart.Init.StopBits = UART_STOPBITS_1;
  s_uart.Init.Parity = UART_PARITY_NONE;
  s_uart.Init.Mode = UART_MODE_TX_RX;
  s_uart.Init.HwFlowCtl = UART_HWCONTROL_NONE;
  s_uart.Init.OverSampling = UART_OVERSAMPLING_16;
  check(HAL_UART_Init(&s_uart));
}

int main(void) {
  HAL_Init();
  SystemClock_Config();

  // Ports of the LED and UART pins. Add other ports before you use them
  __HAL_RCC_GPIOA_CLK_ENABLE();
  __HAL_RCC_GPIOB_CLK_ENABLE();
  led_init();
  uart_init();
  printf("Initialised. CPU clock: %lu MHz\r\n",
         (unsigned long) (SystemCoreClock / 1000000));

  for (;;) {
    HAL_GPIO_TogglePin(LED1_PORT, LED1_PIN);
    printf("Tick: %lu\r\n", (unsigned long) HAL_GetTick());
    HAL_Delay(500);
  }

  return 0;
}
