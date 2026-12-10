# Change Log

## [0.x] - 2026-xx-XX

## Added

- Devices
  - Support the POE Plus S604GTP-2SX-SL (PCB marking `Hasivo RTL-4GT-2S+ V1.04`), an
    RTL8372 based 4x2.5G PoE + 2xSFP+ switch. The power LED (SYS LED, pad 28) is
    active-high on this board and is flipped in the board's init hook. PoE works
    standalone but is not configurable, the per-port PoE LEDs and the reset
    button do not work. New machine target `MACHINE_S604GTP_2SX_SL`, see
    `doc/devices/RTL-4GT-2S+_V1.04.md`.
  - Support the hongyavision HYWS-SGT0204S (PCB marking `2G5F4_10G2_V1.01`), an
    RTL8372 based 4x2.5G + 2xSFP+ unmanaged switch with a 512 KB Bright Moon
    `T25S40` flash. It is a sibling of the KP-9000-6XH-X2 (2M-PCB43-V1.1) with
    the two SFP+ cages wired the other way round (physical 5 is on SDS1,
    physical 6 on SDS0), no reset button fitted, wrong silkscreen labels on the
    serial header, `LED_GLB_IO_EN` bit 6 has to be set for the port LEDs to
    work, and the fitted T25S40 cannot be read in DIO mode on this board, so the
    target selects single-IO flash reads (`flash_sio`). New machine target
    `MACHINE_2G5F4_10G2_V1_01`, see `doc/devices/2G5F4_10G2_V1.01.md`.

- Web UI
  - Compress the embedded assets (minify + gzip) and switch to a single-page layout. #315
  - Replace the multi-page UI with a themed single-page app: light, dark and Selenized themes following the browser by default,
    English, Japanese and Chinese, save to flash merges the command log into the startup config and verifies the write,
    firmware images are checked in the browser before upload. #429

## Changed

- Web UI
  - The web session expires after one hour without a request (was 200 seconds). The UI stops
    polling while its tab is hidden, so with 200 seconds switching tabs for a few minutes logged
    you out. `session <seconds>` still sets it.

## Fixed

- LEDs
  - ZX-SWTG015AS (PCB-SWTG115AS-V1.0-11639): a 1G copper link lit two LEDs, the
    green one plus the amber one, because the board inherited the DX-1006N LED
    set 0 where `LED0` was driven with `LEDS_LINK | LEDS_ACT` for every speed and
    1G was additionally assigned to `LED2`. The board now has its own definition
    that lights exactly one LED per speed and blinks it with traffic: green at
    2.5G on `LED0`, amber at 1G, 500M, 100M and 10M on `LED2`. `LED1`, which the
    factory dump configured for 2.5G, does not drive a pad on this PCB. The SFP+
    LED set is unchanged. The register state was verified on hardware with
    `regset 6548 00000141`. #22
  - MIMC D4S2TX (PCB-K0402W-V3.0): the copper port LEDs showed green at 1G/100M
    and amber at 2.5G. On this PCB the amber pad is `LED0` and the green pad is
    `LED1`, opposite to the older K0402W V1/V2 boards, and `LED2` does not drive
    a visible LED. LED set 0 now lights amber at 1G, 100M and 10M on `LED0` and
    green at 2.5G on `LED1`, both blinking with traffic. The SFP+ LED set is
    unchanged. The register state was verified on hardware with
    `regset 6548 01410174`. #21

- SFP ports
  - Ruiying RY-4GT-2SX (PCB marking `FG-4GT-2SX_V2.0`): a 1G or 2.5G module in
    the right SFP cage (physical port 6, SerDes 0) linked (1000M for a 1G module, 2.5G
    for a 2.5G one) but passed no
    traffic, while the same module worked in the left cage. The SerDes reported
    `SIG_OK` and `SYNC_OK`, the MAC kept transmitting, and the receive side
    stayed at zero, so it looked like a dead VLAN or a broken module. The 8B/10B
    receive pair of SDS 0 is inverted on this PCB just like SDS 1, and the board
    init only set that bit for SDS 1, so the receiver decoded an inverted bit
    stream and dropped every frame before the MAC counters. The board's init hook
    now sets the SDS 0 receive polarity as well (`sds 0` page `0x00` register
    `0x00` bit 9), the same way `PCB_K0402W_V3_0` does it. Verified on hardware with a 1G and a
    2.5G GPON stick: with the bit cleared `RxGood` freezes and the module stops
    answering, with the bit set `RxGood` climbs with the traffic.
  - The speed set with `sfp <slot> <speed>` was lost at the next power cycle:
    `sfp` was missing from the list of commands the configuration replay
    accepts, so the web UI silently dropped the line when it merged and saved
    the running configuration, and the port went back to the rate the module
    declares. `sfp <slot> <speed>` is part of the startup configuration now. The
    hint on the port panel said the setting was not saved; it says the opposite
    now.
  - Huawei MA5671A GPON sticks were driven at 1000M. The host side of these
    sticks runs 2500BASE-X, but their EEPROM declares `1000BASE-X` as the
    signalling rate (byte 12 = `0x0c`), so `sfp_rate_to_sds_config()` selected
    1000BASE-X and the link came up as a 1G link. The EEPROM is write protected
    from the host, so this cannot be corrected on the module. A new quirk bit
    `SFP_QUIRK_2G5` forces 2500BASE-X for the MA5671A; it only overrides a rate
    that maps to 1000BASE-X, and an explicit `sfp <slot> <speed>` still wins.
    Verified on hardware on an SKS3200M-8GPY1XF (port 9) without any `sfp` line
    in the startup configuration: `sds` reports `0x0acd` (SDS 1 = `0x16`,
    2500BASE-X) and the port passes traffic at 2.5G.

- 10G RJ45 ports (RTL8261BE)
  - On the Hasivo S600WP-4GT-2XGT-SE the ports linked but received nothing. They now receive at 1G,
    2.5G, 5G and 10G.
  - New machine field `rtl8261_sds_inv` for the RTL8261BE SerDes lane polarity (MMD30 0xc1,
    `PHY_MMD30_SDS_GLOBAL_CFG`, flags `RTL8261_HSO_INV` and `RTL8261_HSI_INV`), set per board.
    The ZX310S boards keep `RTL8261_HSI_INV` (0xc1 = 0x0167), the S600W(P)-4GT-2XGT-SE needs
    `RTL8261_HSO_INV` (0x01a7) like its stock firmware.
  - Hasivo S600W(P)-4GT-2XGT-SE: front ports 5 and 6 were swapped in the web interface and CLI.

- Time
  - `rtl8372_init()` sets SDS 0 to SGMII as the stock firmware does. The masks were 0, so on RTL8372
    boards without 10G ports both SerDes stayed off, and with SDS 0 off `RTL837X_REG_SEC_COUNTER`
    does not hold a written value: NTP never retried after a failed first attempt at boot and
    froze the clock after a sync.
  - Uptime stayed 0 with an empty SFP slot on SDS 0: SDS 0 now stays in SGMII instead of off.

- Web UI
  - Firefox no longer fills a saved login into the new admin password fields. It also put the
    user name into the NTP poll interval, which marked the Time card as edited, so it kept its
    defaults (NTP off, no server, UTC-12:00) instead of the switch's settings.
  - Accept firmware uploads regardless of the file part's MIME type, including
    `application/macbinary` sent by Chrome on macOS for `.bin` files.

- Health
  - `HEALTH=1` builds no longer write past the phase timing arrays at the LLDP checkpoint, which
    corrupted the `link` slow counter and the DHCP client state. #658
- Config
  - A startup configuration line longer than the command buffer no longer stops the replay:
    the offending line is skipped and the following lines are still applied.
  - The web UI and the configuration upload now refuse a line the replay cannot take,
    instead of writing it to flash.

- Startup
  - Initialised and zero-initialised globals above xdata 0x4000 now get their values at boot.
    Hardware reset leaves SFR 0x97 at 1, which maps xdata 0x4000-0xbfff to the flash image,
    and it was cleared only in `main()`, after the C startup code had copied and cleared them.
    This showed as a random web session timeout and LLDP blocked on some ports without config.

- 10G RJ45 ports (RTL8261BE)
  - `port <n> auto` now advertises 5G and 10G on these ports, it left a 10G partner at 2.5G. The
    forced 5G and 10G settings advertise their speed instead of 2.5G.

## Breaking changes

- Config
  - VLAN don't accept port `u`-suffix anymore.
    So `vlan 1 4u` is not valid anymore.
    Replace it with `vlan 1 4`.
- Commands
  - port zero/`0` is treated as the `CPU_PORT`. #326
  - Many commands don't accept the CPU_PORT anymore. See #334.
    When the CPU_PORT is needed, the command/service will add the CPU_PORT automaticly.
    Only `isolate` accept the CPU_PORT as destination port.

## [v0.1_aplha] - 2025-11-03

First release.