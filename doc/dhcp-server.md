# DHCP server

Open **DHCP Services → DHCP Server** to enable the server and set the address range, gateway, up to two DNS servers, the lease duration, and Option 43. The server starts disabled. Its VLAN selection defaults to the management VLAN and follows that VLAN when the management VLAN changes. Stop the server before changing the service VLAN, server IP or address range.

The server requires a static /24 management address. For a different service VLAN, enter a server IP in the client's /24, or leave it blank to reuse the management address. Each service has a single pool of up to eight contiguous addresses. Exclude the service IP and the advertised gateway from the pool. A blank gateway inherits the management gateway if it belongs to the service subnet. A blank DNS 1 inherits the first system DNS server.

The default pool is .100 through .107, with one-hour leases. The lease duration accepts 1 through 65,535 seconds. Option 43 accepts up to 32 bytes as HEX or printable ASCII. For example, HEX `0102ff00` advertises four bytes. Select **None** to omit the option.

The legacy pool command remains available. This example selects .120 through .125 in the configured service subnet.

```text
dhcpd off
dhcpd pool 120 6
dhcpd on
dhcpd
```

Use **Save to flash** to retain the settings after a reboot. Save the static management network settings before the DHCP server commands when editing the startup configuration directly. The lease table is held in RAM and starts empty after reboot.

The implementation draws on the fixed lease pool and service controls in [PR #199](https://github.com/RTLPlayground/firmware/pull/199) and the DHCP packet handling in [PR #85](https://github.com/RTLPlayground/firmware/pull/85).
