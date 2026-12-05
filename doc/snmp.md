# Read-only SNMPv2c

SNMP starts disabled. Opening the System page or setting a manager and
community leaves UDP 161 unbound. Enable the agent explicitly after configuring
both. The agent uses the primary management IPv4 address.

In **System → SNMP**, enter the manager IP and CIDR prefix, set a community,
enable the agent, and click **Apply**. Use **Save to flash** to restore these
settings on later boots. A blank community field keeps the configured value.

The same settings are available over UART or the authenticated Web Console.

```text
snmp manager 192.0.2.250/32
snmp community <community>
snmp on
snmp show
snmp off
```

Use a prefix from 1 to 32 and a community of 1–32 printable ASCII characters
without spaces. SNMPv2c sends the community in plaintext. The startup
configuration stores it in plaintext for replay.

GET, GETNEXT, and GETBULK expose system information, IF-MIB interface names,
status and speeds, and native 32-bit and 64-bit counters. The interface
indices follow the front-panel port numbers. Down ports retain their rows, with
speed zero. GETBULK responses are limited to 484 bytes. An unavailable hardware
measurement returns `genErr`. `sysObjectID.0` returns `noSuchObject` pending
an assigned product OID.
