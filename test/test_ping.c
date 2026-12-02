#include <assert.h>
#include <string.h>
#include "rtl837x_common.h"
#include "uip.h"
#include "uip_arp.h"
#include "ntp.h"
#include "ping.h"

#define IP ((struct uip_icmpip_hdr *)(uip_buf + UIP_LLH_LEN))

uint8_t uip_buf[UIP_CONF_BUFFER_ALLOC_SIZE];
uint16_t uip_len;
uip_ipaddr_t uip_hostaddr;
volatile uint32_t ticks;
struct dns_state dns_state;
struct ntp_state ntp_state;

static uint8_t arp_ready;
static uint16_t tx_count;

void dns_lookup(void)
{
	dns_state.status = DNS_PENDING;
}

void uip_arp_out(void)
{
	struct uip_eth_hdr *eth = (struct uip_eth_hdr *)(uip_buf + RTL_FRAME_DESC_SIZE);
	eth->type = HTONS(arp_ready ? UIP_ETHTYPE_IP : UIP_ETHTYPE_ARP);
}

void tcpip_output(void)
{
	tx_count++;
}

int main(void)
{
	const uint8_t target[] = {192, 168, 1, 20};
	struct uip_icmpip_hdr request;
	uip_ipaddr(uip_hostaddr, 192, 168, 1, 1);

	assert(ping_start(target, 3, 0));
	assert(!ping_start(target, 1, 0));
	ping_poll();
	assert(tx_count == 1 && ping_result.sent == 0);

	arp_ready = 1;
	ticks += CLOCK_SECOND;
	ping_poll();
	assert(tx_count == 2 && ping_result.sent == 1);
	assert(IP->type == 8 && IP->proto == UIP_PROTO_ICMP && IP->seqno == HTONS(1));
	assert(memcmp(IP->destipaddr, target, 4) == 0);
	request = *IP;
	IP->type = 0;
	uip_ipaddr_copy(IP->destipaddr, uip_hostaddr);
	memcpy(IP->srcipaddr, target, 4);
	IP->seqno = HTONS(2);
	uip_len = UIP_LLH_LEN + uip_len;
	ticks += 3;
	ping_reply();
	assert(ping_result.received == 0);
	IP->seqno = request.seqno;
	ping_reply();
	ping_reply();
	assert(ping_result.received == 1 && ping_result.min_ms == 15);
	assert(ping_result.max_ms == 15 && ping_result.total_ms == 15);

	ticks += CLOCK_SECOND - 3;
	ping_poll();
	assert(ping_result.sent == 2 && ping_result.lost == 0);
	ticks += CLOCK_SECOND;
	ping_poll();
	assert(ping_result.sent == 3 && ping_result.lost == 1);
	ticks += CLOCK_SECOND;
	ping_poll();
	assert(ping_result.status == PING_DONE && ping_result.lost == 2);

	assert(ping_start((const uint8_t *)"switch.example", 4, 1));
	assert(ping_result.status == PING_RESOLVING);
	memcpy(dns_state.addr, target, 4);
	dns_state.status = DNS_DONE;
	ping_poll();
	assert(ping_result.status == PING_RUNNING && ping_result.sent == 1);
	ping_stop();
	ticks += CLOCK_SECOND;
	ping_poll();
	assert(ping_result.status == PING_STOPPED && ping_result.sent == 1 && !ping_result.lost);

	assert(ping_start((const uint8_t *)"switch.example", 4, 1));
	dns_state.status = DNS_FAILED;
	ping_poll();
	assert(ping_result.status == PING_DNS_FAILED && !ping_result.sent);
	return 0;
}
