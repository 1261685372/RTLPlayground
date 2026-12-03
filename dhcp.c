/*
 * This is a DHCP client implementation for the RTL837x-based switches
 */

// #define REGDBG
// #define DEBUG

#include <stdint.h>
#include "rtl837x_sfr.h"
#include "rtl837x_common.h"
#include "dhcp.h"
#include "dns.h"
#include "uip.h"
#include "uip/uip.h"
#include "uip/uip_arp.h"
#include "timer.h"

__xdata struct dhcp_state dhcp_state;
static __xdata struct timer dhcp_second;
__xdata uip_ipaddr_t server;

#define DHCP_HW_TYPE_ETH	1

#define DHCP_SUBNET_MASK 	1
#define DHCP_SUBNET_MASK_LEN 	4
#define DHCP_ROUTER	 	3
#define DHCP_ROUTER_LEN 	4
#define DHCP_DNS	 	6
#define DHCP_DNS_LEN	 	4
#define DHCP_BROADCAST 		28
#define DHCP_BROADCAST_LEN	4
#define DHCP_SERVER_ID		54
#define DHCP_SERVER_ID_LEN	4
#define DHCP_MESSAGE_TYPE 	53
#define DHCP_MESSAGE_TYPE_LEN	1
#define DHCP_MESSAGE_DISCOVER	1
#define DHCP_MESSAGE_OFFER	2
#define DHCP_MESSAGE_REQUEST	3
#define DHCP_MESSAGE_ACK	5
#define DHCP_LEASE 		51
#define DHCP_LEASE_LEN		4
#define DHCP_RENEWAL 		58
#define DHCP_RENEWAL_LEN	4
#define DHCP_REBIND 		59
#define DHCP_REBIND_LEN		4
#define DHCP_CLIENT_ID		61
#define DHCP_CLIENT_ID_LEN	7
#define DHCP_HOSTNAME		12
#define DHCP_REQUEST_IP		50
#define DHCP_REQUEST_IP_LEN	4
#define DHCP_PARAMS		55
#define DHCP_PARAM_SUBNET	1
#define DHCP_PARAM_ROUTER	3
#define DHCP_PARAM_DNS		6
#define DHCP_END		255
#define DHCP_MESSAGE_DECLINE	4
#define DHCP_MESSAGE_NAK	6
#define DHCP_MESSAGE_RELEASE	7
#define DHCP_VENDOR_OPTIONS	43
#define DHCPD_OFFER_HOLD		30
#define DHCPD_DECLINE_HOLD	600

struct dhcpd_lease {
	uint8_t mac[6];
	uint16_t remaining;
};

static __xdata struct dhcpd_lease dhcpd_leases[DHCPD_POOL_MAX];
__xdata struct uip_udp_conn * __xdata dhcpd_conn;
__xdata uint8_t dhcpd_pool_first = 100, dhcpd_pool_count = DHCPD_POOL_DEFAULT;
__xdata uint16_t dhcpd_vlan;
__xdata struct dhcpd_config dhcpd_config = {
	.lease_hi = 3600 >> 8, .lease_lo = 3600 & 255,
	.first = 100, .count = DHCPD_POOL_DEFAULT
};
__xdata uint8_t dhcpd_option43_len;
static __xdata uip_ipaddr_t dhcpd_saved_host;
static __xdata uip_ipaddr_t dhcpd_host;
extern __xdata uint16_t management_vlan, rx_packet_vlan;

#pragma codeseg BANK3
#pragma constseg BANK3

#ifdef RTLP_HOST_TEST
#pragma pack(push, 1)
#endif
struct dhcp_pkt {
	uint8_t type;
	uint8_t hw;
	uint8_t hw_len;
	uint8_t hops;
	uint32_t tid;
	uint16_t delay;
	uint16_t flags;
	uint8_t client_ip[4];
	uint8_t your_ip[4];
	uint8_t next_server_ip[4];
	uint8_t relay_ip[4];
	uint8_t client_addr[6];
	uint8_t client_pad[10];
	uint8_t server_name[64];
	uint8_t file[128];
	uint8_t cookie[4];
};
#ifdef RTLP_HOST_TEST
#pragma pack(pop)
#endif

#define DHCP_P ((__xdata struct dhcp_pkt *)uip_appdata)
#define DHCP_OPT ((__xdata uint8_t *)(uip_appdata) + sizeof (struct dhcp_pkt))

__xdata uint32_t long_value;


void dhcp_print_ip(__xdata uint8_t *a)
{
	itoa(a[0]); write_char('.');
	itoa(a[1]); write_char('.');
	itoa(a[2]); write_char('.');
	itoa(a[3]);
}


void dhcp_prepare_request(void)
{
	DHCP_P->type = 1;
	DHCP_P->hw = DHCP_HW_TYPE_ETH;
	DHCP_P->hw_len = 6;
	DHCP_P->hops = 0;

	DHCP_P->tid = dhcp_state.transaction_id;
	DHCP_P->delay = HTONS(0);
	DHCP_P->flags = 0;
	// Clear fields client_ip to bootp_file
	memset(DHCP_P->client_ip, 0, 224);
	memcpy(DHCP_P->client_addr, uip_ethaddr.addr, 6);
	DHCP_P->cookie[0] = 0x63;
	DHCP_P->cookie[1] = 0x82;
	DHCP_P->cookie[2] = 0x53;
	DHCP_P->cookie[3] = 0x63;
}


void dhcp_addopt_client_id(void)
{
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_CLIENT_ID;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_CLIENT_ID_LEN;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_HW_TYPE_ETH;
	memcpy(&DHCP_OPT[dhcp_state.opt_ptr], uip_ethaddr.addr, 6);
	dhcp_state.opt_ptr += 6;
}


void dhcp_addopt_hostname(void)
{
	uint8_t len = 0;
	while (hostname[len])
		len++;
	if (!len)
		return;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_HOSTNAME;
	DHCP_OPT[dhcp_state.opt_ptr++] = len;
	memcpy(&DHCP_OPT[dhcp_state.opt_ptr], hostname, len);
	dhcp_state.opt_ptr += len;
}


void dhcp_addopt_request_ip(void)
{
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_REQUEST_IP;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_REQUEST_IP_LEN;
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.current_ip[0];
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.current_ip[1];
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.current_ip[2];
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.current_ip[3];
}


void dhcp_addopt_server_id(void)
{
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_SERVER_ID;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_SERVER_ID_LEN;
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.server[0];
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.server[1];
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.server[2];
	DHCP_OPT[dhcp_state.opt_ptr++] = dhcp_state.server[3];
}


void dhcp_send_discover(void)
{
	dhcp_prepare_request();

	dhcp_state.opt_ptr = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_MESSAGE_TYPE;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_MESSAGE_TYPE_LEN;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_MESSAGE_DISCOVER;

	dhcp_addopt_client_id();
	dhcp_addopt_request_ip();
	dhcp_addopt_hostname();

	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAMS;
	DHCP_OPT[dhcp_state.opt_ptr++] = 3;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAM_SUBNET;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAM_ROUTER;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAM_DNS;

	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_END;
	// Padding to 300 bytes
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;

	uip_udp_send(sizeof(struct dhcp_pkt) + dhcp_state.opt_ptr);
	dhcp_state.state = DHCP_DISCOVER_SENT;
	timer_set(&dhcp_second, SYS_TICK_HZ);
	dhcp_state.dhcp_timer = 30; // Timeout for discover
}


void dhcp_send_request(void)
{
	dhcp_prepare_request();

	dhcp_state.opt_ptr = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_MESSAGE_TYPE;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_MESSAGE_TYPE_LEN;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_MESSAGE_REQUEST;

	dhcp_addopt_client_id();
	dhcp_addopt_request_ip();
	dhcp_addopt_server_id();
	dhcp_addopt_hostname();

	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAMS;
	DHCP_OPT[dhcp_state.opt_ptr++] = 3;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAM_SUBNET;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAM_ROUTER;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_PARAM_DNS;

	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_END;
	// Padding to 300 bytes
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = 0;

	uip_udp_send(sizeof(struct dhcp_pkt) + dhcp_state.opt_ptr);
	dhcp_state.state = DHCP_REQUEST_SENT;
	timer_set(&dhcp_second, SYS_TICK_HZ);
	dhcp_state.dhcp_timer = 30; // Timeout for request
}


void ip_opt(__xdata uint8_t * ip)
{
	dhcp_state.opt_ptr++;
	uint8_t len = DHCP_OPT[dhcp_state.opt_ptr++];
	if (len >= 4)
		memcpy(ip, &DHCP_OPT[dhcp_state.opt_ptr], 4);
	 // There may be more than one IP option, such as 2 DNS servers advertised
	dhcp_state.opt_ptr += len;
}


uint8_t long_opt(void)
{
	dhcp_state.opt_ptr++;
	uint8_t len = DHCP_OPT[dhcp_state.opt_ptr++];
	if (len < 4) {
		dhcp_state.opt_ptr += len;
		return 0;
	}
	long_value =  DHCP_OPT[dhcp_state.opt_ptr++];
	long_value <<= 8;
	long_value |= DHCP_OPT[dhcp_state.opt_ptr++];
	long_value <<= 8;
	long_value |= DHCP_OPT[dhcp_state.opt_ptr++];
	long_value <<= 8;
	long_value |= DHCP_OPT[dhcp_state.opt_ptr++];
	dhcp_state.opt_ptr += len - 4;
	return 1;
}


void parse_opts(void)
{
	while (DHCP_OPT[dhcp_state.opt_ptr] && DHCP_OPT[dhcp_state.opt_ptr] != DHCP_END) {
		switch(DHCP_OPT[dhcp_state.opt_ptr]) {
		case DHCP_SUBNET_MASK:
			ip_opt(&dhcp_state.subnet[0]);
			break;
		case DHCP_ROUTER:
			ip_opt(&dhcp_state.router[0]);
			break;
		case DHCP_DNS:
			ip_opt(&dhcp_state.dns[0]);
			break;
		case DHCP_SERVER_ID:
			ip_opt(&dhcp_state.server[0]);
			break;
		case DHCP_BROADCAST:
			ip_opt(&dhcp_state.broadcast[0]);
			break;
		case DHCP_LEASE:
			if (long_opt())
				dhcp_state.lease = long_value;
			break;
		case DHCP_REBIND:
			if (long_opt())
				dhcp_state.rebind = long_value;
			break;
		case DHCP_RENEWAL:
			if (long_opt())
				dhcp_state.renewal = long_value;
			break;
		case DHCP_END:
			break;
		default:
			print_string("Unknown DHCP option: "); print_byte(DHCP_OPT[dhcp_state.opt_ptr]); write_char('\n');
			dhcp_state.opt_ptr++;
			dhcp_state.opt_ptr += DHCP_OPT[dhcp_state.opt_ptr];
			dhcp_state.opt_ptr++;
		}
	}
}


void parse_dhcp(void)
{
	if (DHCP_P->tid != dhcp_state.transaction_id)
		return;
	if (DHCP_P->cookie[0] != 0x63 || DHCP_P->cookie[1] != 0x82 || DHCP_P->cookie[2] != 0x53 || DHCP_P->cookie[3] != 0x63)
		return;

	dhcp_state.opt_ptr = 0;
	if (DHCP_OPT[dhcp_state.opt_ptr++] != DHCP_MESSAGE_TYPE || DHCP_OPT[dhcp_state.opt_ptr++] != DHCP_MESSAGE_TYPE_LEN)
		return;
	if (DHCP_OPT[dhcp_state.opt_ptr] == DHCP_MESSAGE_OFFER) {
		dhcp_state.opt_ptr++;
		dhcp_state.current_ip[0] = DHCP_P->your_ip[0];
		dhcp_state.current_ip[1] = DHCP_P->your_ip[1];
		dhcp_state.current_ip[2] = DHCP_P->your_ip[2];
		dhcp_state.current_ip[3] = DHCP_P->your_ip[3];
		parse_opts();
		print_string("DHCP offer received for IP "); dhcp_print_ip(dhcp_state.current_ip);
		write_char('\n');
		dhcp_send_request();
	} else if (DHCP_OPT[dhcp_state.opt_ptr++] == DHCP_MESSAGE_ACK) {
		parse_opts();
		print_string("DHCP ACK, our IP is "); dhcp_print_ip(dhcp_state.current_ip);
		write_char('\n');
		print_string("DHCP netmask "); dhcp_print_ip(dhcp_state.subnet);
		write_char('\n');
		print_string("DHCP gateway "); dhcp_print_ip(dhcp_state.router);
		write_char('\n');
		print_string("DHCP lease-time ");
		print_long(dhcp_state.lease);
		write_char('\n');
		uip_ipaddr(&uip_hostaddr, dhcp_state.current_ip[0], dhcp_state.current_ip[1], dhcp_state.current_ip[2], dhcp_state.current_ip[3]);
		uip_ipaddr(&uip_draddr, dhcp_state.router[0], dhcp_state.router[1], dhcp_state.router[2], dhcp_state.router[3]);
		uip_ipaddr(&uip_netmask, dhcp_state.subnet[0], dhcp_state.subnet[1], dhcp_state.subnet[2], dhcp_state.subnet[3]);
		/* T1 is optional. Without it the renewal time stays zero, which
		 * makes dhcp_timer zero, and the callback then sends a REQUEST on
		 * every pass through LEASING: client and server trade REQUEST and
		 * ACK as fast as the round trip allows. RFC 2131 has the client
		 * renew at half the lease when the server does not say, and if
		 * there is no lease either, pick something rather than zero. Only
		 * filled in when absent, so a server that asks for a short renewal
		 * still gets it. */
		if (!dhcp_state.renewal)
			dhcp_state.renewal = dhcp_state.lease / 2;
		if (!dhcp_state.renewal)
			dhcp_state.renewal = 60;
		dhcp_state.state = DHCP_LEASING;
		timer_set(&dhcp_second, SYS_TICK_HZ);
		dhcp_state.dhcp_timer = dhcp_state.renewal > 0xffff ? 0xffff : dhcp_state.renewal;
	}
}


void dhcp_start(void) __banked
{
	if (dhcpd_conn)
		return;
	/* Starting twice would leave the first socket bound: uip_udp_new() takes
	 * the next free slot while the old one keeps port 68, and dhcp_callback()
	 * matches on that port rather than on the connection, so every leftover
	 * runs the state machine too and the timers count down once per socket. */
	if (dhcp_state.state != DHCP_OFF)
		dhcp_stop();
	uip_ipaddr(server, 255,255,255,255);
	dhcp_state.conn = uip_udp_new(&server, HTONS(DHCPC_SERVER_PORT));
	dhcp_state.current_ip[0] = dhcp_state.current_ip[1] = dhcp_state.current_ip[2] = dhcp_state.current_ip[3] = 0;
	if(dhcp_state.conn) {
		uip_udp_bind(dhcp_state.conn, HTONS(DHCPC_CLIENT_PORT));
	} else {
		print_string("dhcp_start failed to set up socket\n");
		return;
	}
	get_random_32();
	// Workaround SDCC bug 4070: dhcp_state.transaction_id = SFR_DATA_U32;
	__xdata uint8_t *tid = (__xdata uint8_t *)&dhcp_state.transaction_id;
	*tid++ = SFR_DATA_24;
	*tid++ = SFR_DATA_16;
	*tid++ = SFR_DATA_8;
	*tid = SFR_DATA_0;
	dhcp_state.state = DHCP_START;
}


void dhcp_stop(void) __banked
{
	uip_udp_remove(dhcp_state.conn);
	dhcp_state.state = DHCP_OFF;
}


void dhcp_callback(uint16_t lport) __banked
{
	if (lport != HTONS(DHCPC_CLIENT_PORT)) // Is this call for us? If not, ignore it
		return;
	if (!dhcp_state.state)
		return;
	if (uip_closed()) {
		print_string("Closed\n");
		return;
	} else if (uip_newdata()) {
		parse_dhcp();
	} else {
		if (dhcp_state.state == DHCP_START) {
			dhcp_send_discover();
		} else if (timer_expired(&dhcp_second)) {
			timer_reset(&dhcp_second);
			dhcp_state.dhcp_timer--;
		}
		if (!dhcp_state.dhcp_timer) {
			switch (dhcp_state.state) {
			case DHCP_DISCOVER_SENT:
				dhcp_send_discover();
				break;
			case DHCP_LEASING:
			case DHCP_REQUEST_SENT:
				dhcp_send_request();
				break;
			default:
				print_string("UNKNOWN STATE\n");
			}
		}
	}

	// By default we do not send anything out
	uip_len = 0;
}

static uint8_t dhcpd_has_ip(const __xdata uint8_t *address)
{
	return address[0] | address[1] | address[2] | address[3];
}

static const __xdata uint8_t *dhcpd_address(const __xdata struct dhcpd_config *config)
{
	if (dhcpd_has_ip(config->address))
		return config->address;
	return (const __xdata uint8_t *)uip_hostaddr;
}

static const __xdata uint8_t *dhcpd_gateway(const __xdata struct dhcpd_config *config)
{
	if (dhcpd_has_ip(config->gateway))
		return config->gateway;
	return (const __xdata uint8_t *)uip_draddr;
}

static uint8_t dhcpd_pool_valid(const __xdata struct dhcpd_config *config)
{
	static const __xdata uint8_t * __xdata addr, * __xdata router;
	static __xdata uint8_t reserved;
	if (!config->first || !config->count || config->count > 255 - config->first)
		return 0;

	addr = dhcpd_address(config);
	router = dhcpd_gateway(config);
	if (dhcpd_has_ip(config->gateway)) {
		if (memcmp(addr, config->gateway, 3) || !config->gateway[3] ||
		    config->gateway[3] == 255 || config->gateway[3] == addr[3])
			return 0;
	}
	reserved = (uint8_t)(addr[3] - config->first) < config->count;
	if (!memcmp(addr, router, 3) && addr[3] != router[3] &&
	    (uint8_t)(router[3] - config->first) < config->count)
		reserved++;
	return config->count > reserved;
}

static uint8_t dhcpd_hex(uint8_t ch)
{
	if (ch >= '0' && ch <= '9')
		return ch - '0';
	ch |= 0x20;
	return ch >= 'a' && ch <= 'f' ? ch - 'a' + 10 : 255;
}

uint8_t dhcpd_configure(const __xdata uint8_t *encoded) __banked
{
	static __xdata struct dhcpd_config candidate;
	static __xdata uint8_t len;
	static __xdata uint8_t hi;
	static __xdata uint8_t lo;
	static const __xdata uint8_t * __xdata input;
	static __xdata uint16_t vid;
	input = encoded;
	len = 0;
	while (*input && *input != ' ') {
		if (len == sizeof(candidate))
			return 0;
		hi = dhcpd_hex(*input++);
		if (!*input)
			return 0;
		lo = dhcpd_hex(*input++);
		if (hi > 15 || lo > 15)
			return 0;
		((__xdata uint8_t *)&candidate)[len++] = (hi << 4) | lo;
	}
	vid = ((uint16_t)candidate.vlan_hi << 8) | candidate.vlan_lo;
	if (len < DHCPD_CONFIG_HEADER || vid > 4094 ||
	    (!candidate.lease_hi && !candidate.lease_lo) ||
	    candidate.option43_mode > 2 ||
	    (!!candidate.option43_mode != (len > DHCPD_CONFIG_HEADER)) ||
	    !dhcpd_pool_valid(&candidate))
		return 0;
	if (candidate.option43_mode == 2) {
		for (uint8_t i = 0; i < len - DHCPD_CONFIG_HEADER; i++)
			if (candidate.option43[i] < 32 || candidate.option43[i] > 126)
				return 0;
	}
	if (dhcpd_conn &&
	    (candidate.first != dhcpd_config.first || candidate.count != dhcpd_config.count ||
	     vid != (((uint16_t)dhcpd_config.vlan_hi << 8) | dhcpd_config.vlan_lo) ||
	     memcmp(candidate.address, dhcpd_config.address, 4)))
		return 0;
	if (candidate.first != dhcpd_config.first || candidate.count != dhcpd_config.count)
		memset(dhcpd_leases, 0, sizeof(dhcpd_leases));
	memcpy(&dhcpd_config, &candidate, len);
	dhcpd_option43_len = len - DHCPD_CONFIG_HEADER;
	dhcpd_pool_first = dhcpd_config.first;
	dhcpd_pool_count = dhcpd_config.count;
	return 1;
}

void dhcpd_show(void) __banked
{
	print_string(dhcpd_conn ? "DHCP server on, pool ." : "DHCP server off, pool .");
	itoa(dhcpd_pool_first);
	print_string(" through .");
	itoa(dhcpd_pool_first + dhcpd_pool_count - 1);
	write_char('\n');
}

uint8_t dhcpd_set_pool(uint8_t first, __xdata uint8_t count) __banked
{
	static __xdata uint8_t prior_first, prior_count;
	if (dhcpd_conn)
		return 0;
	prior_first = dhcpd_config.first;
	prior_count = dhcpd_config.count;
	dhcpd_config.first = first;
	dhcpd_config.count = count;
	if (!dhcpd_pool_valid(&dhcpd_config)) {
		dhcpd_config.first = prior_first;
		dhcpd_config.count = prior_count;
		return 0;
	}
	if (first != prior_first || count != prior_count)
		memset(dhcpd_leases, 0, sizeof(dhcpd_leases));
	dhcpd_pool_first = first;
	dhcpd_pool_count = count;
	return 1;
}

uint8_t dhcpd_start(void) __banked
{
	static __xdata uint16_t vid;
	static const __xdata uint8_t * __xdata address;
	if (dhcpd_conn)
		return 1;
	vid = ((uint16_t)dhcpd_config.vlan_hi << 8) | dhcpd_config.vlan_lo;
	if (!vid)
		vid = management_vlan;
	address = dhcpd_address(&dhcpd_config);
	if (dhcp_state.state != DHCP_OFF || !management_vlan || !vid ||
	    uip_netmask[0] != 0xffff || uip_netmask[1] != HTONS(0xff00) ||
	    !address[0] || address[0] >= 224 || !address[3] || address[3] == 255 ||
	    (vid == management_vlan && memcmp(address, uip_hostaddr, 4)) ||
	    !dhcpd_pool_valid(&dhcpd_config))
		return 0;

	uip_ipaddr(server, 255, 255, 255, 255);
	dhcpd_conn = uip_udp_new(&server, HTONS(DHCPC_CLIENT_PORT));
	if (!dhcpd_conn)
		return 0;
	uip_udp_bind(dhcpd_conn, HTONS(DHCPC_SERVER_PORT));
	if (dhcpd_vlan != vid || memcmp(dhcpd_host, address, 4))
		memset(dhcpd_leases, 0, sizeof(dhcpd_leases));
	dhcpd_vlan = vid;
	memcpy(dhcpd_host, address, 4);
	return 1;
}

void dhcpd_stop(void) __banked
{
	if (dhcpd_conn) {
		uip_udp_remove(dhcpd_conn);
		dhcpd_conn = 0;
	}
}

void dhcpd_tick(void) __banked
{
	for (uint8_t i = 0; i < dhcpd_pool_count; i++) {
		if (dhcpd_leases[i].remaining)
			dhcpd_leases[i].remaining--;
	}
}

static void dhcpd_option_ip(uint8_t code, const __xdata uint8_t * __xdata address)
{
	DHCP_OPT[dhcp_state.opt_ptr++] = code;
	DHCP_OPT[dhcp_state.opt_ptr++] = 4;
	memcpy(DHCP_OPT + dhcp_state.opt_ptr, address, 4);
	dhcp_state.opt_ptr += 4;
}

static void dhcpd_reply(uint8_t type, __xdata uint8_t slot, __xdata uint8_t unicast)
{
	static const __xdata uint8_t * __xdata router, * __xdata dns1;
	if (unicast)
		memcpy(dhcpd_conn->ripaddr, DHCP_P->client_ip, 4);

	/* Keep xid, flags, chaddr and the cookie from the request in uip_buf. */
	DHCP_P->type = 2;
	DHCP_P->hops = 0;
	DHCP_P->delay = 0;
	memset(DHCP_P->client_ip, 0, 16);
	memset(DHCP_P->client_pad, 0, 202);
	dhcp_state.opt_ptr = 0;
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_MESSAGE_TYPE;
	DHCP_OPT[dhcp_state.opt_ptr++] = 1;
	DHCP_OPT[dhcp_state.opt_ptr++] = type;
	dhcpd_option_ip(DHCP_SERVER_ID, (const __xdata uint8_t *)dhcpd_host);

	if (type != DHCP_MESSAGE_NAK) {
		memcpy(DHCP_P->your_ip, dhcpd_host, 3);
		DHCP_P->your_ip[3] = dhcpd_pool_first + slot;
		dhcpd_option_ip(DHCP_SUBNET_MASK, (const __xdata uint8_t *)uip_netmask);
		router = dhcpd_gateway(&dhcpd_config);
		if (dhcpd_has_ip(router) && !memcmp(router, dhcpd_host, 3) &&
		    router[3] && router[3] < 255 && memcmp(router, dhcpd_host, 4))
			dhcpd_option_ip(DHCP_ROUTER, router);
		dns1 = dhcpd_has_ip(dhcpd_config.dns[0]) ? dhcpd_config.dns[0] : dns_state.server[0];
		if (dhcpd_has_ip(dns1)) {
			dhcpd_option_ip(DHCP_DNS, dns1);
			if (dhcpd_has_ip(dhcpd_config.dns[1])) {
				DHCP_OPT[dhcp_state.opt_ptr - 5] = 8;
				memcpy(DHCP_OPT + dhcp_state.opt_ptr, dhcpd_config.dns[1], 4);
				dhcp_state.opt_ptr += 4;
			}
		} else if (dhcpd_has_ip(dhcpd_config.dns[1])) {
			dhcpd_option_ip(DHCP_DNS, dhcpd_config.dns[1]);
		}
		if (dhcpd_option43_len) {
			DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_VENDOR_OPTIONS;
			DHCP_OPT[dhcp_state.opt_ptr++] = dhcpd_option43_len;
			memcpy(DHCP_OPT + dhcp_state.opt_ptr, dhcpd_config.option43, dhcpd_option43_len);
			dhcp_state.opt_ptr += dhcpd_option43_len;
		}
		DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_LEASE;
		DHCP_OPT[dhcp_state.opt_ptr++] = 4;
		DHCP_OPT[dhcp_state.opt_ptr++] = 0;
		DHCP_OPT[dhcp_state.opt_ptr++] = 0;
		DHCP_OPT[dhcp_state.opt_ptr++] = dhcpd_config.lease_hi;
		DHCP_OPT[dhcp_state.opt_ptr++] = dhcpd_config.lease_lo;
	}
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_END;
	if (dhcp_state.opt_ptr < 60) {
		memset(DHCP_OPT + dhcp_state.opt_ptr, 0, 60 - dhcp_state.opt_ptr);
		dhcp_state.opt_ptr = 60;
	}
	uip_udp_send(sizeof(struct dhcp_pkt) + dhcp_state.opt_ptr);
}

void dhcpd_callback(void) __banked
{
	static const __xdata uint8_t * __xdata requested, * __xdata server_id;
	static __xdata uint16_t remaining;
	static __xdata uint8_t type, slot, free_slot, has_ciaddr, ended;
	static __xdata uint8_t server_slot, gateway_slot;
	static const __xdata uint8_t * __xdata router;

	if (!dhcpd_conn || uip_udp_conn != dhcpd_conn || !uip_newdata() ||
	    rx_packet_vlan != dhcpd_vlan || uip_datalen() <= sizeof(struct dhcp_pkt))
		return;
	if (DHCP_P->type != 1 || DHCP_P->hw != DHCP_HW_TYPE_ETH || DHCP_P->hw_len != 6 ||
	    DHCP_P->cookie[0] != 0x63 || DHCP_P->cookie[1] != 0x82 ||
	    DHCP_P->cookie[2] != 0x53 || DHCP_P->cookie[3] != 0x63 ||
	    DHCP_P->relay_ip[0] || DHCP_P->relay_ip[1] || DHCP_P->relay_ip[2] || DHCP_P->relay_ip[3] ||
	    (DHCP_P->client_addr[0] & 1) ||
	    !(DHCP_P->client_addr[0] | DHCP_P->client_addr[1] | DHCP_P->client_addr[2] |
	      DHCP_P->client_addr[3] | DHCP_P->client_addr[4] | DHCP_P->client_addr[5]))
		return;

	requested = 0;
	server_id = 0;
	type = 0;
	ended = 0;
	dhcp_state.opt_ptr = 0;
	remaining = uip_datalen() - sizeof(struct dhcp_pkt);
	while (remaining) {
		uint8_t code = DHCP_OPT[dhcp_state.opt_ptr++];
		remaining--;
		if (code == DHCP_END) {
			ended = 1;
			break;
		}
		if (!code)
			continue;
		if (!remaining)
			return;
		uint8_t length = DHCP_OPT[dhcp_state.opt_ptr++];
		remaining--;
		if (length > remaining)
			return;
		if (code == DHCP_MESSAGE_TYPE) {
			if (length != 1 || type)
				return;
			type = DHCP_OPT[dhcp_state.opt_ptr];
		} else if (code == DHCP_REQUEST_IP || code == DHCP_SERVER_ID) {
			if (length != 4)
				return;
			if (code == DHCP_REQUEST_IP)
				requested = DHCP_OPT + dhcp_state.opt_ptr;
			else
				server_id = DHCP_OPT + dhcp_state.opt_ptr;
		}
		dhcp_state.opt_ptr += length;
		remaining -= length;
	}
	if (!ended || (server_id && memcmp(server_id, dhcpd_host, 4)))
		return;

	slot = free_slot = DHCPD_POOL_MAX;
	server_slot = ((const __xdata uint8_t *)dhcpd_host)[3] - dhcpd_pool_first;
	router = dhcpd_gateway(&dhcpd_config);
	gateway_slot = memcmp(router, dhcpd_host, 3) ? DHCPD_POOL_MAX : router[3] - dhcpd_pool_first;
	for (uint8_t i = 0; i < dhcpd_pool_count; i++) {
		if (i == server_slot || i == gateway_slot)
			continue;
		if (!dhcpd_leases[i].remaining) {
			if (free_slot == DHCPD_POOL_MAX)
				free_slot = i;
		} else if (!memcmp(dhcpd_leases[i].mac, DHCP_P->client_addr, 6)) {
			slot = i;
			break;
		}
	}
	if (type == DHCP_MESSAGE_DISCOVER) {
		if (slot == DHCPD_POOL_MAX) {
			if (free_slot == DHCPD_POOL_MAX)
				return;
			slot = free_slot;
			memcpy(dhcpd_leases[slot].mac, DHCP_P->client_addr, 6);
			dhcpd_leases[slot].remaining = DHCPD_OFFER_HOLD;
		}
		dhcpd_reply(DHCP_MESSAGE_OFFER, slot, 0);
		return;
	}

	has_ciaddr = DHCP_P->client_ip[0] || DHCP_P->client_ip[1] ||
		DHCP_P->client_ip[2] || DHCP_P->client_ip[3];
	if (has_ciaddr && (type == DHCP_MESSAGE_REQUEST || type == DHCP_MESSAGE_RELEASE))
		requested = DHCP_P->client_ip;

	if (!requested)
		return;
	if (slot == DHCPD_POOL_MAX || requested[3] != dhcpd_pool_first + slot ||
	    memcmp(requested, dhcpd_host, 3)) {
		if (type == DHCP_MESSAGE_REQUEST && server_id)
			dhcpd_reply(DHCP_MESSAGE_NAK, 0, 0);
		return;
	}

	switch (type) {
	case DHCP_MESSAGE_REQUEST:
		dhcpd_leases[slot].remaining = ((uint16_t)dhcpd_config.lease_hi << 8) | dhcpd_config.lease_lo;
		dhcpd_reply(DHCP_MESSAGE_ACK, slot, has_ciaddr);
		break;
	case DHCP_MESSAGE_RELEASE:
		dhcpd_leases[slot].remaining = 0;
		break;
	case DHCP_MESSAGE_DECLINE:
		memset(dhcpd_leases[slot].mac, 0, 6);
		dhcpd_leases[slot].remaining = DHCPD_DECLINE_HOLD;
		break;
	}
}


/* Divert only DHCP and the service address's ARP on the selected VLAN. */
uint8_t dhcpd_input(void) __banked
{
#define DHCPD_IP ((__xdata struct uip_udpip_hdr *)(uip_buf + UIP_LLH_LEN))
	if (!dhcpd_conn || rx_packet_vlan != dhcpd_vlan || uip_len < UIP_LLH_LEN)
		return 0;
	if (uip_buf[UIP_LLH_LEN - 2] == 0x08 && uip_buf[UIP_LLH_LEN - 1] == 0x06 &&
	    dhcpd_vlan != management_vlan) {
		uip_ipaddr_copy(dhcpd_saved_host, uip_hostaddr);
		uip_ipaddr_copy(uip_hostaddr, dhcpd_host);
		uip_arp_service_input();
		uip_ipaddr_copy(uip_hostaddr, dhcpd_saved_host);
		if (uip_len)
			tcpip_output_vlan(uip_buf, uip_len, dhcpd_vlan);
		return 1;
	}
	if (uip_buf[UIP_LLH_LEN - 2] != 0x08 || uip_buf[UIP_LLH_LEN - 1] != 0x00 ||
	    uip_len < UIP_LLH_LEN + UIP_IPUDPH_LEN || DHCPD_IP->vhl != 0x45 ||
	    DHCPD_IP->proto != UIP_PROTO_UDP || DHCPD_IP->srcport != HTONS(DHCPC_CLIENT_PORT) ||
	    DHCPD_IP->destport != HTONS(DHCPC_SERVER_PORT))
		return 0;

	uip_ipaddr_copy(dhcpd_saved_host, uip_hostaddr);
	uip_ipaddr_copy(uip_hostaddr, dhcpd_host);
	uip_input();
	uip_ipaddr_copy(uip_hostaddr, dhcpd_saved_host);
	if (uip_len) {
		uip_arp_dhcp_output();
		tcpip_output_vlan(uip_buf, uip_len, dhcpd_vlan);
	}
	return 1;
#undef DHCPD_IP
}
