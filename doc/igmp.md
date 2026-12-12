# IGMP (Internet Group Management Protocol) and MLD (Multicast Listener Discovery)
IGMP (for IPv4) and MLD (for IPv6) are protocols that control the distribution
of Layer-3 Multicast packets on the LAN, which otherwise would be flooded across the
entire network. For this to work, IGMP/MLD messages are sent, in particular
from MC consumers (e.g. the video-player that plays an IP-Multicast stream), but
also Multicast-aware routers to control switching of the IP-MC or underlying
L2-MC packets. The main usage in home networks is IPTV. 

The RTL8372/3 SoC supports managing IPv4-MC using either Destination-IP (the IPv4
multicast group address)/Source-IP (typically 0.0.0.0) matching or via controlling
the switching of the underlying L2-MC packets (i.e. packets in 01:00:5e:xx:yy:zz, where
xx:yy:zz are the LSBs of the IPv4-MC address). The DIP/SIP-based switching is
not VLAN-aware, meaning a stream will be available in all VLANs if subscribed to.
This is not a problem in a typical home network, however. The L2-based method
is VLAN aware, but currently not supported in the software.

The Web interface has independent IGMP and MLD settings in the Multicast menu.
The console accepts `igmp on|off|status` and `mld on|off|status`.
Both settings default to off and can be saved to Flash.

IGMP uses CPU handling for IGMPv1, IGMPv2 and IGMPv3 messages. The CPU updates
the IPv4 forwarding table based on reports and queries.

MLD enables the RTL837x ASIC's MLDv1 path and dynamic multicast-router port
learning. The RTL8373 SDK configures MLDv1 for ASIC handling and MLDv2 for
flooding. The firmware follows those modes and retains VLAN flooding on an
IPv6 lookup miss. MLDv2 listener learning and source filtering require a
separate implementation. MLDv1 forwarding behavior still needs hardware
validation.

## IP-MC control
The relevant registers for controlling IP-MC switching are:
```
#define RTL837X_IPV4_PORT_MC_LM_ACT	0x4f78
#define RTL837X_IPV6_PORT_MC_LM_ACT	0x4f7c
#define RTL837X_IGMP_PORT_CFG		0x52a0
#define IGMP_MAX_GROUP			0x00ff0000
#define IGMP_PROTOCOL_ENABLE		0x00007c00
#define IGMP_TRAP			0x0000002a
#define IGMP_FLOOD			0x00000015
#define IGMP_ASIC			0x00000000
#define RTL837X_IGMP_ROUTER_PORT	0x529c
#define RTL837X_IPV4_UNKN_MC_FLD_PMSK	0x5368
#define RTL837X_IPV6_UNKN_MC_FLD_PMSK	0x536c
#define RTL837X_IGMP_TRAP_CFG		0x50bc
#define IGMP_TRAP_PRIORITY		0x7
#define IGMP_CPU_PORT			0x00010000
```
`RTL837X_IPV4_PORT_MC_LM_ACT/RTL837X_IPV6_PORT_MC_LM_ACT` control the action when an
IP-MC packet is encountered at a switch port and there is no rule for forwarding in
the forwarding tables. The default action is to flood such Lookup-Miss packets to all
ports. This is the configuration without IGMP/MLD enabled.

When IGMP is turned on and a query has been seen, the Lookup-Miss action is changed to
drop such packets unless a rule is found in the forwarding tables, which will need to be
configured by IGMP packets. While no querier port is known, because no query has arrived
yet or the port it came on has lost its link, the table is not looked up and all IP-MC
packets are flooded, as with IGMP off: a host only reports its groups when it joins or when
a querier asks, so without a querier the table would miss hosts that were joined before a
restart of the switch, and a group learned from one host would be withheld from the others.
The querier is tracked for the switch as a whole, not per VLAN.

Switching on IGMP also configures all ports via `RTL837X_IGMP_PORT_CFG` to trap all
incoming IGMP packets to the CPU. `RTL837X_IGMP_TRAP_CFG` then is used to configure
priority and CPU-Port of trapped IGMP/MLD packets. 

Configuration of the IP-MC-forwarding to the listening ports is done by managing the
forwarding tables of the switch, see [L2 learning](l2.md).


## IGMP API
The code currently provides the following functions:
```
void igmp_setup(void) __banked;
void igmp_enable(void) __banked;
void igmp_router_port_set(uint16_t pmask) __banked;
uint8_t igmp_packet_handler(void) __banked;
void igmp_show(void) __banked;
```c
`igmp_setup()` is called at boot-time and configures flooding of all IP-MC packets by
default, as otherwise no IP-MC would be possible in the network. `igmp off` calls it as
well; groups learned while IGMP was on stay in the table, but are no longer looked up.

`igmp_enable()`starts IGMP which cause IGMP packets to be handled by the CPU and forwarding
of IP-MC packets to be limited to only subscribed ports.

`igmp router <vid> <port>...` sets static router ports for IGMP reports and leaves on
one VLAN. The CPU combines these with learned querier ports and checks VLAN membership
before forwarding. Use `igmp router <vid> delete` to remove that VLAN's setting.
`mld router <port>...` sets the switch-wide static router mask used by the MLDv1
hardware path. Use `mld router off` to clear it. Both settings are available on their
respective Web pages and can be saved to Flash.

`igmp_packet_handler()` implements handling of trapped IGMP packets by the CPU. It is called
for frames to 01:00:5e:xx:xx:xx and returns 0 when the frame is not a trapped IGMP packet,
so that it is passed on to the IP stack. IGMPv1/v2 reports (0x12, 0x16) join the group given
in the IGMP header, IGMPv2 leaves (0x17) leave it. Of an IGMPv3 report every group record is
taken: exclude mode (types 2 and 4) and allow new sources (5) join, include mode (1 and 3)
without sources leaves, with sources joins. Block old sources (6) is not evaluated, so a port
that joined by sources stays in the group until it leaves the group or the switch restarts.
A trapped IGMP frame from a tagged port keeps its 802.1Q tag.
Reports for groups in 224.0.0.0/24 are ignored: the switch floods that block
even with IGMP on, and an entry for a group such as 224.0.0.251 (mDNS) would
otherwise limit it to the ports that reported it, as RFC 4541 warns against.
A report for a group outside 224.0.0.0/4 is ignored too: the table keys a group on the
low four bits of its first byte, so such an address would make an entry for a multicast
group.

`igmp_show()` prints out the IGMP configuration on the CLI.


## IGMP configuration on the Serial Console
For testing the following commands are provided on the serial console:
```
> igmp [on/off]
  Enables or disables IGMP

> igmp fastleave [on/off]
  Shows or sets fast leave. Enabled by default; with it on, a Leave removes
  the port from the forwarding table immediately.

> igmp show
  Shows information on IGMP, including the learned/observed multicast groups
  (see "Multicast visibility" below).
```

## LAG configuration via the Web Interface
Not implemented, yet!

## A Test with IP-MC streaming using vlc
The following is a simple test verifying the IGMP and IP-MC switching capabilities.

You will need 2 Linux/Windows devices with a GUI plus a switch.

Connect the switch to an MC-aware router (e.g. to your home network). Connect the 2 Linux/Windows
devices to the switch. The connection to the router makes sure that Linux/Windows will send
out IGMP messages on the ports connected to the switch, which they will only do if they are aware
that there is a MC-aware router in the network. Make sure the 2 GUI devices are in the home network
(e.g. via DHCP).

Start streaming on one of the Linux/Windows machines:
```
$ vlc your_video.mp4 --sout="#std{access=udp, mux=ts, dst=239.255.0.1:8090}"
```
At this point you should see all switch ports flickering heavily as the MC stream is switched to all
switch ports, including flooding your home network. If you do not see any packets arriving at the switch,
you can force the output interface of vlc by using `--miface=<ifname>`

Enable IGMP on the switch-CLI:
```
> igmp on
```
Once a querier has sent a query, the flickering should stop on all ports except the port where
the streaming device is connected: the switch drops all IP-MC packets as there are no listeners.
Without a querier in the network the switch keeps flooding.

Now, on the second Linux/Windows device start listening to the stream:
```
$ vlc udp://@239.255.0.1:8090
```
You should see the port-led of the port the displaying machine is connected to, to start flickering
and after some synchronization, the video should start playing.

Stopping vlc should also switching of the IP-MC frames to the listening device, i.e. the port-leds
should stop flickering.


## Multicast visibility

The Multicast web page (IGMP tab) shows what is happening on the wire, in addition
to the on/off settings. It is driven entirely by data already available on the
device: `igmp show` from the console and the per-port MIB counters from
`/counters.json`. No extra firmware endpoint was added, so the extra visibility
has no impact on the 8051's tight internal RAM budget.

Two tables are presented:

 * **Multicast forwarding table** — the learned group memberships. This is the
   L3MC table of the ASIC, read back with `TBL_LUTREAD_NEXT_L3MC`. Each row shows
   the group address, source, ingress/querier port, the member ports currently
   receiving the group ("who is watching") and the table index. Ports are shown
   as physical port numbers. Groups that appear here are ones a host joined with
   an IGMP Report.
 * **Broadcast / multicast activity** — a passive listener view. Rates are
   derived from the MIB counters `Interface in/out Broadcast Pkts` and
   `Interface in/out Multicast Pkts`, sampled every 3 seconds. The port with the
   highest broadcast ingress rate is flagged as the likely broadcast ingress; a
   rate above 300 pkt/s raises a possible storm/loop warning. Both tables refresh
   every 3 seconds while the tab is visible and the page is being used.

Some multicast traffic (SSDP/UPnP on 239.255.255.250, mDNS on 224.0.0.251,
LLMNR on 224.0.0.252, etc.) uses a group address without the sender ever issuing
an IGMP Report. Such groups never enter the L3MC forwarding table. To make them
visible anyway, unknown IPv4 multicast frames trapped to the CPU are recorded in
a small 16-entry passive table and printed by `igmp show` as:

```
MCACT <group-ip> <physical-ingress-port> <hits>
```

`hits` is a saturating counter (max 255) that resets on reboot. The web UI uses
these lines to show "sniffed / flooded" groups alongside the learned entries,
using the learned querier port as the ingress when no explicit ingress is known.
Note that link-local groups (224.0.0.0/24) are flooded by the ASIC per RFC 4541
and therefore intentionally never become L3MC members.

`igmp show` also prints diagnostic counters used to trace the learning pipeline:

```
DG rxmc=<a> igmp=<b> q=<c> rep=<d> gateDrop=<e> snoop=<f> learn=<g> valid=<h> hit=<i> write=<j>
V3 rec=<k> skip=<l> lastskip=<ip>
QUERIER <physical ports...>
L3MC <group-ip> idx <hi> <lo> members <physical ports...>
```

`DG` counts, in order: IPv4 multicast frames reaching the handler, frames with
IP protocol IGMP, Queries, Reports/Leaves, frames dropped by the VLAN/IGMP gate,
frames reaching `igmp_snoop()`, `igmp_learn()` calls, calls with a valid group,
table lookups that hit, and table writes. `V3` counts IGMPv3 group records parsed
and skipped. These counters saturate at 65535 and reset on reboot. A `L3RAW`
line is only printed for empty table slots to aid future hardware debugging.

Two details are worth pointing out about interpreting the tables:

 * Port masks in the L3MC table and in the querier mask are logical port bits;
   they are translated to physical port numbers before being printed, so the
   numbers match the other web pages and the port labels on the device.
 * The walker `TBL_LUTREAD_NEXT_L3MC` wraps around to the first valid entry at
   the end of the table. `igmp show` de-duplicates by index so each group is
   printed once.

Because the underlying tables are event-driven (a Report writes a member, a
Leave removes one), the data itself updates immediately. The 3-second interval
is only how often the web page re-reads and re-renders it; with the tab hidden or
after a period of inactivity the polling pauses to save resources.
