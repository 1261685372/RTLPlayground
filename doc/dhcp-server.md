# DHCP server

Open **DHCP Services → DHCP Server** to configure the IPv4 address pool and enable the server. The server starts disabled. It serves one management VLAN and requires a static /24 management address. The configured gateway and first DNS server are advertised when set. The address pool must exclude the switch and gateway addresses.

The default pool is .100 through .107, with one-hour leases. To select a different pool, stop the server and enter the first host octet and number of addresses. For example, this selects .120 through .125 in the management subnet.

```text
dhcpd off
dhcpd pool 120 6
dhcpd on
dhcpd
```

Use **Save to flash** to retain the settings after a reboot. Save the static management network settings before the DHCP server commands when editing the startup configuration directly. The lease table is held in RAM and starts empty after reboot.

The implementation draws on the fixed lease pool and service controls in [PR #199](https://github.com/RTLPlayground/firmware/pull/199) and the DHCP packet handling in [PR #85](https://github.com/RTLPlayground/firmware/pull/85).
