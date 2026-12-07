#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.flash_sio = 1,
	.log_to_phys_port = {NOP, NOP, NOP, 5, 1, 2, 3, 4, NOP},
	// The RTL8221D on port 5 uses the existing RTL8221-family SDS0 path.
	.sds_settings[0] = EPHY_RTL8221B(PHY_ADDR_RTL8221B_DEFAULT, GPIO_NA),
	.sds_settings[1].usage = SDS_UNUSED,
	.reset_pin = GPIO_NA,
	.led_sets = {
		{
			LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT,
			LEDS_2G5 | LEDS_LINK | LEDS_ACT,
			0, 0,
		},
	},
};
