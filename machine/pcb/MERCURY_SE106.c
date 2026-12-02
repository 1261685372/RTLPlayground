#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.mac_flash_offset = 0x1ff000,
	// SDS0 serves copper port 5. SDS1 serves the SFP+ cage.
	.log_to_phys_port = {NOP, NOP, NOP, 5, 1, 2, 3, 4, 6},
	.sds_settings[0] = EPHY_RTL8221B(1, GPIO_NA),
	.sds_settings[1].usage = SDS_SFP,
	// SFP sideband wiring follows the DX-1006N reference pending board validation.
	.sds_settings[1].sds_settings_t.sfp.pin_detect = GPIO30_ACL_BIT3_EN,
	.sds_settings[1].sds_settings_t.sfp.pin_los = GPIO37,
	.sds_settings[1].sds_settings_t.sfp.pin_tx_disable = GPIO_NA,
	.sds_settings[1].sds_settings_t.sfp.i2c = I2CBUS(GPIO39_I2C_SDA4, GPIO40_I2C_SCL3_MDC1),
	.reset_pin = GPIO_NA,
	.port_led_set = {[MAC_SDS1] = 1},
	.led_sets = {
		{0, LEDS_2G5 | LEDS_LINK | LEDS_ACT,
		 LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT, 0},
		{0, LEDS_10G | LEDS_LINK | LEDS_ACT,
		 LEDS_2G5 | LEDS_1G | LEDS_LINK | LEDS_ACT, 0},
	},
	// LED pad mux fields written by the stock firmware.
	.led_mux_custom = 1,
	.led_mux = {0x3f, 0x11, 0x12, 0x3f, 0x15, 0x16, 0x19, 0x1a,
		    0x1d, 0x3f, 0x1e, 0x0d, 0x3f, 0x0e, 0x21, 0x3f,
		    0x22, 0x3f, 0x3f, 0x3f, 0x3f, 0x3f, 0x3f, 0x3f,
		    0x3f, 0x3f, 0x3f, 0x3f},
};
