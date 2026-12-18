#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

/*
 * Mercury SE106P Pro, PCB silk "SE106P Pro 1.0.0 R", PCB assembly 2088501834.
 *
 * 5 x 2.5G RJ45 ports (4 internal PHYs + 1 external RTL8221D-class PHY on
 * SDS0) and one SFP+ cage on SDS1.  This is a different board from the
 * SE106P of issue #34.  PoE is not controlled by this profile.
 *
 * MDI pairs: panels 1 and 2 are swapped, panels 3 and 4 are straight, which
 * matches the factory setting (0xa90 = 0x3).  With the inherited default
 * none of the copper ports get link.
 *
 * LED wiring was located on hardware by driving pads 0-28 as plain GPIO
 * (PIN_MUX_0, GPIO_OE0, GPIO_OUT0) and scanning pad levels.  Every RJ45 LED
 * is a bi-colour LED wired anti-parallel across two pads (one pad high and
 * the other low lights one colour, swapping the levels lights the other
 * colour, equal levels is off):
 *
 *   panel 1 (logical 4): green  pad  4, yellow pad  5
 *   panel 2 (logical 5): green  pad  6, yellow pad  8
 *   panel 3 (logical 6): green  pad 12, yellow pad 15
 *   panel 4 (logical 7): green  pad 18, yellow pad 21
 *   panel 5 (logical 3): green  pad  1, yellow pad  2
 *   SFP     (logical 8): pads 26/27, pad 26 low + pad 27 high = green,
 *                        pad 26 high + pad 27 low = yellow
 *
 * LED_GLB_ACTIVE stays at its reset value (0x2edb6c89): the RJ45 pad pairs
 * are active high, so mapping the green pad to the "2.5G and faster" LED-ID
 * and the yellow pad to the "1G/100M" LED-ID gives green at 2.5G, yellow at
 * 1G/100M and both pads low when the port is down.  For the SFP cage,
 * logical port 8 drives pad 26 as the 10G LED-ID (green) and pad 27 as the
 * 2.5G/1G/100M LED-ID (yellow); pad 27 is kept output-enabled through
 * high_leds.enable.
 *
 * Pads 1/2/4/5/6 are gated off by the reset value of LED_GLB_IO_EN
 * (0x47ffff00).  MACHINE_CUSTOM_INIT opens them before leds_control_init()
 * snapshots that register.
 *
 * SFP+ cage (SDS1 / MAC 8) -- KNOWN ISSUE: NOT WORKING YET:
 *   The cage is detected and the host-side SerDes locks, but NO traffic
 *   passes through SFP modules.  Both copper modules tested (OEM
 *   SFP-10G-T, 10GBASE-T, and TP-Link TL-SM410U, 2.5GBASE-T) stay
 *   unlinked on their RJ45 side: the module status byte stays 0x02
 *   (RX_LOS), RxGood stays 0 and no MAC is learned.  Do not advertise the
 *   SFP+ port as functional until this is resolved.
 *   - EEPROM is on I2C bus 0: SDA = GPIO47_I2C_SDA0, SCL = GPIO46_I2C_SCL0.
 *     Verified: reads OEM SFP-10G-T (rate 0x67 -> SDS_10GBASER) and
 *     TP-Link TL-SM410U (rate 0x1f -> 2500BASE-X).
 *   - Module detect = GPIO30 (ACL_BIT3_EN), active low, verified.
 *     LOS = GPIO37 (from the RTL8372 reference layout, measured to follow
 *     the module RX_LOS).
 *   - TX_DISABLE is not wired to a SoC GPIO; it is driven by an on-board
 *     I2C GPIO expander (I2C bus 1 on GPIO49/48, 7-bit address 0x21,
 *     P0.1 = TX_DISABLE, active low) which this profile does not manage.
 *     Pulling P0.1 low makes the TL-SM410U emit a signal (SIG_OK appears)
 *     but its PCS still does not sync.
 */
__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.mac_flash_offset = 0x1ff000,
	// Panels 1 and 2 have MDI pairs swapped; panels 3 and 4 are straight.
	.mdi_cfg = MDI_CFG(MDI_SWAPPED, MDI_SWAPPED, MDI_STRAIGHT, MDI_STRAIGHT),
	// Logical ports 3..8: panels 5, 1, 2, 3, 4 and the SFP+ cage.
	.log_to_phys_port = {NOP, NOP, NOP, 5, 1, 2, 3, 4, 6},
	// External RTL8221D on SDS0 at MDIO address 1 (EPHY_RTL8221B profile).
	.sds_settings[0] = EPHY_RTL8221B(1, GPIO_NA),
	// SFP+ cage: detection/EEPROM work, data path NOT working yet (see header).
	.sds_settings[1].usage = SDS_SFP,
	.sds_settings[1].sds_settings_t.sfp.pin_detect = GPIO30_ACL_BIT3_EN,
	.sds_settings[1].sds_settings_t.sfp.pin_los = GPIO37,
	.sds_settings[1].sds_settings_t.sfp.pin_tx_disable = GPIO_NA,
	// SFP EEPROM is on I2C bus 0 (GPIO47 SDA0 / GPIO46 SCL0).
	.sds_settings[1].sds_settings_t.sfp.i2c =
		I2CBUS(GPIO47_I2C_SDA0, GPIO46_I2C_SCL0),
	.reset_pin = GPIO_NA,
	// Pad 27 is the SFP yellow LED; leds_setup() must not gate it off.
	.high_leds = { .mux = 0, .enable = LED_27 },
	.port_led_set = {[MAC_SDS1] = 1},
	.led_sets = {
		{	/* Set 0: logical ports 3..7 (panels 5, 1, 2, 3, 4) */
			/* LED-ID 0: always off */
			0,
			/* LED-ID 1 (green pad): 2.5G and faster, blink on activity.
			 * The RTL8221D on SDS0 reports a 2.5G link using the
			 * two-pair 2.5G encoding, so LEDS_TWO_PAIR_2G5 is needed
			 * for panel 5.  The 5G/10G bits are inert on the internal
			 * 2.5G PHYs. */
			LEDS_10G | LEDS_TWO_PAIR_5G | LEDS_5G | LEDS_TWO_PAIR_2G5 |
			LEDS_2G5 | LEDS_LINK | LEDS_ACT,
			/* LED-ID 2 (yellow pad): 10/100/1000M, blink on activity */
			LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT,
			/* LED-ID 3: unused */
			0,
		},
		{	/* Set 1: logical port 8 (SFP+ cage): green = 10G (pad 26),
			 * yellow = 2.5G/1G/100M (pad 27), both blink on activity */
			0,
			LEDS_10G | LEDS_LINK | LEDS_ACT,
			LEDS_2G5 | LEDS_1G | LEDS_100M | LEDS_LINK | LEDS_ACT,
			0,
		},
	},
	// LED pad mux: value = logical_port * 4 + led_id, 0x3f = unused.
	//   pad  1 = 0x0d  panel 5 (logical 3) green,  2.5G
	//   pad  2 = 0x0e  panel 5 (logical 3) yellow, 10/100/1000M
	//   pad  4 = 0x11  panel 1 (logical 4) green,  2.5G
	//   pad  5 = 0x12  panel 1 (logical 4) yellow, 10/100/1000M
	//   pad  6 = 0x15  panel 2 (logical 5) green,  2.5G
	//   pad  8 = 0x16  panel 2 (logical 5) yellow, 10/100/1000M
	//   pad 12 = 0x19  panel 3 (logical 6) green,  2.5G
	//   pad 15 = 0x1a  panel 3 (logical 6) yellow, 10/100/1000M
	//   pad 18 = 0x1d  panel 4 (logical 7) green,  2.5G
	//   pad 21 = 0x1e  panel 4 (logical 7) yellow, 10/100/1000M
	//   pad 26 = 0x21  SFP     (logical 8) green,  10G
	//   pad 27 = 0x22  SFP     (logical 8) yellow, 2.5G/1G/100M
	.led_mux_custom = 1,
	.led_mux = {
		0x3f, 0x0d, 0x0e, 0x3f, 0x11, 0x12, 0x15, 0x3f,
		0x16, 0x3f, 0x3f, 0x3f, 0x19, 0x3f, 0x3f, 0x1a,
		0x3f, 0x3f, 0x1d, 0x3f, 0x3f, 0x1e, 0x3f, 0x3f,
		0x3f, 0x3f, 0x21, 0x22,
	},
};

MACHINE_CUSTOM_INIT(
	// Open the LED output gates for pads 1/2/4/5/6 (they are closed by the
	// reset value of LED_GLB_IO_EN).
	reg_read_m(RTL837X_REG_LED_GLB_IO_EN);
	sfr_mask_data(0, 0x76, 0x76);
	reg_write_m(RTL837X_REG_LED_GLB_IO_EN);

	// SDS0 (RTL8221D, panel 5): the 8b/10b RX pair is inverted on this PCB.
	// Without it the port reports link (LED on) but no traffic passes.
	sds_modify(0, 0, 0, 0x0200, 0x0200);
)
