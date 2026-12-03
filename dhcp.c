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
#define DHCPD_LEASE		3600
#define DHCPD_OFFER_HOLD		30
#define DHCPD_DECLINE_HOLD	600

struct dhcpd_lease {
	uint8_t mac[6];
	uint16_t remaining;
};

static __xdata struct dhcpd_lease dhcpd_leases[DHCPD_POOL_MAX];
__xdata struct uip_udp_conn * __xdata dhcpd_conn;
__xdata uint8_t dhcpd_pool_first = 100, dhcpd_pool_count = DHCPD_POOL_MAX;
static __xdata uint16_t dhcpd_vlan;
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

/* Lease slots correspond to consecutive host addresses in the management /24. */
static uint8_t dhcpd_pool_valid(uint8_t first, __xdata uint8_t count)
{
	uint8_t last = first + count - 1;
	uint8_t host = uip_hostaddr[1] >> 8;
	uint8_t router = uip_draddr[1] >> 8;

	return count && count <= DHCPD_POOL_MAX && first && last >= first && last < 255
		&& (host < first || host > last)
		&& (uip_draddr[0] != uip_hostaddr[0] ||
		    (uint8_t)uip_draddr[1] != (uint8_t)uip_hostaddr[1] ||
		    router < first || router > last);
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
	if (dhcpd_conn || !dhcpd_pool_valid(first, count))
		return 0;
	if (first != dhcpd_pool_first || count != dhcpd_pool_count)
		memset(dhcpd_leases, 0, sizeof(dhcpd_leases));
	dhcpd_pool_first = first;
	dhcpd_pool_count = count;
	return 1;
}

uint8_t dhcpd_start(void) __banked
{
	if (dhcpd_conn)
		return 1;
	if (dhcp_state.state != DHCP_OFF || !management_vlan ||
	    uip_netmask[0] != 0xffff || uip_netmask[1] != HTONS(0xff00) ||
	    !(uip_hostaddr[1] >> 8) || (uip_hostaddr[1] >> 8) == 255 ||
	    !dhcpd_pool_valid(dhcpd_pool_first, dhcpd_pool_count))
		return 0;

	uip_ipaddr(server, 255, 255, 255, 255);
	dhcpd_conn = uip_udp_new(&server, HTONS(DHCPC_CLIENT_PORT));
	if (!dhcpd_conn)
		return 0;
	uip_udp_bind(dhcpd_conn, HTONS(DHCPC_SERVER_PORT));
	if (dhcpd_vlan != management_vlan || !uip_ipaddr_cmpx(dhcpd_host, uip_hostaddr))
		memset(dhcpd_leases, 0, sizeof(dhcpd_leases));
	dhcpd_vlan = management_vlan;
	uip_ipaddr_copy(dhcpd_host, uip_hostaddr);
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
	dhcpd_option_ip(DHCP_SERVER_ID, (const __xdata uint8_t *)uip_hostaddr);

	if (type != DHCP_MESSAGE_NAK) {
		memcpy(DHCP_P->your_ip, uip_hostaddr, 3);
		DHCP_P->your_ip[3] = dhcpd_pool_first + slot;
		dhcpd_option_ip(DHCP_SUBNET_MASK, (const __xdata uint8_t *)uip_netmask);
		if ((uip_draddr[0] || uip_draddr[1]) && !uip_ipaddr_cmpx(uip_draddr, uip_hostaddr))
			dhcpd_option_ip(DHCP_ROUTER, (const __xdata uint8_t *)uip_draddr);
		if (dns_state.server[0][0] || dns_state.server[0][1] ||
		    dns_state.server[0][2] || dns_state.server[0][3])
			dhcpd_option_ip(DHCP_DNS, dns_state.server[0]);
		DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_LEASE;
		DHCP_OPT[dhcp_state.opt_ptr++] = 4;
		DHCP_OPT[dhcp_state.opt_ptr++] = 0;
		DHCP_OPT[dhcp_state.opt_ptr++] = 0;
		DHCP_OPT[dhcp_state.opt_ptr++] = DHCPD_LEASE >> 8;
		DHCP_OPT[dhcp_state.opt_ptr++] = DHCPD_LEASE & 0xff;
	}
	DHCP_OPT[dhcp_state.opt_ptr++] = DHCP_END;
	memset(DHCP_OPT + dhcp_state.opt_ptr, 0, 60 - dhcp_state.opt_ptr);
	uip_udp_send(sizeof(struct dhcp_pkt) + 60);
}

void dhcpd_callback(void) __banked
{
	static const __xdata uint8_t * __xdata requested, * __xdata server_id;
	static __xdata uint16_t remaining;
	static __xdata uint8_t type, slot, free_slot, has_ciaddr, ended;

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
	if (!ended || (server_id && memcmp(server_id, uip_hostaddr, 4)))
		return;

	slot = free_slot = DHCPD_POOL_MAX;
	for (uint8_t i = 0; i < dhcpd_pool_count; i++) {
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
	    memcmp(requested, uip_hostaddr, 3)) {
		if (type == DHCP_MESSAGE_REQUEST && server_id)
			dhcpd_reply(DHCP_MESSAGE_NAK, 0, 0);
		return;
	}

	switch (type) {
	case DHCP_MESSAGE_REQUEST:
		dhcpd_leases[slot].remaining = DHCPD_LEASE;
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
