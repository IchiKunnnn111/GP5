#ifndef FROST_WALLPAPER_INCLUDE_H
#define FROST_WALLPAPER_INCLUDE_H
/* Custom 160x80 RGB565 wallpaper stored in controller flash at
 * FROST_WALLPAPER_BASE..FROST_WALLPAPER_END (7 sectors, 28 KB, taking only
 * capture slot #55 so captures #1..#54 and all files in run A stay untouched).
 * Header (64 bytes, little-endian):
 *   0..3   magic   "WP56" (0x36355057)
 *   4..7   version 1
 *   8..11  width   160
 *   12..15 height  80
 *   16..19 data CRC32 (25,600 bytes)
 *   24..55 optional ASCII label (NUL-terminated)
 *   60..63 header CRC32 (bytes 0..59)
 * Pixel payload (64..25663): big-endian RGB565 (hi byte first per pixel). */
#include <stdint.h>
#include "flash_files.h"

#define FROST_WALLPAPER_MAGIC   0x36355057u /* "WP56" */
#define FROST_BOOTSCREEN_MAGIC  0x36354F42u /* "BO56" */
#define FROST_WALLPAPER_VERSION 1u
#define FROST_WALLPAPER_W       160u
#define FROST_WALLPAPER_H       80u
#define FROST_WALLPAPER_HEADER  64u
#define FROST_WALLPAPER_PIXELS  (FROST_WALLPAPER_W * FROST_WALLPAPER_H * 2u) /* 25600 */
#define FROST_WALLPAPER_BYTES   (FROST_WALLPAPER_HEADER + FROST_WALLPAPER_PIXELS)

static unsigned wp_cache_epoch = 0xffffffffu, wp_cache_valid;
static unsigned bs_cache_epoch = 0xffffffffu, bs_cache_valid;

static int wp_region_valid(uint32_t a, uint32_t magic, unsigned *cache_epoch, unsigned *cache_valid, unsigned ignore_guard)
{
    if (*cache_epoch == files_epoch) return (int)*cache_valid;
    *cache_epoch = files_epoch;
    *cache_valid = 0;
    if (!ignore_guard && files_host_written && (uint32_t)(gp5_ms() - files_host_write_ms) < 500u) return 0;
    if (files_word(a) != magic) return 0;
    if (files_word(a + 4u) != FROST_WALLPAPER_VERSION) return 0;
    if (files_word(a + 8u) != FROST_WALLPAPER_W || files_word(a + 12u) != FROST_WALLPAPER_H) return 0;
    if (files_crc(a, 60u) != files_word(a + 60u)) return 0;
    if (files_crc(a + FROST_WALLPAPER_HEADER, FROST_WALLPAPER_PIXELS) != files_word(a + 16u)) return 0;
    *cache_valid = 1;
    return 1;
}

static int wallpaper_valid(void) { return wp_region_valid(FROST_WALLPAPER_BASE, FROST_WALLPAPER_MAGIC, &wp_cache_epoch, &wp_cache_valid, 0u); }
static int wallpaper_verify(void) { return wp_region_valid(FROST_WALLPAPER_BASE, FROST_WALLPAPER_MAGIC, &wp_cache_epoch, &wp_cache_valid, 1u); }
static int bootscreen_valid(void) { return wp_region_valid(FROST_BOOTSCREEN_BASE, FROST_BOOTSCREEN_MAGIC, &bs_cache_epoch, &bs_cache_valid, 0u); }
static int bootscreen_verify(void) { return wp_region_valid(FROST_BOOTSCREEN_BASE, FROST_BOOTSCREEN_MAGIC, &bs_cache_epoch, &bs_cache_valid, 1u); }
static void wallpaper_invalidate(void) { wp_cache_epoch = 0xffffffffu; wp_cache_valid = 0; }
static void bootscreen_invalidate(void) { bs_cache_epoch = 0xffffffffu; bs_cache_valid = 0; }

/* Draws a stored 160x80 RGB565 image from base into fb scaled by brightness (0..100%). */
static int wp_region_draw(uint32_t base, uint32_t magic, unsigned *cache_epoch, unsigned *cache_valid, uint16_t *fb, unsigned brightness_pct)
{
    const volatile uint8_t *src;
    unsigned i, scale;
    if (!wp_region_valid(base, magic, cache_epoch, cache_valid, 0u)) return 0;
    if (brightness_pct > 100u) brightness_pct = 100u;
    scale = (brightness_pct * 32u + 50u) / 100u; /* 0..32 fixed-point */
    src = FROST_FILE_AT(base + FROST_WALLPAPER_HEADER);
    for (i = 0; i < FROST_WALLPAPER_W * FROST_WALLPAPER_H; ++i) {
        uint32_t c = ((uint32_t)src[0] << 8) | (uint32_t)src[1];
        src += 2;
        if (scale < 32u) {
            uint32_t r = ((c >> 11) * scale) >> 5;
            uint32_t g = (((c >> 5) & 63u) * scale) >> 5;
            uint32_t b = ((c & 31u) * scale) >> 5;
            c = (r << 11) | (g << 5) | b;
        }
#ifdef UI_PANEL
        fb[i] = (uint16_t)((c >> 8) | (c << 8));
#else
        fb[i] = (uint16_t)c;
#endif
    }
    return 1;
}

static int wallpaper_draw_bg(uint16_t *fb, unsigned brightness_pct)
{ return wp_region_draw(FROST_WALLPAPER_BASE, FROST_WALLPAPER_MAGIC, &wp_cache_epoch, &wp_cache_valid, fb, brightness_pct); }

static int bootscreen_draw(uint16_t *fb)
{ return wp_region_draw(FROST_BOOTSCREEN_BASE, FROST_BOOTSCREEN_MAGIC, &bs_cache_epoch, &bs_cache_valid, fb, 100u); }

#endif
