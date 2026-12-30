#include "mongoose.h"

static struct mg_mgr s_mgr;  // Mongoose event manager, holds all connections
${MONGOOSE_GLOBALS}

// Print Mongoose logs to serial console
static void log_fn(char ch, void *param) {
  hal_uart_write_buf(param, &ch, 1);
}

uint64_t mg_millis(void) {
  return hal_get_tick();
}

bool mg_random(void *buf, size_t len) {
  for (size_t n = 0; n < len; n += sizeof(uint32_t)) {
    uint32_t r = hal_rng_read();
    memcpy((char *) buf + n, &r, n + sizeof(r) > len ? len - n : sizeof(r));
  }
  return true;
}

static void http_ev_handler(struct mg_connection *c, int ev, void *ev_data) {
  if (ev == MG_EV_HTTP_MSG) {
    struct mg_http_message *hm = (struct mg_http_message *) ev_data;
    if (mg_match(hm->uri, mg_str("/api/hi"), NULL)) {
      mg_http_reply(c, 200, "", "{%m:%lu}\n", MG_ESC("message"), 42);
    } else {
      mg_http_reply(c, 500, "", "Tick: %llu", hal_get_tick());
    }
  }
}

void mongoose_init(USART_TypeDef *uart) {
${MONGOOSE_INIT}
  mg_log_set_fn(log_fn, uart);
  if (!MG_ENABLE_TCPIP_DRIVER_INIT) return;  // No network, see mongoose_config.h
  mg_mgr_init(&s_mgr);
  mg_http_listen(&s_mgr, "http://0.0.0.0", http_ev_handler, NULL);
}

void mongoose_poll(void) {
  if (MG_ENABLE_TCPIP_DRIVER_INIT) mg_mgr_poll(&s_mgr, 0);
}
