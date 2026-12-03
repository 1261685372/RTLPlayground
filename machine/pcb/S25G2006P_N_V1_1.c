#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.log_to_phys_port = {NOP, NOP, NOP, 5, 1, 2, 3, 4, 6},
	// Use the reference MDIO addresses and leave PHY polarity at its power-on setting.
	.sds_settings = {
		{
			.usage = SDS_EPHY,
			.sds_settings_t.ephy = {
				.type = RTL8261BE,
				.phy_addr = PHY_ADDR_RTL8261BE_MAC3_DEFAULT,
				.reset_pin = GPIO_NA,
			},
		},
		{
			.usage = SDS_EPHY,
			.sds_settings_t.ephy = {
				.type = RTL8261BE,
				.phy_addr = PHY_ADDR_RTL8261BE_MAC8_DEFAULT,
				.reset_pin = GPIO_NA,
			},
		},
	},
	.reset_pin = GPIO_NA,
	.port_led_set = {0, 0, 0, 1, 0, 0, 0, 0, 1},
	.led_sets = {
		{LEDS_2G5 | LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT},
		{LEDS_10G | LEDS_5G | LEDS_2G5 | LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT},
	},
};
