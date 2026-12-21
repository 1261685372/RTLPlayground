# Mercury SE106P Pro (2088501834)

Board marked `SE106P Pro 1.0.0 R`, PCB assembly `2088501834`, 4 MiB flash,
RTL8372N + RTL8221D. 5 × 2.5G RJ45 + 1 SFP+ cage. This is a different board
from the [SE106P](MERCURY_SE106P.md) of issue #34. PoE is not controlled by
this profile.

Original issue: [coolsnowwolf/RTLPlayground#41](https://github.com/coolsnowwolf/RTLPlayground/issues/41).

> ## ⚠️ Known issue: the SFP+ cage is NOT working
>
> **The five RJ45 ports work, but the SFP+ cage (panel 6 / SDS1) does not
> pass any traffic.** Module EEPROM detection and the host-side SerDes
> (PCS) lock work, yet both copper modules tested fail to link on their
> RJ45 side: `RxGood` stays 0, the module status byte stays `0x02`
> (`RX_LOS` = 1) and no MAC is learned on port 6.
>
> **This profile is currently only usable for the 5 copper ports.**
> Details and everything tried are in
> [SFP+ cage (SDS1 / panel 6) — NOT WORKING](#sfp-cage-sds1--panel-6--not-working).

```sh
make CI=1 MACHINE=MERCURY_SE106P_PRO
```

Keep a full flash backup. The factory MAC lives at `0x1ff000`.

## Ports

| Panel port | Logical port | Connection | MDI |
| --- | --- | --- | --- |
| 1 | 4 | internal PHY 1 | swapped |
| 2 | 5 | internal PHY 2 | swapped |
| 3 | 6 | internal PHY 3 | straight |
| 4 | 7 | internal PHY 4 | straight |
| 5 | 3 | RTL8221D on SDS0 (MDIO address 1), MAC 3 | — |
| 6 (SFP+) | 8 | SDS1 (MAC 8) | — |

`mdi_cfg = 0x3` matches the factory setting (`0xa90 = 0x3`).

## Verified working items

### LEDs

Every RJ45 LED and the SFP LED is a bi-colour LED wired **anti-parallel
across two pads**: one pad high and the other low lights one colour,
swapping the levels lights the other, equal levels is off. The wiring was
measured by driving pads 0–28 as plain GPIO (`PIN_MUX_0`, `GPIO_OE0`,
`GPIO_OUT0`) and scanning pad levels through the console.

| Panel port | Logical | green pad | yellow pad |
| --- | --- | --- | --- |
| 1 | 4 | pad 4 | pad 5 |
| 2 | 5 | pad 6 | pad 8 |
| 3 | 6 | pad 12 | pad 15 |
| 4 | 7 | pad 18 | pad 21 |
| 5 | 3 | pad 1 | pad 2 |
| 6 (SFP+) | 8 | pad 26 (10G) | pad 27 (2.5G/1G/100M) |

- Pad mux value = `logical_port * 4 + LED-ID`, `0x3f` = unused.
- `LED_GLB_ACTIVE` (0x65d8) stays at its reset value `0x2edb6c89`; the RJ45
  pad pairs are active high. Mapping the green pad to the 2.5G LED-ID and
  the yellow pad to the 1G/100M LED-ID gives green at 2.5G, yellow at
  1G/100M, both off while the port is down.
- `LED_GLB_IO_EN` (0x65dc) resets to `0x47ffff00`, which gates pads
  1/2/4/5/6 off. `MACHINE_CUSTOM_INIT` opens them (`0x76` in byte 0) before
  `leds_control_init()` snapshots the register. Pad 27 is kept
  output-enabled through `high_leds.enable = LED_27`.
- LED sets:
  - Set 0 (logical 3..7): green pad = 2.5G and faster + LINK + ACT;
    yellow pad = 10/100/1000M + LINK + ACT.
  - Set 1 (logical 8): green pad (26) = 10G + LINK + ACT; yellow pad (27)
    = 2.5G/1G/100M + LINK + ACT.
- Verified on hardware: panels 1–5 show green at 2.5G and yellow at 1G
  (LEDs blink with traffic). The SFP+ green LED (pad 26) lights when the
  host-side SDS1 link is up at 10G (or 2.5G); **it does not mean the SFP+
  port passes traffic** (see the known issue above).

### Panel 5 (RTL8221D) data path

Without the fix the port reported link (its LED lit) but no traffic passed.
The SDS0 8b/10b RX pair is inverted on this PCB, as on the
[SE106 NY214010955](MERCURY_SE106_NY214010955.md): `sds_modify(0, 0, 0,
0x0200, 0x0200)` in `MACHINE_CUSTOM_INIT` (SDS0 reg `0x00` page `0x00`
becomes `0x1603`). After the fix panel 5 passes traffic at 1G and 2.5G.

## SFP+ cage (SDS1 / panel 6) — NOT WORKING

**Status: EEPROM/I²C detection and host-side SerDes control work; the data
path does not.** No traffic has ever passed through this port.

### What works

- **EEPROM on I2C bus 0**: `I2CBUS(GPIO47_I2C_SDA0, GPIO46_I2C_SCL0)`.
  An earlier attempt used bus 3 (GPIO41/40), which reads no valid EEPROM.
- EEPROM reads:
  - OEM `SFP-10G-T` (10GBASE-T copper): vendor `OEM`, encoding `0x06`,
    rate `0x67` → `SDS_10GBASER`; `Options: 0x68`; DDM registers readable
    but static (compliance bytes 92–95 are `0x00`, minimal clone).
  - TP-Link `TL-SM410U` (2.5G/1G copper): rate `0x1f` → 2500BASE-X.
- **Module detect = GPIO30** (`ACL_BIT3_EN`), active low, verified
  (0 when a module is seated, 1 after removal).
- **LOS = GPIO37** (taken from the RTL8372 reference layout); measured to
  follow the module RX_LOS pin (high while the module has no line-side
  link, pulled up externally).
- On boot or insertion `handle_sfp()` reads the EEPROM and reconfigures
  SDS1: with the 10G-T module `RTL837X_REG_SDS_MODES` (0x7b20) becomes
  `0x00000342` (SDS1 mode `0x1a` = 10GBASE-R); with the TL-SM410U it
  becomes `0x000002c2` (2500BASE-X). `stat` reports `6 SFP IN 10G` (10G-T)
  after boot and after `reset`; the green LED (pad 26) lights.
- Host-side SerDes state with the 10G-T module: `sdsget 1 05 00 = 0x100d`
  (PCS sync + link), `sdsget 1 01 1d = 0x0100` (SIG_OK).

### What fails

- **OEM SFP-10G-T (10GBASE-T)**: `stat 6` shows `TxGood` increasing, but
  `RxGood = 0`, `RxBad = 0`, `MACs = 0`, and the module status byte
  (A2h byte 110, shown as `State` by the `sfp` command) stays `0x02`
  (RX_LOS = 1). The module's RJ45 side never links. Re-seating the module,
  forcing `sfp 6 1g` and writing page 0 reg 0 bit 8 (`0x1703`) did not
  change anything.
- **TP-Link TL-SM410U (2.5GBASE-T)**: with TX_DISABLE released the host
  sees `SIG_OK` (`01 1d = 0x8100`), but `05 00` stays `0x000c` (no PCS
  sync) and port 6 stays `Down` (`TxGood = RxGood = 0`).
- **Copper-side reference test**: the same router LAN port and cable link
  fine at 1000M on panel 1 and the router MAC is learned, so the router,
  cable and the switch's copper ports are not the cause.
- **TX_DISABLE**: it is not wired to a SoC GPIO. An I²C GPIO expander
  (PCA9554-style) is present on I²C bus 1 (`GPIO49/48`,
  `PIN_MUX_1 |= 0x2800`, 7-bit address `0x21`); it powers up with all pins
  as inputs. In the sibling SE106 reference P0.1 = TX_DISABLE,
  P0.2 = detect, P0.0 = LOS. Pulling P0.1 low by I²C did not make the
  10G-T link, and pulling each of the 16 expander pins low (7 s each,
  P0.1 for 16 s) produced no link either. For the TL-SM410U, pulling P0.1
  low only produces `SIG_OK` without PCS sync.
- This profile currently keeps `pin_tx_disable = GPIO_NA` and does not
  configure the expander (`gpio_exp`), matching the state in which the
  copper-port tests were done.

### To finish

- Add the I²C GPIO expander to the profile (`gpio_exp`, bus 1 / 0x21,
  P0.1 = TX_DISABLE) so the TL-SM410U is enabled on boot, then debug the
  2500BASE-X AN/PCS lock on SDS1.
- Confirm with a known-good 10G/2.5G SFP module (or DAC/optical module)
  whether the issue is limited to copper SFP modules or is in the SDS1
  data path itself.

## System LEDs

The power LED lights and the red LED near the button stays off; they are
not driven by the LED pad mux and were left as-is.

## Notes

- PoE is not implemented.
- **The SFP+ cage is not working yet** (see above); only the 5 copper
  ports are usable.
- Panels 1–5 were verified at 1G and 2.5G (link, traffic, LED colours).
  No 10G line-rate throughput benchmark was run.
