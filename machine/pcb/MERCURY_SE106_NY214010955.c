#define MACHINE_CHIPSET RTL8372
#include "machine_defs.h"

__code const struct machine machine = {
	MACHINE_COMMON_SETTING,
	.mac_flash_offset = 0x1ff000,
	// NY214010955 factory port table (flash offsets 0x4178 and 0x1f99f).
	.log_to_phys_port = {NOP, NOP, NOP, 5, 1, 2, 3, 4, 6},
	.mdi_cfg = MDI_CFG(MDI_SWAPPED, MDI_SWAPPED, MDI_STRAIGHT, MDI_STRAIGHT),
	.sds_settings[0] = EPHY_RTL8221B(1, GPIO_NA),
	.sds_settings[1].usage = SDS_SFP,
	// The stock driver reads module presence on P0.2, and has P0.0 as the other input.
	// P0.1 is TX_DISABLE. Leave all other expander pins as inputs.
	// setup_sfp_gpio() subsequently drives TX_DISABLE low.
	.gpio_exp = {
		.addr = 0x21,
		.i2c = I2CBUS(GPIO41_I2C_SDA3_MDIO1, GPIO40_I2C_SCL3_MDC1),
		.out = { 0xff, 0xff },
		.dir = { 0xfd, 0xff },
	},
	.sds_settings[1].sds_settings_t.sfp.pin_detect = GPIO_EXP(2),
	.sds_settings[1].sds_settings_t.sfp.pin_los = GPIO_EXP(0),
	.sds_settings[1].sds_settings_t.sfp.pin_tx_disable = GPIO_EXP(1),
	.sds_settings[1].sds_settings_t.sfp.i2c = I2CBUS(GPIO47_I2C_SDA0, GPIO46_I2C_SCL0),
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

MACHINE_CUSTOM_INIT(
	// Factory LED routing drives pads 0-19 active-low. Set polarity before
	// opening the outputs and before leds_control_init() saves the enable mask.
	reg_read_m(RTL837X_REG_LED_GLB_ACTIVE);
	sfr_mask_data(0, 0xff, 0);
	sfr_mask_data(1, 0xff, 0);
	sfr_mask_data(2, 0x0f, 0);
	reg_write_m(RTL837X_REG_LED_GLB_ACTIVE);

	reg_read_m(RTL837X_REG_LED_GLB_IO_EN);
	sfr_mask_data(0, 0xff, 0xff);
	sfr_mask_data(1, 0xff, 0xff);
	sfr_mask_data(2, 0x0f, 0x0f);
	reg_write_m(RTL837X_REG_LED_GLB_IO_EN);

	// SDS0 is connected to the external RTL8221B. Its 8b/10b receive
	// pair is reversed. Do not change TX polarity or the SFP lane.
	sds_modify(0, 0, 0, 0x0200, 0x0200);
)
