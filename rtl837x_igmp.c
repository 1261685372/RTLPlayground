/*
 * This is a driver implementation for the IGMP features for the RTL827x platform
 * This code is in the Public Domain
 */

// #define REGDBG
// #define DEBUG

#define IPMC_USES_L3MC

#include <stdint.h>
#include <stddef.h>
#include "rtl837x_common.h"
#include "rtl837x_sfr.h"
#include "rtl837x_regs.h"
#include "rtl837x_igmp.h"
#include "rtl837x_port.h"
#include "rtl837x_stp.h"
#include "rtl837x_trap.h"
#include "machine.h"

extern __code const struct machine machine;
__xdata uint8_t mld_enabled;
__xdata uint8_t igmp_fast_leave = 1;

#include "uip.h"
#include "uip_arp.h"

#pragma codeseg BANK5
#pragma constseg BANK5

extern __xdata uint8_t cpuPort;
extern __xdata uint8_t sfr_data[4];
extern __xdata struct machine_runtime machine_detected;
extern __xdata uint8_t uip_buf[UIP_CONF_BUFFER_ALLOC_SIZE];

__xdata uint16_t idx;
#define IGMP_IP_HDR		offsetof(struct igmp_pkt, hlen)
#define IGMP_IP_IHL		0x0f
#define IGMP_GROUP_OFS		4
#define IGMP_V3_RECORD_OFS	8
#define IGMP_V3_RECORD_LEN	8

static __xdata uint16_t igmp_grp;
static __xdata uint8_t igmp_join;
static __xdata uint8_t igmp_vofs;
static __xdata uint8_t igmp_query;
static __xdata uint8_t igmp_report;
static __xdata uint16_t igmp_rports;
static __xdata uint16_t igmp_vid;
static __xdata uint16_t igmp_vmask;
static __xdata uint16_t mld_router_ports;

/* Diagnostics for IGMP membership learning. All globals in XDATA so no
 * function adds a local (8051 internal RAM is at its limit). */
static __xdata uint16_t dg_rx_mc;        /* IPv4-MC frames reaching the handler */
static __xdata uint16_t dg_igmp;         /* frames with IP protocol == IGMP */
static __xdata uint16_t dg_query;        /* IGMP Query frames */
static __xdata uint16_t dg_report;       /* IGMP Report/Leave frames (v1/v2/v3) */
static __xdata uint16_t dg_gate_drop;    /* dropped by VLAN/IGMP gate */
static __xdata uint16_t dg_snoop;        /* reached igmp_snoop() */
static __xdata uint16_t dg_learn;        /* igmp_learn() invoked */
static __xdata uint16_t dg_learn_valid;  /* igmp_learn() group address valid */
static __xdata uint16_t dg_tbl_hit;      /* lookup found an existing entry */
static __xdata uint16_t dg_tbl_write;    /* table write executed */
static __xdata uint8_t l3_last_hi = 0xff; /* last printed L3MC entry index */
static __xdata uint8_t l3_last_lo = 0xff;
/* IGMPv3 record diagnostics: how many v3 groups were seen, and how many fell
 * into record types that the membership switch does not understand. */
static __xdata uint16_t dg_v3rec;
static __xdata uint16_t dg_v3skip;
static __xdata uint8_t v3_skip_group[4];

static __xdata struct {
	uint16_t vid;
	uint16_t ports;
} static_routers[16];

/* Passive IPv4 multicast listener: the L3MC forwarding table only contains
 * groups a host explicitly joined with an IGMP Report. SSDP, UPnP and similar
 * traffic uses group addresses without ever sending a Report, so it never
 * appears there. Record such groups when the ASIC traps an unknown IP multicast
 * frame to the CPU, together with the physical ingress port. */
#define MC_SNIFF_ENTRIES 16
struct mc_sniff_entry {
	uint8_t dip[4];
	uint8_t port;
	uint8_t hits;
};
static __xdata struct mc_sniff_entry mc_sniff[MC_SNIFF_ENTRIES];
static __xdata uint8_t mc_sniff_next;

static void mc_sniff_add(uint8_t d0, uint8_t d1, uint8_t d2, uint8_t d3, uint8_t port)
{
	for (__xdata uint8_t i = 0; i < MC_SNIFF_ENTRIES; i++) {
		if (mc_sniff[i].dip[0] == d0 && mc_sniff[i].dip[1] == d1
		    && mc_sniff[i].dip[2] == d2 && mc_sniff[i].dip[3] == d3) {
			mc_sniff[i].port = port;
			if (mc_sniff[i].hits < 255)
				mc_sniff[i].hits++;
			return;
		}
	}
	__xdata uint8_t i = mc_sniff_next++ & (MC_SNIFF_ENTRIES - 1);
	mc_sniff[i].dip[0] = d0;
	mc_sniff[i].dip[1] = d1;
	mc_sniff[i].dip[2] = d2;
	mc_sniff[i].dip[3] = d3;
	mc_sniff[i].port = port;
	mc_sniff[i].hits = 1;
}

uint8_t igmp_static_router_set(uint16_t vid, uint16_t ports) __banked
{
	__xdata uint8_t free_slot = sizeof(static_routers) / sizeof(static_routers[0]);
	for (__xdata uint8_t i = 0; i < sizeof(static_routers) / sizeof(static_routers[0]); i++) {
		if (static_routers[i].vid == vid) {
			free_slot = i;
			break;
		}
		if (!static_routers[i].vid && free_slot > i)
			free_slot = i;
	}
	if (!ports && free_slot == sizeof(static_routers) / sizeof(static_routers[0]))
		return 1;
	if (free_slot == sizeof(static_routers) / sizeof(static_routers[0]))
		return 0;
	static_routers[free_slot].vid = ports ? vid : 0;
	static_routers[free_slot].ports = ports;
	return 1;
}

static void print_router_ports(uint16_t ports)
{
	/* igmp_rports is a logical-port mask (PORT_BIT()/PMASK_6), so translate
	 * it to physical port numbers just like the rest of the web UI expects. */
	for (__xdata uint8_t port = 0; port < 9; port++) {
		if ((ports & PORT_BIT(port)) && machine.log_to_phys_port[port]) {
			write_char(' ');
			itoa_short(machine.log_to_phys_port[port]);
		}
	}
	write_char('\n');
}

void igmp_static_router_show(void) __banked
{
	for (__xdata uint8_t i = 0; i < sizeof(static_routers) / sizeof(static_routers[0]); i++) {
		if (!static_routers[i].vid)
			continue;
		itoa_short(static_routers[i].vid);
		print_router_ports(static_routers[i].ports);
	}
}

#ifdef IPMC_USES_L3MC
struct ipmc_table_entry {
	uint8_t sip[4];
	uint8_t dip[4];
	uint16_t pmask;
	uint8_t igmp_index;
	uint8_t igmp_asic;
};
static __xdata struct ipmc_table_entry entry;
#else
struct l2mc_table_entry {
	uint8_t mac[6];
	uint16_t vlan;
	uint16_t pmask;
	uint8_t is_svl;
	uint8_t igmp_index;
	uint8_t igmp_asic;
};
static __xdata struct l2mc_table_entry entry;
#endif

struct igmp_pkt {
	uint8_t ipv4mc_addr[6];
	uint8_t src_addr[6];
	struct rtl_tag rtl_tag;
	uint16_t ipv4_tag;
	uint8_t hlen;
	uint8_t dscp;
	uint16_t len;
	uint16_t id;
	uint16_t flags;
	uint8_t ttl;
	uint8_t protocol;
	uint16_t checksum;
	uint8_t src_ip[4];
	uint8_t dst_ip[4];
	uint8_t ip_opt;
	uint8_t ip_len;
	uint16_t ra;
	uint8_t igmp_type;
	uint8_t igmp_res1;
	uint16_t igmp_checksum;
	uint16_t igmp_res2;
	uint16_t igmp_records;
	uint8_t igmp_rtype;
	uint8_t igmp_auxlen;
	uint16_t igmp_nsrc;
	uint8_t mc_ip[4];
};
#define IGMP_I ((__xdata struct igmp_pkt *)&uip_buf[0])
#define IGMP_V ((__xdata struct igmp_pkt *)&uip_buf[igmp_vofs])
#define IGMP_ETH_HDR offsetof(struct igmp_pkt, ipv4_tag)
#define IGMP_STP_FORWARDING 3

struct igmp_out {
	uint8_t dst[6];
	uint8_t src[6];
	struct rtl_tag rtl_tag;
	struct vlan_tag vlan_tag;
};

#define IGMP_O ((__xdata struct igmp_out *)&uip_buf[RTL_FRAME_DESC_SIZE])


static void multicast_port_config(void)
{
	__xdata uint32_t config = IGMP_MAX_GROUP | IGMP_PROTOCOL_ENABLE | MLD_V2_FLOOD;
	config |= igmpEnabled ? IGMP_TRAP : IGMP_FLOOD;
	if (!mld_enabled)
		config |= MLD_V1_FLOOD;

	for (uint8_t port = MACHINE_MIN_PORT; port <= MACHINE_MAX_PORT; port++) {
		if (machine.log_to_phys_port[port] != NOP)
			REG_SET(RTL837X_IGMP_PORT_CFG + ((uint16_t)port << 2), config);
	}
}

static void igmp_filter(void)
{
	__xdata uint32_t act = LOOKUP_MISS_FLOOD;

	if (igmpEnabled) {
		/* Trap unknown IP multicast to the CPU so the passive listener can
		 * see traffic that has no IGMP membership (SSDP, UPnP, etc.). The
		 * handler re-injects the frame after recording it. */
		act = machine_detected.isRTL8373 ? LOOKUP_MISS_TRAP_9 : LOOKUP_MISS_TRAP_6;
	}
	if (igmp_rports || mld_enabled)
		reg_bit_set(RTL837X_L2_CTRL, L2_CTRL_LUT_IPMC_HASH);
	else
		reg_bit_clear(RTL837X_L2_CTRL, L2_CTRL_LUT_IPMC_HASH);
	REG_SET(RTL837X_IPV4_PORT_MC_LM_ACT, act);
}


void igmp_setup(void) __banked
{
	print_string("igmp_setup called\n");
	igmpEnabled = 0;
	memset((__xdata uint8_t *)mc_sniff, 0, sizeof(mc_sniff));
	mc_sniff_next = 0;
	igmp_rports = 0;
	igmp_filter();
	REG_SET(RTL837X_IPV6_PORT_MC_LM_ACT, LOOKUP_MISS_FLOOD);

	uint16_t mask = machine_detected.isRTL8373 ? PMASK_9 : PMASK_6;
	REG_SET(RTL837X_IPV4_UNKN_MC_FLD_PMSK, mask);
	REG_SET(RTL837X_IPV6_UNKN_MC_FLD_PMSK, mask);
	multicast_port_config();
}

static void mld_router_update(void)
{
	__xdata uint16_t ports = mld_enabled ? mld_router_ports : 0;
	reg_read_m(RTL837X_IGMP_ROUTER_PORT);
	sfr_data[2] = (sfr_data[2] & 0xfc) | (ports >> 8);
	sfr_data[3] = ports;
	reg_write_m(RTL837X_IGMP_ROUTER_PORT);
}

void mld_router_set(uint16_t ports) __banked
{
	mld_router_ports = ports;
	mld_router_update();
}

void mld_router_show(void) __banked
{
	print_string("ports");
	print_router_ports(mld_router_ports);
}

void mld_set(uint8_t enabled) __banked
{
	if (mld_enabled == enabled)
		return;
	mld_enabled = enabled;
	multicast_port_config();
	if (enabled) {
		/* Allow dynamic router-port learning without changing the static mask. */
		uint16_t ports = machine_detected.isRTL8373 ? PMASK_9 : PMASK_6;
		reg_read_m(RTL837X_IGMP_ROUTER_PORT);
		sfr_data[0] = (sfr_data[0] & 0xfc) | (ports >> 8);
		sfr_data[1] = ports;
		reg_write_m(RTL837X_IGMP_ROUTER_PORT);
		mld_router_update();

		/* The RTL8373 SDK routes ASIC-handled reports to multicast routers. */
		reg_read_m(RTL837X_IGMP_CTRL);
		sfr_data[2] = (sfr_data[2] & 0x3f) | 0x40;
		reg_write_m(RTL837X_IGMP_CTRL);
		igmp_filter();
		reg_bit_set(RTL837X_IGMP_CTRL, IGMP_MLD_ENABLE);
	} else {
		reg_bit_clear(RTL837X_IGMP_CTRL, IGMP_MLD_ENABLE);
		mld_router_update();
		igmp_filter();
	}
}


void igmp_enable(void) __banked
{
	print_string("igmp_enable called\n");
	igmpEnabled = 1;
	igmp_rports = 0;
	// Configure trapping of unhandled IGMP protocol packets to CPU
	REG_SET(RTL837X_IGMP_TRAP_CFG, IGMP_CPU_PORT | IGMP_TRAP_PRIORITY);

	igmp_filter();

	multicast_port_config();
}


/*
 * IGMP show the current entries and state
 */
void igmp_show(void) __banked
{
	if (!igmpEnabled) {
		print_string("IGMP off\n");
		return;
	}
	print_string("igmp_show called\n");
	for (uint8_t i = MACHINE_MIN_PORT; i <= MACHINE_MAX_PORT; i++) {
		write_char('0' + i); write_char(':');
		reg_read_m(RTL837X_IGMP_PORT_CFG + (i << 2));
		print_sfr_data();
		write_char('\n');
	}

#ifdef IPMC_USES_L3MC
	/* Machine-readable summary for the web UI:
	 *   QUERIER <physical ports...>
	 *   L3MC <ip> idx <hi> <lo> members <physical ports...>
	 */
	print_string("DG rxmc="); itoa_short(dg_rx_mc);
	print_string(" igmp="); itoa_short(dg_igmp);
	print_string(" q="); itoa_short(dg_query);
	print_string(" rep="); itoa_short(dg_report);
	print_string(" gateDrop="); itoa_short(dg_gate_drop);
	print_string(" snoop="); itoa_short(dg_snoop);
	print_string(" learn="); itoa_short(dg_learn);
	print_string(" valid="); itoa_short(dg_learn_valid);
	print_string(" hit="); itoa_short(dg_tbl_hit);
	print_string(" write="); itoa_short(dg_tbl_write);
	write_char('\n');
	print_string("V3 rec="); itoa_short(dg_v3rec);
	print_string(" skip="); itoa_short(dg_v3skip);
	print_string(" lastskip=");
	itoa(v3_skip_group[0]); write_char('.');
	itoa(v3_skip_group[1]); write_char('.');
	itoa(v3_skip_group[2]); write_char('.');
	itoa(v3_skip_group[3]);
	write_char('\n');

	print_string("QUERIER");
	print_router_ports(igmp_rports);

	/* Machine-readable passive multicast activity:
	 *   MCACT <ip> <physical ingress port> <hits>
	 */
	for (__xdata uint8_t i = 0; i < MC_SNIFF_ENTRIES; i++) {
		if (!mc_sniff[i].hits)
			continue;
		print_string("MCACT ");
		itoa(mc_sniff[i].dip[0]); write_char('.');
		itoa(mc_sniff[i].dip[1]); write_char('.');
		itoa(mc_sniff[i].dip[2]); write_char('.');
		itoa(mc_sniff[i].dip[3]);
		write_char(' ');
		itoa_short(mc_sniff[i].port);
		write_char(' ');
		itoa_short(mc_sniff[i].hits);
		write_char('\n');
	}

	__xdata uint8_t entries_left = 24;
	__xdata uint8_t entry_hi = 0, entry_lo = 0;
	__xdata uint8_t first_hi = 0xff, first_lo = 0xff;

	/* The NEXT_L3MC walker wraps around to the first valid entry at the end
	 * of the table; reset the de-duplication state on every `igmp show`. */
	l3_last_hi = 0xff;
	l3_last_lo = 0xff;

	do {
		reg_read_m(RTL837X_TBL_CTRL);
	} while (sfr_data[3] & TBL_EXECUTE);

	while (1) {
		entries_left--;

		/* The read-method is a 5-bit field spanning TBL_DATA_0 byte1 (low
		 * bits) and byte2 (high bits). TBL_LUTREAD_NEXT_L3MC is 5, i.e.
		 * byte1 = 0x01 and byte2 = 0x40. The old code did `5 << 6` into a
		 * single byte, which truncated to 0x40 and left byte1 at zero, so
		 * the ASIC performed the wrong read and returned L2 unicast entries
		 * that were then misparsed as multicast groups. */
		reg_read_m(RTL837x_TBL_DATA_0);
		REG_WRITE(RTL837x_TBL_DATA_0,
			sfr_data[0],
			(sfr_data[1] & 0xf8) | ((TBL_LUTREAD_NEXT_L3MC >> 2) & 0x07),
			(sfr_data[2] & 0x3f) | ((TBL_LUTREAD_NEXT_L3MC & 0x03) << 6),
			sfr_data[3]);
		REG_WRITE(RTL837X_TBL_CTRL, entry_hi, entry_lo, TBL_L2_UNICAST, TBL_EXECUTE);
		do {
			reg_read_m(RTL837X_TBL_CTRL);
		} while (sfr_data[3] & TBL_EXECUTE);

		reg_read(RTL837x_L2_DATA_OUT_B);
		/* L3MC entries set bit4 (0x10) in DATA_IN_B as their valid/type flag;
		 * bit5 (0x20) is the L2-table valid flag. Using the L2 bit here made
		 * every learned multicast group look stale and hid it from `igmp show`,
		 * even though igmp_learn() had written it (write=5, hit=4). */
		if (SFR_DATA_24 & 0x10) {
			/* Save DATA_OUT_B before the following register reads overwrite
			 * the shared SFR data bytes. */
			__xdata uint8_t dip[4];
			__xdata uint8_t pm[2];
			dip[0] = 0xe0 | (SFR_DATA_24 & 0x0f);
			dip[1] = SFR_DATA_16;
			dip[2] = SFR_DATA_8;
			dip[3] = SFR_DATA_0;
			pm[0] = SFR_DATA_24 >> 6;
			reg_read(RTL837x_L2_DATA_OUT_C);
			/* entry_to_l3mc() stores pmask bits 0..1 in DATA_IN_B byte3
			 * bits 6..7 and bits 2..9 in DATA_IN_C byte0 (see igmp_learn()
			 * readback: sfr_data[0] >> 6 | sfr_data[3] << 2). Placing C byte0
			 * into pm[1] shifted every member six bits too high, so a group
			 * learned on logical port 5 was reported as member port 11. */
			pm[0] |= ((uint16_t)SFR_DATA_0 << 2) & 0xff;
			pm[1] = ((uint16_t)SFR_DATA_0 >> 6);
			reg_read(RTL837x_TBL_DATA_0);
			entry_hi = SFR_DATA_8 & 0x0f;
			entry_lo = SFR_DATA_0;
			/* NEXT_L3MC wraps to the first valid entry at the end of the walk;
			 * suppress the resulting duplicate line. */
			if (entry_hi != l3_last_hi || entry_lo != l3_last_lo) {
				print_string("L3MC ");
				itoa(dip[0]); write_char('.');
				itoa(dip[1]); write_char('.');
				itoa(dip[2]); write_char('.');
				itoa(dip[3]);
				print_string(" idx ");
				itoa(entry_hi); write_char(' ');
				itoa(entry_lo);
				/* pmask bits are logical ports; the web UI shows physical
				 * port numbers, so translate via the machine map. */
				print_string(" members");
				for (uint8_t p = 0; p < 9; p++) {
					if (!machine.log_to_phys_port[p])
						continue;
					if (pm[p >> 3] & (1 << (p & 7))) {
						write_char(' ');
						itoa_short(machine.log_to_phys_port[p]);
					}
				}
				write_char('\n');
				l3_last_hi = entry_hi;
				l3_last_lo = entry_lo;
			}
		} else {
			/* Show the raw first slots so a future mismatch can be diagnosed
			 * without another firmware: b0 is DATA_OUT_B MSB (valid/type in
			 * its low nibble), b1/b2/b3 are the remaining table bytes. */
			if (entry_hi == 0 && entry_lo < 4) {
				print_string("L3RAW ");
				itoa_short(entry_lo); write_char(' ');
				itoa(SFR_DATA_24); write_char(' ');
				itoa(SFR_DATA_16); write_char(' ');
				itoa(SFR_DATA_8); write_char(' ');
				itoa(SFR_DATA_0); write_char('\n');
			}
			reg_read(RTL837x_TBL_DATA_0);
			entry_hi = SFR_DATA_8 & 0x0f;
			entry_lo = SFR_DATA_0;
		}

		entry_lo += 1;
		if (!entry_lo)
			entry_hi += 1;
		if (first_hi == 0xff) {
			first_hi = entry_hi;
			first_lo = entry_lo;
		} else if ((first_hi == entry_hi && first_lo == entry_lo) || !entries_left)
			break;
	}
#endif
}


#ifdef IPMC_USES_L3MC
void entry_to_l3mc(void)
{
	REG_WRITE(RTL837x_TBL_DATA_IN_A, entry.sip[0], entry.sip[1], entry.sip[2], entry.sip[3]);
	REG_WRITE(RTL837x_TBL_DATA_IN_B, ((entry.pmask & 0x3) << 6) | (entry.dip[0] & 0xf) | 0x10, entry.dip[1], entry.dip[2], entry.dip[3]);
	REG_WRITE(RTL837x_TBL_DATA_IN_C, 0x00, entry.igmp_asic & 1, entry.igmp_index, entry.pmask >> 2);
}
#else
void entry_to_l2mc(void)
{
	// R5cb8-5e004201 R5cbc-20010100 R5cc0-00000020 R5cac-00000403
	REG_WRITE(RTL837x_TBL_DATA_IN_A, entry.mac[2], entry.mac[3], entry.mac[4], entry.mac[5]);
	REG_WRITE(RTL837x_TBL_DATA_IN_B, 0x20 | ((entry.pmask & 0x3) << 6) | (entry.vlan >> 8), entry.vlan & 0xff, entry.mac[0], entry.mac[1]);
	REG_WRITE(RTL837x_TBL_DATA_IN_C, 0x00, entry.igmp_asic & 1, entry.igmp_index, entry.pmask >> 2);
}
#endif


static void igmp_learn(void)
{
#ifdef DEBUG
	print_string("IGMP join "); print_byte(igmp_join); write_char('\n');
#endif
	if (dg_learn < 0xffff) dg_learn++;
	if ((uip_buf[igmp_grp] & 0xf0) != 0xe0
	    || (uip_buf[igmp_grp] == 0xe0 && !uip_buf[igmp_grp + 1] && !uip_buf[igmp_grp + 2]))
		return;
	if (dg_learn_valid < 0xffff) dg_learn_valid++;

#ifdef IPMC_USES_L3MC
	memset((__xdata uint8_t *)&entry, 0, sizeof(struct ipmc_table_entry));
	// For IPv4 MC, the Source-IP is 0.0.0.0
	// For IPv4 MC, the Destination-IP is the IPv4 MC address
	memcpy(entry.dip, &uip_buf[igmp_grp], sizeof(entry.dip));
	entry_to_l3mc();
#else
	/* The L2 Multicast MAC for IP-Multicast is 01:00:5e:xx:yy:zz, where
	 * xx = MC_IP[1] & 0x7f
	 * yy = MC_IP[2]
	 * zz = MC_IP[3]
	 */
	memset((__xdata uint8_t *)&entry, 0, sizeof(struct l2mc_table_entry));
	entry.mac[0] = 0x01; entry.mac[1] = 0x00; entry.mac[2] = 0x5e;
	entry.mac[3] = uip_buf[igmp_grp + 1] & 0x7f; entry.mac[4] = uip_buf[igmp_grp + 2]; entry.mac[5] = uip_buf[igmp_grp + 3];
	entry.vlan = 1; //TODO: Get this out of the packet and compare with VLAN table!
	entry_to_ipmc();
#endif
	// Wait for any pending Table operations to end
	do {
		reg_read_m(RTL837X_TBL_CTRL);
	} while (sfr_data[3] & 1);

	reg_read_m(RTL837x_TBL_DATA_0);
#ifdef DEBUG
	print_sfr_data();
#endif
	sfr_data[2] &= 0x3f;  // Sets the Read-method to 0 (why MAC-lookup?) and clear the CLEAR-Entry bit
	sfr_data[1] &= 0xf8;
	reg_write_m(RTL837x_TBL_DATA_0);
#ifdef DEBUG
	print_string(" l2 ctrl now: ");
	print_sfr_data();
#endif
	// First try to find entry to see whether it needs to be updated
	REG_WRITE(RTL837X_TBL_CTRL, 0x00, 0x00, TBL_L2_UNICAST, TBL_EXECUTE);
	do {
		reg_read_m(RTL837X_TBL_CTRL);
	} while (sfr_data[3] & 0x1);
#ifdef DEBUG
	print_string("\nsearch done\n");
	print_string("Table data searched:\n");
	reg_read_m(RTL837x_TBL_DATA_IN_A);
	print_sfr_data(); write_char(' ');
	reg_read_m(RTL837x_TBL_DATA_IN_B);
	print_sfr_data(); write_char(' ');
	reg_read_m(RTL837x_TBL_DATA_IN_C);
	print_sfr_data(); write_char('\n');
	print_string("Table data gotten:\n");
	reg_read_m(RTL837x_L2_DATA_OUT_A); write_char(' ');
	print_sfr_data();
	reg_read_m(RTL837x_L2_DATA_OUT_B);
	print_sfr_data(); write_char(' ');
	reg_read_m(RTL837x_L2_DATA_OUT_C);
	print_sfr_data(); write_char('\n');
	print_string("Result: ");
#endif
	reg_read_m(RTL837x_TBL_DATA_0);
#ifdef DEBUG
	print_sfr_data();
#endif
	idx = ((sfr_data[2] & 0xf) << 8) | sfr_data[3];
	if (igmp_join) {// Join group
		if (sfr_data[2] & 0x10) {
			if (dg_tbl_hit < 0xffff) dg_tbl_hit++;
			reg_read_m(RTL837x_L2_DATA_OUT_B);
			entry.pmask = sfr_data[0] >> 6;
			reg_read_m(RTL837x_L2_DATA_OUT_C);
			entry.pmask |= ((uint16_t)sfr_data[3]) << 2;
		}
		// Update (found) entry with portmask from trapped Packet
		entry.pmask |= ((uint16_t)1) << ((IGMP_I->rtl_tag.pmask >> 8) & 0x0f);  // Swap bytes from network order, only 4 LSB count
//		print_string("\nPort-Mask: "); print_short(entry.pmask); write_char('\n');
	} else {  // Leave group
		/* Fast leave off: do not prune the reporting port on a single Leave.
		 * Membership stays until the switch restarts or fast leave is on. */
		if (!igmp_fast_leave)
			return;
		if (sfr_data[2] & 0x10) {
			reg_read_m(RTL837x_L2_DATA_OUT_B);
			entry.pmask = sfr_data[0] >> 6;
			reg_read_m(RTL837x_L2_DATA_OUT_C);
			entry.pmask |= ((uint16_t)sfr_data[3]) << 2;
#ifdef DEBUG
			print_string("Portmask: ");
			print_short(entry.pmask);
			print_string("Index: ");
			print_short(idx);
			write_char('\n');
#endif
			// Remove portmask of IGMP packet from entry
			entry.pmask &= ~(((uint16_t)1) << ((IGMP_I->rtl_tag.pmask >> 8) & 0x0f));  // Swap bytes from network order, only 4 LSB count
//			print_string("\nPort-Mask: "); print_short(entry.pmask); write_char('\n');
		} else {
			return;
		}
		if (!entry.pmask && idx) { // No more ports in that group and an actual entry?
			// Delete Entry
			reg_read_m(RTL837x_TBL_DATA_0);
			sfr_data[1] |= 0x04;	// Clear entry
			reg_write_m(RTL837x_TBL_DATA_0);
			REG_WRITE(RTL837X_TBL_CTRL, idx >> 8, idx & 0xff, TBL_L2_UNICAST, TBL_WRITE | TBL_EXECUTE);
			do {
				reg_read_m(RTL837X_TBL_CTRL);
			} while (sfr_data[3] & 0x1);
			return;
		}
	}

	if (!entry.pmask)
		return;
	// Write the updated entry
#ifdef IPMC_USES_L3MC
	entry_to_l3mc();
#else
	entry_to_ipmc();
#endif
	reg_read_m(RTL837x_TBL_DATA_0);
#ifdef DEBUG
	print_sfr_data();
#endif
	sfr_data[2] &= 0x3f;  // Set the Read-method to 0 and clear the CLEAR-Entry bit
	sfr_data[1] &= 0xf8;
	reg_write_m(RTL837x_TBL_DATA_0);
#ifdef DEBUG
	print_string(" l2 ctrl now: ");
	print_sfr_data();
#endif
	reg_read_m(RTL837X_TBL_CTRL);
	if (dg_tbl_write < 0xffff) dg_tbl_write++;
	REG_WRITE(RTL837X_TBL_CTRL, sfr_data[0], sfr_data[1], TBL_L2_UNICAST, TBL_WRITE | TBL_EXECUTE);
	do {
		reg_read_m(RTL837X_TBL_CTRL);
	} while (sfr_data[3] & 0x1);
#ifdef DEBUG
	print_string("\nupdate done\n");
	print_string("Table data written:\n");
	reg_read_m(RTL837x_TBL_DATA_IN_A);
	print_sfr_data(); write_char(' ');
	reg_read_m(RTL837x_TBL_DATA_IN_B);
	print_sfr_data(); write_char(' ');
	reg_read_m(RTL837x_TBL_DATA_IN_C);
	print_sfr_data(); write_char('\n');
	print_string("Result: ");
	reg_read_m(RTL837x_TBL_DATA_0);
	print_sfr_data();
#endif
	return;
}

static void igmp_snoop(void)
{
	__xdata uint16_t rec, n;

#ifdef DEBUG
	print_string("\nIPv4 MC packet:\n");
	for (uint8_t i = 0; i < 80; i++) {
		print_byte(uip_buf[i]);
		write_char(' ');
	}
	write_char('\n');
	print_string("Found IGMP, type: "); print_byte(uip_buf[igmp_grp]); write_char('\n');
#endif
	switch (uip_buf[igmp_grp]) {
	case IGMP_V1_REPORT:
	case IGMP_V2_REPORT:
		igmp_join = 1;
		break;
	case IGMP_V2_LEAVE:
		igmp_join = 0;
		break;
	case IGMP_V3_REPORT:
		rec = igmp_grp + IGMP_V3_RECORD_OFS;
		if (uip_len < rec)
			return;
		n = ((uint16_t)uip_buf[igmp_grp + 6] << 8) | uip_buf[igmp_grp + 7];
		for (; n-- && uip_len >= rec + IGMP_V3_RECORD_LEN && uip_buf[rec + 2] < 2;
		     rec += IGMP_V3_RECORD_LEN + ((((uint16_t)uip_buf[rec + 2] << 8) + uip_buf[rec + 3] + uip_buf[rec + 1]) << 2)) {
			igmp_grp = rec + IGMP_GROUP_OFS;
			/* A v3 Report carries its groups inside the records rather
			 * than at the fixed IGMP payload offset. Record every group
			 * for the passive listener BEFORE the record-type switch: the
			 * old `default: continue` dropped source-specific records such
			 * as BLOCK_OLD_SOURCES (type 6) before their address was seen. */
			if ((uip_buf[igmp_grp] & 0xf0) == 0xe0) {
				if (dg_v3rec < 0xffff) dg_v3rec++;
				mc_sniff_add(uip_buf[igmp_grp], uip_buf[igmp_grp + 1],
					     uip_buf[igmp_grp + 2], uip_buf[igmp_grp + 3],
					     machine.log_to_phys_port[
						 ((uint8_t)HTONS(IGMP_I->rtl_tag.pmask)) & 0x0f]);
			}
			switch (uip_buf[rec]) {
			case IGMP_V3_IS_INCLUDE:
			case IGMP_V3_TO_INCLUDE:
				igmp_join = uip_buf[rec + 2] || uip_buf[rec + 3];
				break;
			case IGMP_V3_IS_EXCLUDE:
			case IGMP_V3_TO_EXCLUDE:
			case IGMP_V3_ALLOW_NEW:
				igmp_join = 1;
				break;
			default:
				/* Unknown record type: remember the group for diagnosis, but
				 * still do not touch the membership table for it. */
				if (dg_v3skip < 0xffff) dg_v3skip++;
				v3_skip_group[0] = uip_buf[igmp_grp];
				v3_skip_group[1] = uip_buf[igmp_grp + 1];
				v3_skip_group[2] = uip_buf[igmp_grp + 2];
				v3_skip_group[3] = uip_buf[igmp_grp + 3];
				continue;
			}
			igmp_learn();
		}
		return;
	default:
		return;
	}
	igmp_grp += IGMP_GROUP_OFS;
	if (uip_len < igmp_grp + 4)
		return;
	igmp_learn();
}


static void igmp_forward(void)
{
	__xdata uint16_t i;
	__xdata uint8_t port = ((uint8_t)HTONS(IGMP_I->rtl_tag.pmask)) & 0x0f;
	__xdata uint16_t pmask = machine_detected.isRTL8373 ? PMASK_9 : PMASK_6;
	__xdata uint16_t m, link;
	__xdata uint8_t lag;

	if (uip_len < IGMP_ETH_HDR + igmp_vofs
	    || uip_len + RTL_FRAME_DESC_SIZE + VLAN_TAG_SIZE - igmp_vofs > UIP_CONF_BUFFER_ALLOC_SIZE) {
		uip_len = 0;
		return;
	}
	lag = port_lag_of(port);
	pmask &= igmp_vmask & port_isolation_get(port) & ~(lag == PORT_LAG_NONE ? PORT_BIT(port) : port_lag_members_get(lag));
	link = port_link_mask();
	for (i = 0; stp_enabled && i <= MACHINE_MAX_PORT; i++)
		if (stp_port_state(i) != IGMP_STP_FORWARDING)
			link &= ~PORT_BIT(i);
	pmask &= link;
	if (igmp_rports & ~link) {
		igmp_rports &= link;
		igmp_filter();
	}
	if (igmp_report) {
		__xdata uint16_t routers = igmp_rports;
		for (i = 0; i < sizeof(static_routers) / sizeof(static_routers[0]); i++) {
			if (static_routers[i].vid == igmp_vid) {
				routers |= static_routers[i].ports;
				break;
			}
		}
		if (routers & igmp_vmask)
			pmask &= routers;
	}
	for (lag = 0; lag < 4; lag++) {
		m = port_lag_members_get(lag);
		i = m & pmask;
		pmask &= ~m | (i & -i);
	}
	if (!pmask) {
		uip_len = 0;
		return;
	}
	if (igmp_vofs) {
		for (i = uip_len; i--;)
			uip_buf[i + RTL_FRAME_DESC_SIZE] = uip_buf[i];
	} else {
		for (i = uip_len; i-- > IGMP_ETH_HDR;)
			uip_buf[i + RTL_FRAME_DESC_SIZE + VLAN_TAG_SIZE] = uip_buf[i];
		for (i = IGMP_ETH_HDR; i--;)
			uip_buf[i + RTL_FRAME_DESC_SIZE] = uip_buf[i];
	}

	IGMP_O->rtl_tag.tag = HTONS(RTL_FRAME_TAG_ID);
	IGMP_O->rtl_tag.version = RTL_FRAME_TAG_VERSION;
	IGMP_O->rtl_tag.reason = 0x00;
	IGMP_O->rtl_tag.flags = HTONS(RTL_TAG_LEARN_DIS);
	IGMP_O->rtl_tag.pmask = HTONS(pmask);
	if (!igmp_vofs) {
		IGMP_O->vlan_tag.svlan = HTONS(0x8100);
		IGMP_O->vlan_tag.vlan = HTONS(igmp_vid);
		uip_len += VLAN_TAG_SIZE;
	}
}


uint8_t igmp_packet_handler(void) __banked
{
	__xdata uint8_t port = ((uint8_t)HTONS(IGMP_I->rtl_tag.pmask)) & 0x0f;
	__xdata uint16_t vid, m;
	__xdata uint8_t lag;

	igmp_vofs = TRAP_RX_BODY() - TRAP_RX_HDR_SIZE;
	if (!MACHINE_PORT_VALID(port) || (stp_enabled && stp_port_state(port) != IGMP_STP_FORWARDING)) {
		uip_len = 0;
		return 1;
	}

	/* Passive sniffing must not depend on the IGMP/VLAN forwarding filters
	 * below: a group arriving on a port or VLAN not eligible for IGMP
	 * processing is still traffic the user wants to see. Record it before
	 * those filters can drop the frame. Two kinds of frames carry a group:
	 *  - unknown IPv4 multicast data (SSDP/mDNS/...): the IP destination;
	 *  - IGMP Report/Leave: the group inside the IGMP payload.
	 */
	if (IGMP_V->ipv4_tag == HTONS(UIP_ETHTYPE_IP)
	    && (IGMP_V->dst_ip[0] & 0xf0) == 0xe0) {
		if (dg_rx_mc < 0xffff) dg_rx_mc++;
		if (IGMP_V->protocol != IGMP_PROTO) {
			mc_sniff_add(IGMP_V->dst_ip[0], IGMP_V->dst_ip[1],
				     IGMP_V->dst_ip[2], IGMP_V->dst_ip[3],
				     machine.log_to_phys_port[port]);
		} else {
			igmp_grp = IGMP_IP_HDR + igmp_vofs
				+ ((IGMP_V->hlen & IGMP_IP_IHL) << 2);
			if (uip_len > igmp_grp + IGMP_GROUP_OFS + 4) {
				__xdata uint8_t type = uip_buf[igmp_grp];
				if ((type == IGMP_V1_REPORT || type == IGMP_V2_REPORT
				     || type == IGMP_V2_LEAVE)
				    && (uip_buf[igmp_grp + IGMP_GROUP_OFS] & 0xf0) == 0xe0)
					mc_sniff_add(uip_buf[igmp_grp + IGMP_GROUP_OFS],
						     uip_buf[igmp_grp + IGMP_GROUP_OFS + 1],
						     uip_buf[igmp_grp + IGMP_GROUP_OFS + 2],
						     uip_buf[igmp_grp + IGMP_GROUP_OFS + 3],
						     machine.log_to_phys_port[port]);
			}
		}
	}

	igmp_vid = port_pvid_get(port);
	if (igmp_vofs) {
		vid = ((uint16_t)(uip_buf[TRAP_RX_HDR_SIZE + 2] & 0x0f) << 8) | uip_buf[TRAP_RX_HDR_SIZE + 3];
		if (vid)
			igmp_vid = vid;
	}
	/* Count IGMP protocol frames that survive the passive-sniff block above.
	 * This tells us whether IGMP Report frames reach the handler at all. */
	if (IGMP_V->ipv4_tag == HTONS(UIP_ETHTYPE_IP)
	    && IGMP_V->protocol == IGMP_PROTO
	    && dg_igmp < 0xffff)
		dg_igmp++;

	if (vlan_get(igmp_vid) || !(sfr_data[0] & 0x02)
	    || !((igmp_vmask = ((uint16_t)(sfr_data[2] & 0x03) << 8) | sfr_data[3]) & PORT_BIT(port))) {
		if (dg_gate_drop < 0xffff) dg_gate_drop++;
		uip_len = 0;
		return 1;
	}
	if (igmp_vofs) {
		uip_buf[TRAP_RX_HDR_SIZE + 2] = (uip_buf[TRAP_RX_HDR_SIZE + 2] & 0xf0) | (igmp_vid >> 8);
		uip_buf[TRAP_RX_HDR_SIZE + 3] = igmp_vid;
	}

	if (IGMP_V->ipv4_tag != HTONS(UIP_ETHTYPE_IP))
		return 0;

	igmp_query = igmp_report = 0;
	if (IGMP_V->protocol != IGMP_PROTO) {
		/* Unknown IPv4 multicast (SSDP, UPnP, mDNS, ...): it was already
		 * recorded above. Re-inject the frame so the normal flooding /
		 * snooping behaviour is unchanged. */
		if ((IGMP_V->dst_ip[0] & 0xf0) != 0xe0)
			return 0;
		/* With a querier or static router ports, only re-inject toward
		 * routers; without them, keep the old flood behaviour. */
		igmp_report = 1;
		igmp_forward();
		return 1;
	}

	igmp_grp = IGMP_IP_HDR + igmp_vofs + ((IGMP_V->hlen & IGMP_IP_IHL) << 2);
	if (uip_len > igmp_grp) {
		igmp_query = uip_buf[igmp_grp] == IGMP_QUERY;
		igmp_report = uip_buf[igmp_grp] == IGMP_V1_REPORT || uip_buf[igmp_grp] == IGMP_V2_REPORT
			      || uip_buf[igmp_grp] == IGMP_V2_LEAVE || uip_buf[igmp_grp] == IGMP_V3_REPORT;
		if (igmp_query && dg_query < 0xffff) dg_query++;
		if (igmp_report && dg_report < 0xffff) dg_report++;
	}
	if (igmp_query) {
		lag = port_lag_of(port);
		m = (lag == PORT_LAG_NONE ? PORT_BIT(port) : port_lag_members_get(lag)) & port_link_mask();
		if (m & ~igmp_rports) {
			igmp_rports |= m;
			igmp_filter();
		}
	}
	if (dg_snoop < 0xffff) dg_snoop++;
	igmp_snoop();
	igmp_forward();
	return 1;
}
