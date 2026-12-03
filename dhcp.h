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

#define DHCPD_POOL_MAX 254
#define DHCPD_POOL_DEFAULT 8
#define DHCPD_OPTION43_MAX 32
struct dhcpd_config {
	uint8_t vlan_hi, vlan_lo;
	uint8_t lease_hi, lease_lo;
	uint8_t address[4], gateway[4], dns[2][4];
	uint8_t first, count, option43_mode;
	uint8_t option43[DHCPD_OPTION43_MAX];
};
#define DHCPD_CONFIG_HEADER 23
extern __xdata struct dhcpd_config dhcpd_config;
extern __xdata uint8_t dhcpd_option43_len;
extern __xdata uint16_t dhcpd_vlan;
uint8_t dhcpd_configure(const __xdata uint8_t *encoded) __banked;
uint8_t dhcpd_input(void) __banked;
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
