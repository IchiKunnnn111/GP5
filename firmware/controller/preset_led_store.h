#ifndef FROST_PRESET_LED_STORE_H
#define FROST_PRESET_LED_STORE_H
/* Optional per-preset RGB footswitch ON colors stored in a single GP5F sector
 * "led-0" (firmware ID "FLED" = 0x44454C46) on controller flash area A using
 * the existing atomic copy-on-write store_group / store_write_group mechanism.
 * Record layout (240 bytes): 60 presets x 4 bytes { enabled (0/1), r, g, b }
 * with r, g, b in 0..32 (GP-5 hardware PWM channel range). */
#include <stdint.h>
#include "preset_store.h"

#define FROST_LED_FIRM  0x44454C46u /* "FLED" */
#define FROST_LED_BYTES (FROST_PRESETS * 4u)

static uint8_t preset_led_data[FROST_LED_BYTES];
static unsigned preset_led_due;
static uint32_t preset_led_next;

static void preset_led_clear_all(void)
{
    unsigned i;
    for (i = 0; i < FROST_LED_BYTES; ++i) preset_led_data[i] = 0;
    preset_led_due = 0;
}

static void preset_led_load(void)
{
    uint32_t d;
    unsigned i;
    preset_led_clear_all();
    d = store_group(FROST_LED_FIRM, "led-0", FROST_LED_BYTES);
    if (!d) return;
    for (i = 0; i < FROST_PRESETS; ++i) {
        const volatile uint8_t *p = FROST_FILE_AT(d + i * 4u);
        if (p[0] <= 1u && p[1] <= 32u && p[2] <= 32u && p[3] <= 32u) {
            preset_led_data[i * 4u + 0u] = p[0];
            preset_led_data[i * 4u + 1u] = p[1];
            preset_led_data[i * 4u + 2u] = p[2];
            preset_led_data[i * 4u + 3u] = p[3];
        }
    }
}

static int preset_led_get(unsigned preset, unsigned *en, unsigned *r, unsigned *g, unsigned *b)
{
    if (preset >= FROST_PRESETS) {
        if (en) *en = 0;
        if (r) *r = 0;
        if (g) *g = 0;
        if (b) *b = 0;
        return 0;
    }
    if (en) *en = preset_led_data[preset * 4u + 0u];
    if (r) *r = preset_led_data[preset * 4u + 1u];
    if (g) *g = preset_led_data[preset * 4u + 2u];
    if (b) *b = preset_led_data[preset * 4u + 3u];
    return preset_led_data[preset * 4u + 0u] != 0u;
}

static void preset_led_set(unsigned preset, unsigned en, unsigned r, unsigned g, unsigned b, uint32_t now)
{
    if (preset >= FROST_PRESETS) return;
    if (r > 32u) r = 32u;
    if (g > 32u) g = 32u;
    if (b > 32u) b = 32u;
    en = en ? 1u : 0u;
    preset_led_data[preset * 4u + 0u] = (uint8_t)en;
    preset_led_data[preset * 4u + 1u] = (uint8_t)r;
    preset_led_data[preset * 4u + 2u] = (uint8_t)g;
    preset_led_data[preset * 4u + 3u] = (uint8_t)b;
    preset_led_due = 1;
    preset_led_next = now + 1500u;
}

static int preset_led_write(uint32_t now)
{
    unsigned i;
    uint32_t d;
    if (store_job.step) return 0;
    if (files_host_written && (uint32_t)(now - files_host_write_ms) < FROST_STORE_GUARD_MS) return 0;
    d = store_group(FROST_LED_FIRM, "led-0", FROST_LED_BYTES);
    for (i = 0; d && i < FROST_LED_BYTES && FROST_FILE_AT(d)[i] == preset_led_data[i]; ++i) {}
    if (d && i == FROST_LED_BYTES) return 1;
    for (i = 0; i < FROST_LED_BYTES; ++i) store_buf[i] = preset_led_data[i];
    return store_write_group(FROST_LED_FIRM, "led-0", FROST_LED_BYTES);
}

static void preset_led_service(uint32_t now)
{
    if (store_job_failed == FROST_LED_FIRM) {
        store_job_failed = 0;
        preset_led_due = 1;
        preset_led_next = now + 5000u;
    }
    if (!preset_led_due || store_job.step || (int32_t)(now - preset_led_next) < 0) return;
    preset_led_due = 0;
    if (!preset_led_write(now)) {
        preset_led_due = 1;
        preset_led_next = now + 5000u;
    }
}

#endif
