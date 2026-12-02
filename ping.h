#ifndef _PING_H_
#define _PING_H_

#include <stdint.h>

#define PING_IDLE         0
#define PING_RESOLVING    1
#define PING_RUNNING      2
#define PING_DONE         3
#define PING_STOPPED      4
#define PING_DNS_FAILED   5
#define PING_UNREACHABLE  6

struct ping_result {
	uint8_t status;
	uint16_t sent;
	uint16_t received;
	uint16_t lost;
	uint16_t min_ms;
	uint16_t max_ms;
	uint32_t total_ms;
};

extern __xdata struct ping_result ping_result;

uint8_t ping_start(const __xdata uint8_t *target, uint16_t count, uint8_t hostname) __banked __reentrant;
void ping_stop(void) __banked;
void ping_poll(void) __banked;
void ping_reply(void) __banked;

#endif
