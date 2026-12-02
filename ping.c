#include "rtl837x_common.h"
#include "uip/uip.h"
#include "uip/uip_arp.h"
#include "dns.h"
#include "ntp.h"
#include "ping.h"

#pragma codeseg BANK4
#pragma constseg BANK4

#define PING_IP_LEN (UIP_IPH_LEN + 8)
#define PING_IP ((__xdata struct uip_icmpip_hdr *)&uip_buf[UIP_LLH_LEN])
#define PING_ETH ((__xdata struct uip_eth_hdr *)&uip_buf[UIP_LLH_LEN - ETHER_HEADER_SIZE])
#define PING_ARP_TRIES 3

__xdata struct ping_result ping_result;
static __xdata uint8_t ping_target[4];
static __xdata uint16_t ping_count;
static __xdata uint16_t ping_id;
static __xdata uint8_t ping_waiting;
static __xdata uint8_t ping_arp_tries;
static __xdata struct timer ping_timer;
static __xdata struct timer ping_clock;

static void ping_run(void)
{
	/* The management interface sends to unicast IPv4 destinations. */
	if (!ping_target[0] || ping_target[0] == 127 || ping_target[0] >= 224
	    || !(uip_hostaddr[0] | uip_hostaddr[1])) {
		ping_result.status = PING_UNREACHABLE;
		return;
	}
	ping_result.status = PING_RUNNING;
	timer_set(&ping_timer, 0);
}

uint8_t ping_start(const __xdata uint8_t *target, uint16_t count, uint8_t hostname) __banked __reentrant
{
	uint8_t len = 0;
	if (!count || ping_result.status == PING_RUNNING || ping_result.status == PING_RESOLVING)
		return 0;
	if (hostname) {
		if (dns_state.status == DNS_PENDING || ntp_state.phase == NTP_RESOLVE)
			return 0;
		while (target[len] && target[len] != ' ') {
			uint8_t c = target[len];
			if (len >= DNS_NAME_LEN - 1 ||
			    !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
			      (c >= '0' && c <= '9') || c == '-' || c == '.'))
				return 0;
			len++;
		}
		if (!len)
			return 0;
	}
	memset(&ping_result, 0, sizeof(ping_result));
	ping_count = count;
	ping_id++;
	ping_waiting = 0;
	ping_arp_tries = 0;
	if (hostname) {
		memcpy(dns_state.name, target, len);
		dns_state.name[len] = 0;
		dns_state.verbose = 0;
		ping_result.status = PING_RESOLVING;
		dns_lookup();
	} else {
		memcpy(ping_target, target, sizeof(ping_target));
		ping_run();
	}
	return 1;
}

void ping_stop(void) __banked
{
	if (ping_result.status == PING_RESOLVING) {
		if (dns_state.conn) {
			uip_udp_remove(dns_state.conn);
			dns_state.conn = 0;
		}
		dns_state.status = DNS_IDLE;
	} else if (ping_result.status != PING_RUNNING) {
		return;
	}
	ping_waiting = 0;
	ping_result.status = PING_STOPPED;
}

void ping_poll(void) __banked
{
	if (ping_result.status == PING_RESOLVING) {
		if (dns_state.status == DNS_PENDING)
			return;
		if (dns_state.status != DNS_DONE) {
			ping_result.status = PING_DNS_FAILED;
			return;
		}
		memcpy(ping_target, dns_state.addr, sizeof(ping_target));
		ping_run();
	}
	if (ping_result.status != PING_RUNNING || !timer_expired(&ping_timer))
		return;

	if (ping_waiting) {
		ping_result.lost++;
		ping_waiting = 0;
	}
	if (ping_result.sent == ping_count) {
		ping_result.status = PING_DONE;
		return;
	}

	memset(PING_IP, 0, PING_IP_LEN);
	PING_IP->vhl = 0x45;
	PING_IP->len[1] = PING_IP_LEN;
	PING_IP->ttl = UIP_TTL;
	PING_IP->proto = UIP_PROTO_ICMP;
	uip_ipaddr_copy(PING_IP->srcipaddr, uip_hostaddr);
	memcpy(PING_IP->destipaddr, ping_target, sizeof(ping_target));
	PING_IP->type = 8;
	PING_IP->id = HTONS(ping_id);
	PING_IP->seqno = HTONS(ping_result.sent + 1);
	uip_len = PING_IP_LEN;
	uip_arp_out();

	timer_set(&ping_timer, CLOCK_SECOND);
	if (PING_ETH->type == HTONS(UIP_ETHTYPE_IP)) {
		ping_arp_tries = 0;
		ping_result.sent++;
		ping_waiting = 1;
	} else if (ping_arp_tries++ >= PING_ARP_TRIES) {
		ping_result.status = PING_UNREACHABLE;
		return;
	}
	/* Transmit through the management VLAN with ASIC checksum offload. */
	tcpip_output();
}

void ping_reply(void) __banked
{
	uint16_t elapsed;
	if (!ping_waiting || uip_len < UIP_LLH_LEN + PING_IP_LEN ||
	    PING_IP->vhl != 0x45 || PING_IP->proto != UIP_PROTO_ICMP ||
	    PING_IP->len[0] || PING_IP->len[1] != PING_IP_LEN ||
	    (PING_IP->ipoffset[0] & 0x3f) || PING_IP->ipoffset[1] ||
	    PING_IP->type || PING_IP->icode ||
	    PING_IP->id != HTONS(ping_id) || PING_IP->seqno != HTONS(ping_result.sent) ||
	    !uip_ipaddr_cmpx(PING_IP->destipaddr, uip_hostaddr) ||
	    memcmp(PING_IP->srcipaddr, ping_target, sizeof(ping_target)))
		return;

	timer_set(&ping_clock, 0);
	elapsed = ping_clock.start - ping_timer.start;
	if (elapsed >= CLOCK_SECOND)
		return;
	elapsed *= 1000 / CLOCK_SECOND;
	ping_waiting = 0;
	if (!ping_result.received || elapsed < ping_result.min_ms)
		ping_result.min_ms = elapsed;
	if (elapsed > ping_result.max_ms)
		ping_result.max_ms = elapsed;
	ping_result.received++;
	ping_result.total_ms += elapsed;
	if (ping_result.sent == ping_count)
		ping_result.status = PING_DONE;
}
