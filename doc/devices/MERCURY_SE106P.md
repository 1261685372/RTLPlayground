# Mercury SE106P 1.0.0 R

The [photos and stock flash backup in issue #34](https://github.com/coolsnowwolf/RTLPlayground/issues/34)
identify the board as SE106P. It has four PoE copper ports, a fifth copper
port with an RTL8221B PHY, one SFP+ cage and 4 MiB of flash.

```sh
make -j24 CI=1 MACHINE=MERCURY_SE106P
```

This initial target shares the Mercury SE106 switch profile. It maps ports
1–4 to the internal PHYs, port 5 to SDS0 (RTL8221B at MDIO address 1)
and port 6 to SDS1 (SFP+). The LED mapping and SFP sideband signals
follow the SE106 profile and need hardware verification.

The profile reads the MAC at `0x1ff000`. The supplied backup fails the
unicast address check there, so the firmware falls back to a locally
administered address derived from the chip ID. Keep a full factory backup
before testing the 512 KiB image.

PoE management is disabled pending identification of the PSE controller
and its interface. Power delivery, link speeds, port numbering, LEDs and
SFP+ module detection still need testing on the board.
