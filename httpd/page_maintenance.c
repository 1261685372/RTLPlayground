#include "rtl837x_common.h"
#include "rtl837x_flash.h"
#include "rtl837x_cabletest.h"
#include "cmd_parser.h"
#include "machine.h"
#include "page_impl.h"
#include "debug.h"

#pragma codeseg BANK5
#pragma constseg BANK5

extern __code const struct machine machine;
extern __xdata uint8_t outbuf[TCP_OUTBUF_SIZE];
extern __xdata uint16_t slen;
extern __xdata uint16_t cont_len;
extern __xdata uint32_t cont_addr;
extern __xdata uint8_t cmd_history[CMD_HISTORY_SIZE];
extern __xdata uint16_t cmd_history_ptr;
extern __xdata struct flash_region_t flash_region;

void send_config(void) __banked
{
	dbg_string("send_config called\n");
	__xdata uint32_t pos = CONFIG_START;
	__xdata uint16_t valid_len = 0;
	__xdata uint16_t len_left = CONFIG_LEN;
	__xdata uint16_t chunk;
	__xdata uint8_t flash_buf[256];

	slen = strtox(outbuf, HTTP_RESPONSE_TXT);

	// Scan through config to find the end of valid data (null terminator)
	do {
		chunk = (len_left > 256) ? 256 : len_left;
		flash_region.addr = pos;
		flash_region.len = chunk;
		flash_read_bulk(flash_buf);

		// Look for null terminator in this chunk
		for (uint16_t i = 0; i < chunk; i++) {
			if (flash_buf[i] == 0) {
				// Found end of valid data
				valid_len += i;
				goto found_end;
			}
		}

		valid_len += chunk;
		len_left -= chunk;
		pos += chunk;
	} while (len_left > 0);

found_end:
	// Now send the valid data
	if (valid_len > (TCP_OUTBUF_SIZE - slen)) {
		cont_len = valid_len - (TCP_OUTBUF_SIZE - slen);
		valid_len = TCP_OUTBUF_SIZE - slen;
		cont_addr = CONFIG_START + valid_len;
	}

	flash_region.addr = CONFIG_START;
	flash_region.len = valid_len;
	flash_read_bulk(outbuf + slen);
	slen += valid_len;
}

void send_cmd_log(void) __banked
{
	dbg_string("send_cmd_log called\n");
	slen = strtox(outbuf, HTTP_RESPONSE_TXT);
	__xdata uint16_t p = (cmd_history_ptr + 1) & CMD_HISTORY_MASK;
	__xdata uint8_t found_begin = 0;
	dbg_string("History ptr: ");
	dbg_short(cmd_history_ptr); dbg_char('\n');
	while (p != cmd_history_ptr && slen < TCP_OUTBUF_SIZE) {
		if (!cmd_history[p] || cmd_history[p] == '\n')
			found_begin = 1;
		if (found_begin && cmd_history[p])
			outbuf[slen++] = cmd_history[p];
		p = (p + 1) & CMD_HISTORY_MASK;
	}
}

void send_cabletest(void) __banked
{
	slen = strtox(outbuf, HTTP_RESPONSE_JSON);
	str_code_to_html("{\"state\":\"");
	if (ct_state)
		str_code_to_html("running");
	else if (!ct_have)
		str_code_to_html("idle");
	else if (ct_valid)
		str_code_to_html("done");
	else
		str_code_to_html("timeout");
	str_code_to_html("\",\"port\":");
	itoa_html(ct_state || ct_have ? machine.log_to_phys_port[ct_port] : 0);
	str_code_to_html(",\"supported\":[");
	__bit first = true;
	for (uint8_t port = MACHINE_MIN_PORT; port <= MACHINE_MAX_PORT; port++) {
		if (!cabletest_supported(port))
			continue;
		if (!first)
			char_to_html(',');
		first = false;
		itoa_html(machine.log_to_phys_port[port]);
	}
	str_code_to_html("],\"pairs\":[");
	if (!ct_state && ct_have && ct_valid) {
		for (uint8_t pair = 0; pair < 4; pair++) {
			if (pair)
				char_to_html(',');
			str_code_to_html("{\"status\":");
			itoa_html(ct_result[pair]);
			str_code_to_html(",\"distance_dm\":");
			if (ct_result[pair] >= CABLE_RESULT_OPEN && ct_result[pair] <= CABLE_RESULT_MISMATCH)
				itoa16_html_banked(ct_len[pair]);
			else
				str_code_to_html("null");
			char_to_html('}');
		}
	}
	str_code_to_html("]}");
}
