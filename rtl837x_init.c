#include <stdint.h>
#include "rtl837x_common.h"
#include "rtl837x_sfr.h"
#include "rtl837x_regs.h"
#include "rtl837x_port.h"
#include "rtl837x_phy.h"
#include "rtl837x_serdes.h"
#include "phy.h"
#include "machine.h"
#include "boot.h"

extern __xdata uint8_t sfr_data[4];
extern __code const struct machine machine;
extern __xdata struct machine_runtime machine_detected;

#pragma codeseg BANK2
#pragma constseg BANK2

/*
 * Configure the PHY-Side of the SDS-SDS link between SoC and PHY
 */
static void sds_phy_init(void)
{
	phy_read(0, PHY_MMD30, 0xd);
	uint16_t pval = SFR_DATA_U16;
#ifdef BOARD_S25G2106FP_V1_1
	// MAC0 has no PHY on this PCB. An unanswered read is not a trim value.
	if (pval == 0xffff)
		return;
#endif

	// PHY Initialization:
	REG_WRITE(0x2f8, 0, 0, pval >> 8, pval);
	// Delay 20mS
	delay(4);

	pval &= 0xfff0;
	pval |= 0x0a;
	REG_WRITE(0x2f4, 0, 0, pval >> 8, pval);
	// Delay 10mS
	delay(2);

	phy_write_mask(0x1, PHY_MMD30, 0xd, pval);

	phy_read(0, PHY_MMD30, 0xd);
	pval = SFR_DATA_U16;
#ifdef BOARD_S25G2106FP_V1_1
	if (pval == 0xffff)
		return;
#endif

	REG_WRITE(0x2f8, 0, 0, pval >> 8, pval);

	pval &= 0xfff0;
	REG_WRITE(0x2f4, 0, 0, pval >> 8, pval);

	phy_write_mask(0x1, PHY_MMD30, 0xd, pval);
}

static void sds_init(void)
{
	sds_phy_init();

	if (machine_detected.isN) {
		uint16_t pval;

		print_string("  N-settings");
		// Serdes 0 RX PN swap for 64B/66B
		sds_read(1, 6, 2);
		pval = SFR_DATA_U16;
		sds_write_v(1, 6, 2, pval | 0x2000);

		// Serdes 1 RX PN swap for 8B/10B
		sds_read(1, 0, 0);
		pval = SFR_DATA_U16;
		sds_write_v(1, 0, 0, pval | 0x200);

		// Serdes 0 RX PN swap for 64B/66B
		sds_read(0, 6, 2);
		pval = SFR_DATA_U16;
		sds_write_v(0, 6, 2, pval | 0x2000);

		for (uint8_t sds = 0; sds < 2; sds++) {
			enum sds_type usage = machine.sds_settings[sds].usage;
			if (usage == SDS_EPHY) {
				switch (machine.sds_settings[sds].sds_settings_t.ephy.type) {
					case RTL8224:
						// RTL8224: Serdes 0 RX PN swap for 64B/66B
						// We assume that RTL8373N always paired with RTL8224N.
						// This sds register value is 0x0000 at reset.
						// So only write to it.
						RTL8224_SDS_WRITE(0, 6, 2, 0x2000);
						break;
					default:
						break;

				}
			}
		}
	}

	print_string("\nsds_init done\n");
}

#ifdef BOARD_S25G2106FP_V1_1
// Port 5 uses MAC3 for data and MAC8 for MDIO. The OEM V3.0.2
// revision-9 branch at 0xd944d calls 0xd7b1a (issue #32).
static const __code uint16_t rtl8221b_sds_fw[] = {
	0xe005, 0xe007, 0xe01b, 0xe072, 0xe080, 0xc602, 0xbe00, 0x5cfc,
	0xc113, 0x6380, 0x1316, 0xf004, 0x1304, 0xf002, 0xe002, 0xc10b,
	0xc009, 0x9900, 0xc10a, 0x9902, 0xc104, 0xc002, 0xb800, 0x5e6a,
	0xebe6, 0xde20, 0xd455, 0xd433, 0x8020, 0x1704, 0xf003, 0xc04f,
	0xe04c, 0xc0f7, 0xc14d, 0x9900, 0x49d1, 0xf104, 0x49ef, 0xf102,
	0xe00c, 0x49da, 0xf106, 0x49d2, 0xf108, 0x49d3, 0xf106, 0xe009,
	0x1816, 0x4198, 0x1a05, 0xe02e, 0x181f, 0x1a00, 0x4198, 0xe010,
	0x1804, 0x4198, 0x1a04, 0xe001, 0xc034, 0xe815, 0x4813, 0xe81b,
	0xc031, 0xe811, 0x481c, 0x489d, 0x4816, 0xe815, 0xe01b, 0xc029,
	0xe80a, 0x4893, 0xe810, 0xc026, 0xe806, 0x489c, 0x489d, 0x4816,
	0xe80a, 0xe010, 0x9890, 0x1801, 0x988e, 0x708e, 0x4980, 0xf1fe,
	0x7194, 0xff80, 0x9992, 0x1803, 0x988e, 0x708e, 0x4980, 0xf1fe,
	0xff80, 0xc011, 0xc111, 0x9900, 0xc010, 0x7100, 0x4895, 0x4896,
	0x4897, 0x4898, 0x9900, 0xc002, 0xb800, 0x5e24, 0x5d6a, 0x0002,
	0x003f, 0x0040, 0xe86c, 0xa000, 0xb408, 0xc00e, 0x7100, 0x4894,
	0x9900, 0x181f, 0x0801, 0x1000, 0xf1fe, 0x7196, 0x4890, 0x9996,
	0xc002, 0xb800, 0x5d38, 0xd600, 0x9996, 0xc00b, 0x7100, 0x4991,
	0xf005, 0xc0fa, 0x7100, 0x4814, 0x9900, 0xc002, 0xb800, 0x5f9c,
	0xe908,
};

static const __code uint16_t rtl8221b_sds_cfg[] = {
	0x8000, 0x5cca, 0x5e68, 0x5d66, 0x5d32, 0x5f9a
};

static bool sds0_load_fw(void)
{
	phy_read(MAC_SDS1, PHY_MMD_PMAPMD, 2);
	if (SFR_DATA_U16 != 0x001c)
		return false;
	phy_read(MAC_SDS1, PHY_MMD_PMAPMD, 3);
	if (SFR_DATA_U16 != 0xc849)
		return false;

	uint8_t retry;
	for (retry = 0; retry < 100; retry++) {
		phy_read(MAC_SDS1, PHY_MMD31, 0xa420);
		if ((SFR_DATA_U16 & 3) == 3 && SFR_DATA_U16 != 0xffff)
			break;
		delay(1);
	}
	if (retry == 100) {
		print_string("RTL8221B A420 timeout\n");
		return false;
	}
	print_string("RTL8221B c849 SDS FW start\n");
	phy_write(MAC_SDS1, PHY_MMD30, 0x7e24, 0);
	for (uint8_t i = 0; i < sizeof(rtl8221b_sds_fw)/2; i++)
		phy_write(MAC_SDS1, PHY_MMD30, 0x7c00 + i, rtl8221b_sds_fw[i]);
	for (uint8_t i = 0; i < sizeof(rtl8221b_sds_cfg)/2; i++)
		phy_write(MAC_SDS1, PHY_MMD30, 0x7e13 + i, rtl8221b_sds_cfg[i]);
	phy_write(MAC_SDS1, PHY_MMD30, 0x7e24, 0x001f);
	phy_read(MAC_SDS1, PHY_MMD30, 0x7e24);
	uint16_t control = SFR_DATA_U16;
	print_string("SDS FW 7e24=");
	print_byte(control >> 8);
	print_byte(control);
	write_char('\n');
	if (control == 0xffff || (control & 0x1f) != 0x1f)
		return false;

	for (uint8_t i = 0; i < sizeof(rtl8221b_sds_fw)/2; i++) {
		phy_read(MAC_SDS1, PHY_MMD30, 0x7c00 + i);
		if (SFR_DATA_U16 != rtl8221b_sds_fw[i]) {
			print_string("SDS FW readback mismatch at 7c");
			print_byte(i);
			write_char('\n');
			// The data window might be write-only after activation.
			return true;
		}
	}
	print_string("SDS FW 145 words verified\n");
	return true;
}
#endif


void static tm_init(void)
{
	reg_read_m(RTL837X_TM_CTRL2);
	sfr_mask_data(0, TM_CTRL2_EN_LATCH, 0);
	reg_write_m(RTL837X_TM_CTRL2);
}


void rtl837x_init(void) __banked
{
	tm_init();

	print_string("\nrtl837x_init called\n");

	// r65d8:3ffbedff R65d8-3ffbedff

	if (machine.isRTL8373)
		// LED_GLB_ACTIVE
		reg_bit_set(0x65d8, 0x1d);

	sds_init();
	// Disable all SERDES for configuration
	REG_SET(RTL837X_REG_SDS_MODES, 0x000037ff);

	if (machine_detected.isN) {
		print_string("  TX_POLARITY_SWAP\n");
		// FOR N-Version: #TX_POLARITY_SWAP
		reg_read_m(RTL837X_CFG_PHY_TX_POLARITY_SWAP);
			sfr_data[2] = 0x59;
			sfr_data[3] = 0x6a;
		reg_write_m(RTL837X_CFG_PHY_TX_POLARITY_SWAP);
	}

	for (uint8_t sds = 0; sds < 2; sds++) {
		enum sds_type usage = machine.sds_settings[sds].usage;
		switch (usage) {
			case SDS_EPHY:
				uint8_t mac = sds ? MAC_SDS1 : MAC_SDS0;
				uint8_t phy_type = machine.sds_settings[sds].sds_settings_t.ephy.type;
				// uint8_t speed = get_phy_max_speed(phy_type);
				switch (phy_type) {
					case RTL8224:
						phy_config_8224();
						sds_pcs_config(sds, SDS_10G_QXGMII, true);
						rtl8224_phy_enable();
						break;
					case RTL8261BE:
						phy_config_8261(mac);
						sds_pcs_config(sds, SDS_10G_USXGMII, true);
						break;
					case RTL8221B:
#ifdef BOARD_S25G2106FP_V1_1
						if (sds == 0 && !sds0_load_fw()) {
							print_string("SDS0 FW unavailable\n");
							break;
						}
#endif
						phy_config(mac);	// PHY configuration: External 8221B?
						// Allways start with SGMII.
						// Link-change will switch over to SDS_2G5_SGMII when 2.5G-link is needed.
						sds_pcs_config(sds, SDS_SGMII, true);
						break;
					default:
						print_string("\tERROR: Unknown phy_type\n");
				}
				break;
			case SDS_FIXED_LINK:
				enum sds_modes mode = machine.sds_settings[sds].sds_settings_t.fl.mode;
				sds_pcs_config(sds, mode, true);
				break;
			case SDS_SFP:
			default:
				sds_pcs_config(sds, SDS_OFF, false);
				break;
		}
	}

	// Set the internal PHY MDI settings
	reg_read_m(RTL837X_CFG_PHY_MDI_REVERSE);
	sfr_mask_data(0, 0x0f, MDI_CFG_VALUE(machine.mdi_cfg));
	reg_write_m(RTL837X_CFG_PHY_MDI_REVERSE);

	// Disable PHYs for configuration
	phy_write_mask(0xFF, PHY_MMD31, 0xa610, 0x2858);

	// Set bits 0x13 and 0x14 of 0x5fd4
	// r5fd4:0002914a R5fd4-001a914a
	reg_bit_set(0x5fd4, 0x13);
	reg_bit_set(0x5fd4, 0x14);

	// Configure ports MACHINE_MIN_PORT-8:
	//
	// r1538:00000e33 R1538-00000e37 r1538:00000e37 R1538-00000e37 r1538:00000e37 R1538-00000f37
	// [...]
	///
	uint16_t reg = 0x1238; // Port base register for the bits we set
	for (char i = 0; i <= MACHINE_MAX_PORT; i++) {
		if (machine.log_to_phys_port[i] != NOP)
			// Bit 6 (0x40) enables replacement of the RTL-VLAN tag with an 802.1Q VLAN tag
			REG_SET(reg, 0xf77);
		reg += 0x100;
	}
	REG_SET(0x1238 + CPU_LOGICAL_PORT * 0x100, 0xf77);

	// r0b7c:000000d8 R0b7c-000000f8 r6040:00000030 R6040-00000031
	reg_bit_set(0xb7c, 5);

	// R7124-00001050 R7128-00001050 R712c-00001050 R7130-00001050 R7134-00001050 R7138-00001050
	// R713c-00001050 R7140-00001050 R7144-00001050 R7148-00001050

	// FlowControll and Backpressure, for all ports and CPU_PORT
	reg = 0x7124;
	for (char i = 0; i <= CPU_LOGICAL_PORT; i++) {
		if (machine.log_to_phys_port[i] != NOP)
			REG_SET(reg, 0x1050);
		reg += 4;
	}

	reg_bit_set(RTL837X_REG_HW_CONF, 0);


	// enable EEE for all ports at 2.5G and 10G, but don't reset the PHYs
	port_eee_enable_all(EEE_10G | EEE_2G5 | EEE_NORESET);
	
	// TODO: patch the PHYs

	// Re-enable PHY after configuration
	uint16_t phy_mask = 0x00F0;
	if (machine.isRTL8373)
		phy_mask |= 0xFF;
	else if (machine.sds_settings[0].usage == SDS_EPHY)
		phy_mask |= 0x08;
	if (machine.sds_settings[1].usage == SDS_EPHY)
		phy_mask |= 0x100;
	phy_write_mask(phy_mask, PHY_MMD31, 0xa610, 0x2058);

	// Enables MAC access, SMI_GLB_CTRL
	// SMI_POLLING bit 12..21 needed to be set when the MAC is used even without a PHY.
	// Otherwise, SFP-link is not detected/get a link.
	reg_read_m(SMI_GLB_CTRL);
	uint8_t set = 0x00;
		if (machine.isRTL8373)
		set = 0xF0; // mac 0-3
	else if (machine.log_to_phys_port[MAC_SDS0] != NOP)
		set = 0x80; // mac 3
	sfr_mask_data(1, 0xF0, set);
	set = 0x0f; // default mac 4-7
	if (machine.log_to_phys_port[MAC_SDS1] != NOP)
		set |= 0x10; // mac 8
	sfr_mask_data(2, 0x1f, set);
	reg_write_m(SMI_GLB_CTRL);

	print_string("\nrtl837x_init done\n");
}
