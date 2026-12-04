#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.flash_sio = 1,
	.log_to_phys_port = {NOP, NOP, NOP, 5, 1, 2, 3, 4, 6},
	// Port 5 is handled by the external RTL8221B.
	.sds_settings[0] = EPHY_RTL8221B(PHY_ADDR_RTL8221B_DEFAULT, GPIO_NA),
	// Port 6 is the SFP+ cage. GPIO assignments follow the 5+1 reference.
	.sds_settings[1].usage = SDS_SFP,
	.sds_settings[1].sds_settings_t.sfp.pin_detect = GPIO30_ACL_BIT3_EN,
	.sds_settings[1].sds_settings_t.sfp.pin_los = GPIO37,
	.sds_settings[1].sds_settings_t.sfp.pin_tx_disable = GPIO_NA,
	.sds_settings[1].sds_settings_t.sfp.i2c = I2CBUS(GPIO39_I2C_SDA4, GPIO40_I2C_SCL3_MDC1),
	.reset_pin = GPIO_NA,
	.high_leds = { .mux = LED_27 | LED_28_SYS | LED_29, .enable = LED_28_SYS | LED_29 },
	.port_led_set = {0, 0, 0, 0, 0, 0, 0, 0, 1},
	.led_sets = {
		{ /* RJ45 speed and activity LEDs */
			LEDS_2G5 | LEDS_LINK | LEDS_ACT,
			LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT,
			0,
			0
		},
		{ /* SFP+ link and speed LEDs */
			LEDS_10G | LEDS_LINK | LEDS_ACT,
			LEDS_5G | LEDS_2G5 | LEDS_1G | LEDS_100M | LEDS_10M | LEDS_LINK | LEDS_ACT,
			0,
			0
		},
	},
	.led_mux_custom = 1,
	// OEM maps two enabled LED outputs to each of ASIC ports 3 through 8.
	.led_mux = {
		0x0c, 0x0d, 0x10, 0x10, 0x11, 0x14, 0x14, 0x3f, 0x15, 0x16,
		0x18, 0x3f, 0x19, 0x3f, 0x3f, 0x1a, 0x3f, 0x3f, 0x1c, 0x3f,
		0x3f, 0x1d, 0x3f, 0x3f, 0x1e, 0x21, 0x20, 0x22,
	},
};

MACHINE_CUSTOM_INIT(
	// Enable the OEM LED pads and the global LED output.
	REG_SET(RTL837X_REG_LED_GLB_IO_EN, 0x7624155bUL);

	// Restore the OEM pin mux fields for pads 0 through 29.
	reg_read_m(RTL837X_PIN_MUX_0);
	sfr_mask_data(0, 0xff, 0xa4);
	sfr_mask_data(1, 0xff, 0xea);
	sfr_mask_data(2, 0xff, 0xdb);
	sfr_mask_data(3, 0x3f, 0x39);
	reg_write_m(RTL837X_PIN_MUX_0);
)
