#ifndef _DHCP_H_
#define _DHCP_H_

#include "uipopt.h"
#include <stdint.h>

#define DHCPC_SERVER_PORT	67
#define DHCPC_CLIENT_PORT	68

#define DHCP_OFF		0
#define DHCP_START		1
#define DHCP_DISCOVER_SENT	2
#define DHCP_REQUEST_SENT	3
#define DHCP_LEASING		4

void dhcp_start(void) __banked;
void dhcp_stop(void) __banked;
// void dhcp_periodic(void) __banked;
void dhcp_callback(uint16_t lport) __banked;

#define DHCPD_POOL_MAX 8
extern __xdata uint8_t dhcpd_pool_first, dhcpd_pool_count;
extern __xdata struct uip_udp_conn * __xdata dhcpd_conn;
uint8_t dhcpd_start(void) __banked;
void dhcpd_stop(void) __banked;
void dhcpd_tick(void) __banked;
uint8_t dhcpd_set_pool(uint8_t first, __xdata uint8_t count) __banked;
void dhcpd_callback(void) __banked;
void dhcpd_show(void) __banked;

struct dhcp_state {
	uint8_t state;
	uint32_t transaction_id;
	uint16_t dhcp_timer;
	uint16_t opt_ptr;
	uint8_t current_ip[4];
	uint8_t server[4];
	uint8_t router[4];
	uint8_t subnet[4];
	uint8_t dns[4];
	uint8_t broadcast[4];
	uint32_t lease;
	uint32_t rebind;
	uint32_t renewal;

	__xdata struct uip_udp_conn *conn;
};

typedef struct dhcp_state uip_udp_appstate_t;

#endif
