#ifndef FROST_CONTROLLER_EXTRAS_H
#define FROST_CONTROLLER_EXTRAS_H
/* Optional controller-only utilities, dynamic LED effects, wallpaper tint,
 * auto-dim/screensaver, stealth stage mode, stage lock, custom boot message,
 * practice timer, daily mood quote, easter egg, and two 160x80 mini-games.
 * Zero DSP changes, zero audio-callback work. Stored in run A file "ext-0"
 * (firmware ID "FEXT" = 0x54584546, 64 bytes) using atomic copy-on-write. */
#include <stdint.h>
#include "preset_store.h"

#define FROST_EXT_FIRM  0x54584546u /* "FEXT" */
#define FROST_EXT_BYTES 64u
#define FROST_EXT_MSG   24u

enum { LED_FX_STATIC, LED_FX_BREATHE, LED_FX_RAINBOW, LED_FX_STROBE, LED_FX_PARTY, LED_FX_COUNT };
enum { TUNER_LED_OFF, TUNER_LED_TUNING, TUNER_LED_SYNTH, TUNER_LED_COUNT };
enum { SAVER_DIM, SAVER_WALLPAPER, SAVER_CLOCK, SAVER_COUNT };
enum { GAME_NONE, GAME_FLAPPY, GAME_PITCH };

typedef struct {
    uint8_t led_fx;         /* LED_FX_* */
    uint8_t led_fx_speed;   /* 1..10 */
    uint8_t tuner_led_mode; /* TUNER_LED_* */
    uint8_t wp_tint;        /* 0/1: tint wallpaper toward active LED color */
    uint8_t auto_dim_idx;   /* 0=off, 1=30s, 2=60s, 3=120s, 4=300s */
    uint8_t screensaver;    /* SAVER_* */
    uint8_t stealth;        /* 0/1: dark screen & dark LED */
    uint8_t daily_mood;     /* 0/1: show random quote at boot */
    uint8_t stage_lock;     /* 0/1: lock PARA edits/turns on home screen */
    uint8_t secret;         /* 0/1: easter egg unlocked */
    char boot_msg[FROST_EXT_MSG + 1u];
} FrostExtras;

static FrostExtras extras;
static unsigned extras_due;
static uint32_t extras_next;
static uint32_t extras_boot_ms;
static uint32_t extras_timer_start_ms;
static uint32_t extras_stealth_pulse_ms;
static unsigned extras_dimmed;
static unsigned extras_boot_shown;
static unsigned extras_mood_idx;
static unsigned extras_secret_taps;
static uint32_t extras_secret_ms;

/* Mini-game state (RAM only) */
static unsigned game_mode;
static unsigned game_over;
static unsigned game_score;
static unsigned game_best_flappy;
static unsigned game_best_pitch;
static int game_bird_y;     /* fixed point * 16 */
static int game_bird_vy;    /* fixed point * 16 */
static int game_pipe_x;
static int game_pipe_gap_y;
static uint32_t game_tick_ms;
static unsigned game_target_note; /* 0..11 chromatic */
static uint32_t game_hit_ms;

static const uint16_t extras_dim_secs[5] = {0u, 30u, 60u, 120u, 300u};
static const char *const extras_moods[10] = {
    "CHOI HET MINH HOM NAY!",
    "TAP CHAM MA CHAC NHE!",
    "AM THANH TU TAY MINH!",
    "NGAY MOI NHIEU CAM HUNG!",
    "CHINH NHIP ROI TANG TOC!",
    "DUNG QUEN LEN DAY DAN!",
    "MOI NOTE DEU CO CAM XUC!",
    "ROCK ON WITH GP-5!",
    "LUYEN 15 PHUT MOI NGAY!",
    "BAN CHOI RAT HAY DAY!"
};
static const char *const extras_fx_names[LED_FX_COUNT] = {"TINH", "THO", "CAU VONG", "NHAY", "PARTY"};
static const char *const extras_tuner_led_names[TUNER_LED_COUNT] = {"OFF", "CHUAN", "NOT NHAC"};
static const char *const extras_dim_names[5] = {"OFF", "30S", "1M", "2M", "5M"};
static const char *const extras_saver_names[SAVER_COUNT] = {"TOI", "HINH NEN", "DONG HO"};

/* 12 vivid chromatic RGB triples (0..32) for Synth-Aura & Rainbow */
static const uint8_t extras_chroma_rgb[12][3] = {
    {32, 0, 0},   /* C  red */
    {32, 8, 0},   /* C# coral */
    {32, 16, 0},  /* D  orange */
    {32, 26, 0},  /* D# gold */
    {26, 32, 0},  /* E  yellow-lime */
    {0, 32, 0},   /* F  green */
    {0, 32, 16},  /* F# mint */
    {0, 26, 32},  /* G  cyan */
    {0, 12, 32},  /* G# sky */
    {10, 0, 32},  /* A  indigo */
    {24, 0, 32},  /* A# violet */
    {32, 0, 18},  /* B  pink */
};

static void extras_defaults(FrostExtras *e)
{
    unsigned i;
    e->led_fx = LED_FX_STATIC;
    e->led_fx_speed = 5u;
    e->tuner_led_mode = TUNER_LED_TUNING;
    e->wp_tint = 0u;
    e->auto_dim_idx = 0u;
    e->screensaver = SAVER_WALLPAPER;
    e->stealth = 0u;
    e->daily_mood = 1u;
    e->stage_lock = 0u;
    e->secret = 0u;
    for (i = 0; i <= FROST_EXT_MSG; ++i) e->boot_msg[i] = 0;
    {
        static const char def_msg[] = "XIN CHAO ICHI";
        for (i = 0; def_msg[i] && i < FROST_EXT_MSG; ++i) e->boot_msg[i] = def_msg[i];
    }
}

static void extras_clean_msg(char *dst, const char *src, unsigned max_len)
{
    unsigned i = 0;
    while (i < max_len && src[i]) {
        unsigned c = (unsigned char)src[i];
        if (c >= 'a' && c <= 'z') c -= 32u;
        dst[i] = (char)(c >= 32u && c <= 90u ? c : ' ');
        ++i;
    }
    dst[i] = 0;
}

static void extras_clear_all(void)
{
    extras_defaults(&extras);
    extras_due = 0;
}

static void extras_load(void)
{
    uint32_t d, now = gp5_ms();
    unsigned i;
    extras_defaults(&extras);
    extras_due = 0;
    extras_boot_ms = extras_timer_start_ms = now;
    extras_dimmed = 0;
#ifdef FROST_BOOT_SPLASH
    extras_boot_shown = 0;
#else
    extras_boot_shown = 1;
#endif
    extras_stealth_pulse_ms = 0;
    extras_secret_taps = 0;
    game_mode = GAME_NONE;
    game_over = 0;
    extras_mood_idx = (now / 7u + 3u) % 10u;
    d = store_group(FROST_EXT_FIRM, "ext-0", FROST_EXT_BYTES);
    if (!d) return;
    if (FROST_FILE_AT(d)[0] != 0x46 || FROST_FILE_AT(d)[1] != 0x45 || FROST_FILE_AT(d)[2] != 1u) return;
    if (files_crc(d, 60u) != files_word(d + 60u)) return;
    if (FROST_FILE_AT(d)[4] < LED_FX_COUNT) extras.led_fx = FROST_FILE_AT(d)[4];
    if (FROST_FILE_AT(d)[5] >= 1u && FROST_FILE_AT(d)[5] <= 10u) extras.led_fx_speed = FROST_FILE_AT(d)[5];
    if (FROST_FILE_AT(d)[6] < TUNER_LED_COUNT) extras.tuner_led_mode = FROST_FILE_AT(d)[6];
    extras.wp_tint = FROST_FILE_AT(d)[7] ? 1u : 0u;
    if (FROST_FILE_AT(d)[8] < 5u) extras.auto_dim_idx = FROST_FILE_AT(d)[8];
    if (FROST_FILE_AT(d)[9] < SAVER_COUNT) extras.screensaver = FROST_FILE_AT(d)[9];
    extras.stealth = FROST_FILE_AT(d)[10] ? 1u : 0u;
    extras.daily_mood = FROST_FILE_AT(d)[11] ? 1u : 0u;
    extras.stage_lock = FROST_FILE_AT(d)[12] ? 1u : 0u;
    extras.secret = FROST_FILE_AT(d)[13] ? 1u : 0u;
    for (i = 0; i < FROST_EXT_MSG; ++i) extras.boot_msg[i] = (char)FROST_FILE_AT(d)[16u + i];
    extras.boot_msg[FROST_EXT_MSG] = 0;
    extras_clean_msg(extras.boot_msg, extras.boot_msg, FROST_EXT_MSG);
}

static void extras_mark_dirty(uint32_t now)
{
    extras_due = 1;
    extras_next = now + 1500u;
}

static int extras_write(uint32_t now)
{
    unsigned i;
    uint32_t d;
    if (store_job.step) return 0;
    if (files_host_written && (uint32_t)(now - files_host_write_ms) < FROST_STORE_GUARD_MS) return 0;
    for (i = 0; i < FROST_EXT_BYTES; ++i) store_buf[i] = 0;
    store_buf[0] = 0x46; store_buf[1] = 0x45; store_buf[2] = 1u; store_buf[3] = 0u;
    store_buf[4] = extras.led_fx;
    store_buf[5] = extras.led_fx_speed;
    store_buf[6] = extras.tuner_led_mode;
    store_buf[7] = extras.wp_tint;
    store_buf[8] = extras.auto_dim_idx;
    store_buf[9] = extras.screensaver;
    store_buf[10] = extras.stealth;
    store_buf[11] = extras.daily_mood;
    store_buf[12] = extras.stage_lock;
    store_buf[13] = extras.secret;
    for (i = 0; i < FROST_EXT_MSG && extras.boot_msg[i]; ++i) store_buf[16u + i] = (uint8_t)extras.boot_msg[i];
    frost_wire_put32(store_buf + 60u, store_crc_ram(store_buf, 60u));
    d = store_group(FROST_EXT_FIRM, "ext-0", FROST_EXT_BYTES);
    for (i = 0; d && i < FROST_EXT_BYTES && FROST_FILE_AT(d)[i] == store_buf[i]; ++i) {}
    if (d && i == FROST_EXT_BYTES) return 1;
    return store_write_group(FROST_EXT_FIRM, "ext-0", FROST_EXT_BYTES);
}

static void extras_service(uint32_t now)
{
    if (store_job_failed == FROST_EXT_FIRM) {
        store_job_failed = 0;
        extras_due = 1;
        extras_next = now + 5000u;
    }
    if (!extras_due || store_job.step || (int32_t)(now - extras_next) < 0) return;
    extras_due = 0;
    if (!extras_write(now)) {
        extras_due = 1;
        extras_next = now + 5000u;
    }
}

/* Smooth rainbow RGB (0..32) from phase 0..383 */
static unsigned extras_rainbow_led(unsigned phase)
{
    unsigned p = phase % 384u;
    unsigned seg = p >> 5; /* 0..11 */
    unsigned nxt = (seg + 1u) % 12u;
    unsigned t = p & 31u;
    unsigned r = (extras_chroma_rgb[seg][0] * (32u - t) + extras_chroma_rgb[nxt][0] * t) >> 5;
    unsigned g = (extras_chroma_rgb[seg][1] * (32u - t) + extras_chroma_rgb[nxt][1] * t) >> 5;
    unsigned b = (extras_chroma_rgb[seg][2] * (32u - t) + extras_chroma_rgb[nxt][2] * t) >> 5;
    return (unsigned)GP5_LED(r, g, b);
}

static uint16_t extras_rainbow_565(unsigned phase)
{
    unsigned p = phase % 384u;
    unsigned seg = p >> 5;
    unsigned nxt = (seg + 1u) % 12u;
    unsigned t = p & 31u;
    unsigned r = (extras_chroma_rgb[seg][0] * (32u - t) + extras_chroma_rgb[nxt][0] * t) >> 5;
    unsigned g = (extras_chroma_rgb[seg][1] * (32u - t) + extras_chroma_rgb[nxt][1] * t) >> 5;
    unsigned b = (extras_chroma_rgb[seg][2] * (32u - t) + extras_chroma_rgb[nxt][2] * t) >> 5;
    return COLOR(r * 255u / 32u, g * 255u / 32u, b * 255u / 32u);
}

static unsigned extras_scale_led(unsigned led, unsigned scale /* 0..32 */)
{
    unsigned r, g, b;
    if (led <= 1u) return led ? (unsigned)GP5_LED(3u * scale / 32u, 32u * scale / 32u, 18u * scale / 32u) : (unsigned)GP5_LED(8u * scale / 32u, 0u, 0u);
    r = led & 0xffu;
    g = (led >> 8) & 0xffu;
    b = (led >> 16) & 0xffu;
    return (unsigned)GP5_LED((r * scale) >> 5, (g * scale) >> 5, (b * scale) >> 5);
}

static unsigned extras_tuner_led(unsigned have, int note, float cents, unsigned fallback)
{
    if (!have) return fallback;
    if (extras.tuner_led_mode == TUNER_LED_SYNTH) {
        int idx = ((note % 12) + 12) % 12;
        return (unsigned)GP5_LED(extras_chroma_rgb[idx][0], extras_chroma_rgb[idx][1], extras_chroma_rgb[idx][2]);
    }
    if (extras.tuner_led_mode == TUNER_LED_TUNING) {
        int c = (int)(cents + (cents >= 0.0f ? 0.5f : -0.5f));
        if (c >= -3 && c <= 3) return (unsigned)GP5_LED(0, 32, 0);
        if (c < -3) return (unsigned)GP5_LED(32, 0, 0);
        return (unsigned)GP5_LED(32, 20, 0);
    }
    return fallback;
}

static unsigned extras_led_apply(unsigned base_led, uint32_t now, unsigned beat_ms)
{
    unsigned spd = extras.led_fx_speed ? extras.led_fx_speed : 5u;
    if (extras.stealth) {
        if (extras_stealth_pulse_ms && (uint32_t)(now - extras_stealth_pulse_ms) < 250u)
            return (unsigned)GP5_LED(0, 2, 4);
        return (unsigned)GP5_LED(0, 0, 0);
    }
    if (game_mode == GAME_PITCH && game_hit_ms && (uint32_t)(now - game_hit_ms) < 500u)
        return (unsigned)GP5_LED(0, 32, 0);
    if (extras.led_fx == LED_FX_STATIC) return base_led;
    if (extras.led_fx == LED_FX_BREATHE) {
        unsigned phase = ((now * spd) >> 5) & 63u;
        unsigned tri = phase < 32u ? phase : (63u - phase);
        return extras_scale_led(base_led, 6u + (tri * 26u) / 31u);
    }
    if (extras.led_fx == LED_FX_RAINBOW) return extras_rainbow_led((now * spd) >> 5);
    if (extras.led_fx == LED_FX_STROBE) {
        unsigned period = 240u - spd * 18u;
        if (period < 50u) period = 50u;
        return ((now / period) & 1u) ? base_led : (unsigned)GP5_LED(0, 0, 0);
    }
    if (extras.led_fx == LED_FX_PARTY) {
        unsigned b = beat_ms ? beat_ms : 500u;
        unsigned idx = (now / b) % 12u;
        unsigned sub = (now % b) * 32u / b;
        unsigned scale = sub < 20u ? 32u - sub : 12u;
        return (unsigned)GP5_LED((extras_chroma_rgb[idx][0] * scale) >> 5,
                                 (extras_chroma_rgb[idx][1] * scale) >> 5,
                                 (extras_chroma_rgb[idx][2] * scale) >> 5);
    }
    return base_led;
}

static void extras_tint_fb(uint16_t *fb, unsigned led_rgb)
{
    unsigned i, tr, tg, tb;
    if (!extras.wp_tint || led_rgb <= 1u) return;
    tr = (led_rgb & 0xffu) >> 0;     /* 0..32 */
    tg = (led_rgb >> 8) & 0xffu;     /* 0..32 */
    tb = (led_rgb >> 16) & 0xffu;    /* 0..32 */
    if (!tr && !tg && !tb) return;
    for (i = 0; i < 160u * 80u; ++i) {
        uint32_t c = fb[i];
#ifdef UI_PANEL
        c = ((c >> 8) | (c << 8)) & 0xffffu;
#endif
        unsigned r = (c >> 11) & 31u;
        unsigned g = (c >> 5) & 63u;
        unsigned b = c & 31u;
        r = (r * 3u + tr) >> 2;
        g = (g * 3u + (tg << 1)) >> 2;
        b = (b * 3u + tb) >> 2;
        if (r > 31u) r = 31u;
        if (g > 63u) g = 63u;
        if (b > 31u) b = 31u;
        c = (r << 11) | (g << 5) | b;
#ifdef UI_PANEL
        fb[i] = (uint16_t)((c >> 8) | (c << 8));
#else
        fb[i] = (uint16_t)c;
#endif
    }
}

static void extras_format_timer(uint32_t now, char out[16])
{
    uint32_t sec = (uint32_t)(now - extras_timer_start_ms) / 1000u;
    unsigned m = (unsigned)((sec / 60u) % 600u);
    unsigned s = (unsigned)(sec % 60u);
    char *p = out;
    if (m >= 100u) *p++ = (char)('0' + (m / 100u) % 10u);
    *p++ = (char)('0' + (m / 10u) % 10u);
    *p++ = (char)('0' + m % 10u);
    *p++ = ':';
    *p++ = (char)('0' + s / 10u);
    *p++ = (char)('0' + s % 10u);
    *p = 0;
}

static void extras_preset_pulse(uint32_t now) { extras_stealth_pulse_ms = now | 1u; }

/* Mini-game logic */
static void extras_game_start(unsigned mode, uint32_t now)
{
    game_mode = mode;
    game_over = 0;
    game_score = 0;
    game_tick_ms = now;
    game_hit_ms = 0;
    if (mode == GAME_FLAPPY) {
        game_bird_y = 40 * 16;
        game_bird_vy = 0;
        game_pipe_x = 155;
        game_pipe_gap_y = 24 + (int)(now % 30u);
    } else if (mode == GAME_PITCH) {
        static const unsigned majors[7] = {0, 2, 4, 5, 7, 9, 11};
        game_target_note = majors[(now / 13u) % 7u];
    }
}

static void extras_game_flap(uint32_t now)
{
    if (game_mode != GAME_FLAPPY) return;
    if (game_over) { extras_game_start(GAME_FLAPPY, now); return; }
    game_bird_vy = -52;
}

static unsigned extras_game_tick(uint32_t now, unsigned have_pitch, int note, float cents)
{
    if (!game_mode) return 0;
    if (game_mode == GAME_FLAPPY) {
        if (game_over || (uint32_t)(now - game_tick_ms) < 40u) return 0;
        game_tick_ms = now;
        game_bird_vy += 6;
        game_bird_y += game_bird_vy;
        game_pipe_x -= 3;
        if (game_pipe_x < -14) {
            game_pipe_x = 160;
            game_pipe_gap_y = 18 + (int)((now * 7u + game_score * 17u) % 36u);
            ++game_score;
            if (game_score > game_best_flappy) game_best_flappy = game_score;
        }
        {
            int by = game_bird_y / 16;
            if (by < 2 || by > 76) game_over = 1;
            if (game_pipe_x < 34 && game_pipe_x + 14 > 24) {
                if (by - 3 < game_pipe_gap_y || by + 3 > game_pipe_gap_y + 26) game_over = 1;
            }
        }
        return 1;
    }
    if (game_mode == GAME_PITCH) {
        if (have_pitch) {
            int cls = ((note % 12) + 12) % 12;
            int c = (int)(cents + (cents >= 0.0f ? 0.5f : -0.5f));
            if (cls == (int)game_target_note && c >= -12 && c <= 12 &&
                (!game_hit_ms || (uint32_t)(now - game_hit_ms) > 800u)) {
                static const unsigned majors[7] = {0, 2, 4, 5, 7, 9, 11};
                game_hit_ms = now | 1u;
                ++game_score;
                if (game_score > game_best_pitch) game_best_pitch = game_score;
                game_target_note = majors[(game_target_note + game_score + 1u + (now % 3u)) % 7u];
                return 1;
            }
        }
    }
    return 0;
}

#endif
