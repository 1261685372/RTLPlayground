# Ruiying RY-5GT-1SX

| Brand | Model | Managed | PCB | Flash | Chip |
|---|---|---|---|---|---|
| Ruiying | RY-5GT-1SX | No | FG-5GT-1SX_V1.1 | 4 MiB | RTL8372 family + RTL8221B |

The board photos show four grouped RJ45 ports, a separate RJ45 uplink and an
SFP+ cage. The photos identify the external PHY as RTL8221B, and the 4 MiB
factory image contains RTL8372N and RTL8221B initialization strings.
[Board photos and factory Flash backup](https://github.com/coolsnowwolf/RTLPlayground/issues/8)

```sh
make MACHINE=RUIYING_RY_5GT_1SX CI=1
```

The profile uses the common RTL8372 5+1 topology. SDS0 serves the fifth
RJ45 port via the RTL8221B, and SDS1 serves the SFP+ cage. SFP module detect
(GPIO30), LOS (GPIO37), I²C (GPIO39/40), the PHY address and the LED
configuration follow the reference design and await hardware verification.
Flash reads use single I/O.

The build produces a 512 KiB SPI image for the first `0x80000` bytes of
Flash. Keep the complete factory image for recovery.
