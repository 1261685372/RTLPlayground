#include <assert.h>
#include <string.h>
#include "rtl837x_common.h"
#include "ntp.h"
#include "wol.h"

struct ntp_state ntp_state;
struct uip_eth_addr uip_ethaddr = {{2, 1, 2, 3, 4, 5}};
uint16_t management_vlan = 42;
uint8_t sfr_data[4];

static const uint8_t target[6] = {2, 10, 20, 30, 40, 50};
static uint32_t local_time;
static uint16_t last_vlan;
static unsigned sent;

uint32_t ntp_local_time(void)
{
	return local_time;
}

int8_t vlan_get(uint16_t vlan)
{
	sfr_data[0] = vlan == 23 ? 2 : 0;
	return 0;
}

void tcpip_output_vlan(uint8_t *buf, uint16_t len, uint16_t vlan)
{
	const uint8_t *frame = buf + RTL_FRAME_DESC_SIZE;

	assert(len == 116 && frame[12] == 0x08 && frame[13] == 0x42);
	assert(!memcmp(frame + 6, uip_ethaddr.addr, 6));
	for (unsigned i = 0; i < 6; i++)
		assert(frame[i] == 0xff && frame[14 + i] == 0xff);
	for (unsigned i = 0; i < 16; i++)
		assert(!memcmp(frame + 20 + i * 6, target, 6));
	last_vlan = vlan;
	sent++;
}

int main(void)
{
	wol_init();
	/* The manual path can run before the clock is synchronized. */
	wol_send(target, 0);
	assert(sent == 1 && last_vlan == 0);

	memcpy(wol_hosts[0].mac, target, sizeof(target));
	strcpy(wol_hosts[0].name_hex, "74657374");
	wol_hosts[0].minute = 123;
	wol_hosts[0].vlan = WOL_MANAGEMENT_VLAN;
	wol_hosts[1] = wol_hosts[0];
	wol_hosts[1].minute = WOL_NO_TIME;
	local_time = 123 * 60;
	wol_tick();
	assert(sent == 1);

	ntp_state.synced = 1;
	wol_tick();
	assert(sent == 2 && last_vlan == 42);
	local_time++;
	wol_tick();
	assert(sent == 2);

	local_time += 86400UL;
	wol_hosts[0].vlan = 24;
	wol_tick();
	assert(sent == 2);
	wol_hosts[0].vlan = 23;
	wol_tick();
	assert(sent == 3 && last_vlan == 23);
	local_time -= 86400UL;
	wol_tick();
	assert(sent == 3);
	return 0;
}
