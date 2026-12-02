#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.flash_sio = 1,
	.log_to_phys_port = {NOP, NOP, NOP, 6, 1, 2, 3, 4, 5},
	.sds_settings[1].usage = SDS_SFP,
	.sds_settings[1].sds_settings_t.sfp.pin_detect = GPIO38,
	.sds_settings[1].sds_settings_t.sfp.pin_los = GPIO_NA,
	.sds_settings[1].sds_settings_t.sfp.pin_tx_disable = GPIO_NA,
	.sds_settings[1].sds_settings_t.sfp.i2c = I2CBUS(GPIO39_I2C_SDA4, GPIO40_I2C_SCL3_MDC1),
	.sds_settings[0].usage = SDS_SFP,
	.sds_settings[0].sds_settings_t.sfp.pin_detect = GPIO37,
	.sds_settings[0].sds_settings_t.sfp.pin_los = GPIO_NA,
	.sds_settings[0].sds_settings_t.sfp.pin_tx_disable = GPIO_NA,
	.sds_settings[0].sds_settings_t.sfp.i2c = I2CBUS(GPIO41_I2C_SDA3_MDIO1, GPIO40_I2C_SCL3_MDC1),
	.reset_pin = GPIO_NA,
	.high_leds = { .mux = LED_27 | LED_28_SYS | LED_29, .enable = LED_28_SYS | LED_29 },
	.port_led_set = {0, 0, 0, 1, 0, 0, 0, 0, 2},
	.led_sets = {
		// OEM SET0: 0x6548 = 0x01540141.
		{LEDS_2G5 | LEDS_LINK | LEDS_ACT,
		 LEDS_1G | LEDS_100M | LEDS_LINK | LEDS_ACT, 0, 0},
		// OEM SET1/SET2: 0x6540/0x6538 = 0x00000144, with 10G enabled.
		{LEDS_10G | LEDS_1G | LEDS_LINK | LEDS_ACT, 0, 0, 0},
		{LEDS_10G | LEDS_1G | LEDS_LINK | LEDS_ACT, 0, 0, 0},
	},
	.led_mux_custom = 1,
	// Unprogrammed mux fields belong to disabled LED pins.
	.led_mux = {
		0x0c, 0x01, 0x04, 0x10, 0x11, 0x09, 0x14, 0x3f, 0x15, 0x10,
		0x18, 0x3f, 0x19, 0x3f, 0x3f, 0x15, 0x3f, 0x3f, 0x1c, 0x3f,
		0x3f, 0x1d, 0x3f, 0x3f, 0x1c, 0x20, 0x20, 0x21,
	},
};

MACHINE_CUSTOM_INIT(
	// Apply the LED and pin routing selected by the OEM startup routine.
	REG_SET(RTL837X_REG_LED_GLB_IO_EN, 0x32241559UL);
	reg_read_m(RTL837X_PIN_MUX_0);
	sfr_mask_data(0, 0xff, 0xa6);
	sfr_mask_data(1, 0xff, 0xea);
	sfr_mask_data(2, 0xff, 0xdb);
	sfr_mask_data(3, 0x3f, 0x3d);
	reg_write_m(RTL837X_PIN_MUX_0);

	reg_read_m(RTL837X_REG_LED_GLB_ACTIVE);
	sfr_mask_data(0, 0x59, 0x59);
	sfr_mask_data(1, 0x15, 0x05);
	sfr_mask_data(2, 0x24, 0x20);
	sfr_mask_data(3, 0x02, 0x02);
	reg_write_m(RTL837X_REG_LED_GLB_ACTIVE);

	reg_read_m(RTL837X_REG_LED_MODE);
	sfr_mask_data(0, 0xf8, 0x28);
	sfr_mask_data(1, 0x1f, 0x04);
	reg_write_m(RTL837X_REG_LED_MODE);
)
