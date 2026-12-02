#ifndef _WOL_H_
#define _WOL_H_

#include <stdint.h>

#define WOL_HOST_MAX 8
#define WOL_NAME_HEX_MAX 62
#define WOL_MANAGEMENT_VLAN 0xffff
#define WOL_NO_TIME 0xffff

struct wol_host {
	uint8_t mac[6];
	uint16_t vlan;
	uint16_t minute;
	uint16_t last_day;
	char name_hex[WOL_NAME_HEX_MAX + 1];
};

extern __xdata struct wol_host wol_hosts[WOL_HOST_MAX];

void wol_init(void) __banked;
void wol_tick(void) __banked __reentrant;
void wol_send(const __xdata uint8_t *mac, uint16_t vlan) __banked __reentrant;

#endif
