#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.flash_sio = 1,
	.log_to_phys_port = {NOP, NOP, NOP, 5, 1, 2, 3, 4, NOP},
	// Panel ports 1/2 (logical 4/5) need swapped MDI pairs; panel ports 3/4
	// (logical 6/7) are wired straight. Matches the factory firmware value
	// 0xa90 = 0x3 (verified on hardware: swapping port 4 breaks its link).
	.mdi_cfg = MDI_CFG(MDI_SWAPPED, MDI_SWAPPED, MDI_STRAIGHT, MDI_STRAIGHT),
	// The RTL8221D on port 5 uses the existing RTL8221-family SDS0 path.
	.sds_settings[0] = EPHY_RTL8221B(PHY_ADDR_RTL8221B_DEFAULT, GPIO_NA),
	.sds_settings[1].usage = SDS_UNUSED,
	.reset_pin = GPIO_NA,
	.led_sets = {
		{	/*
			 * green: 2.5G, yellow: 10/100/1000M, blink on activity.
			 * The RTL8221D on SDS0 reports its 2.5G link to the LED engine
			 * as the two-pair 2.5G encoding, so LED0 also selects all
			 * multi-gigabit encodings (extended nibble 0xf in 0x6528,
			 * verified on hardware: without it the green LED never lights
			 * on port 5). No 5G or 10G link can occur on these copper
			 * ports, so the extra bits are inert.
			 */
			LEDS_10G | LEDS_TWO_PAIR_5G | LEDS_5G | LEDS_TWO_PAIR_2G5 |
			LEDS_2G5 | LEDS_LINK | LEDS_ACT,
			LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT,
			0, 0,
		},
	},
	// Custom LED pad mapping, verified on hardware with 1G (yellow) and
	// 2.5G (green) links on every panel port:
	//   pad 06 -> panel 5 green (logical port 3, LED0)
	//   pad 08 -> panel 5 yellow (logical port 3, LED1)
	//   pad 09/0a -> panel 4 green/yellow (logical 7, LED0/LED1)
	//   pad 0c/0f -> panel 3 green/yellow (logical 6, LED0/LED1)
	//   pad 12/15 -> panel 2 green/yellow (logical 5, LED0/LED1)
	//   pad 18/19 -> panel 1 green/yellow (logical 4, LED0/LED1)
	// Remaining pads are disabled (0x3f).
	.led_mux_custom = 1,
	.led_mux = {
		0x3f, 0x3f, 0x3f, 0x3f, 0x3f, 0x3f, 0x0c,
		0x3f, 0x0d, 0x1c, 0x1d, 0x3f, 0x18, 0x3f,
		0x3f, 0x19, 0x3f, 0x3f, 0x14, 0x3f, 0x3f,
		0x15, 0x3f, 0x3f, 0x10, 0x11, 0x3f, 0x3f,
	},
};

/*
 * The stock firmware gates the LED pads 0-7 off in RTL837X_REG_LED_GLB_IO_EN
 * (0x65dc), but panel port 5's green LED is wired to pad 6. Open its gate
 * before leds_control_init() snapshots the register as runtime default, so
 * "leds panel/ports" toggles keep it enabled.
 */
MACHINE_CUSTOM_INIT(
	reg_bit_set(RTL837X_REG_LED_GLB_IO_EN, 6);
)
