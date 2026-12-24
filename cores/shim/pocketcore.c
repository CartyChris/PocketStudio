/* PocketCore: the smallest possible libretro front end, for WebAssembly without Emscripten.
   It owns the callbacks a core expects and exposes a flat, pointer-based API (pc_*) that a page, a worker or Node can
   drive one frame at a time. There is no clock, no thread and no hidden state here: the same ROM and the same inputs
   always give the same pictures, which is what makes scripted testing, RAM search and side-by-side checks possible.
   MIT licence (this file only; each core keeps its own). */
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "libretro.h"

#define EXPORT(n) __attribute__((export_name(#n), used)) n
#define MAX_W 1024
#define MAX_H 1024
#define MAX_AUDIO 16384           /* stereo frames per pc_run call that are kept */
#define MAX_OPTIONS 256
#define MAX_REGIONS 64

static uint32_t fb[MAX_W * MAX_H];
static int fb_w, fb_h, video_on = 1, audio_on = 1, frames, dirty;
static enum retro_pixel_format format = RETRO_PIXEL_FORMAT_0RGB1555;
static int16_t audio[MAX_AUDIO * 2];
static int audio_len, options_changed, option_count, region_count, log_level = RETRO_LOG_WARN;
static uint16_t pad[4];
static int16_t analog[4][2][2], pointer_x, pointer_y;
static int pointer_down;
static double fps, rate;
static float aspect;
static void *rom;
static char game_name[256], game_ext[16];
static struct retro_game_info_ext game;
static const struct retro_game_info_ext *game_ref;
struct option { char *key, *value; };
static struct option options[MAX_OPTIONS];
struct region { uint32_t start, len, ptr, flags; };
static struct region regions[MAX_REGIONS];

static struct option *find_option(const char *key) {
  for (int i = 0; i < option_count; i++) if (!strcmp(options[i].key, key)) return &options[i];
  return 0;
}
/* Defaults never replace a value the host already chose. */
static void set_option(const char *key, const char *value, size_t n, int force) {
  struct option *o = find_option(key);
  if (o && !force) return;
  if (!o) { if (option_count == MAX_OPTIONS) return; o = &options[option_count++]; o->key = strdup(key); o->value = 0; }
  free(o->value);
  o->value = malloc(n + 1); memcpy(o->value, value, n); o->value[n] = 0;
}
static void log_message(enum retro_log_level level, const char *fmt, ...) {
  if ((int)level < log_level) return;
  va_list a; va_start(a, fmt); vfprintf(stderr, fmt, a); va_end(a);
}
static void take_av(const struct retro_system_av_info *av) {
  fps = av->timing.fps; rate = av->timing.sample_rate; aspect = av->geometry.aspect_ratio;
}

/* A CPU fault or C++ exception inside a core: report it, then trap (JavaScript sees a WebAssembly.RuntimeError). */
_Noreturn void pc_fault(const char *what, int code) { fprintf(stderr, "FAULT: %s (%d)\n", what, code); fflush(stderr); __builtin_trap(); }
__attribute__((weak)) void *__cxa_allocate_exception(size_t n) { return malloc(n); }
__attribute__((weak)) _Noreturn void __cxa_throw(void *e, void *t, void *d) { (void)e; (void)t; (void)d; pc_fault("exception in the emulator core", 0); }

static bool environment(unsigned cmd, void *data) {
  switch (cmd) {
    case RETRO_ENVIRONMENT_GET_CAN_DUPE: *(bool *)data = true; return true;
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT: format = *(const enum retro_pixel_format *)data; return true;
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY: case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY: case RETRO_ENVIRONMENT_GET_CORE_ASSETS_DIRECTORY:
      *(const char **)data = "/system"; return true;
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE: ((struct retro_log_callback *)data)->log = log_message; return true;
    case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION: *(unsigned *)data = 2; return true;
    case RETRO_ENVIRONMENT_SET_VARIABLES:
      for (const struct retro_variable *v = data; v && v->key; v++) {
        const char *s = v->value ? strchr(v->value, ';') : 0;
        if (!s) continue;
        do s++; while (*s == ' ');
        const char *e = strchr(s, '|');
        set_option(v->key, s, e ? (size_t)(e - s) : strlen(s), 0);
      }
      return true;
    case RETRO_ENVIRONMENT_SET_CORE_OPTIONS: case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_INTL: {
      const struct retro_core_option_definition *d = cmd == RETRO_ENVIRONMENT_SET_CORE_OPTIONS ? data : ((const struct retro_core_options_intl *)data)->us;
      for (; d && d->key; d++) { const char *v = d->default_value ? d->default_value : d->values[0].value; if (v) set_option(d->key, v, strlen(v), 0); }
      return true;
    }
    case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_V2: case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_V2_INTL: {
      const struct retro_core_options_v2 *o = cmd == RETRO_ENVIRONMENT_SET_CORE_OPTIONS_V2 ? data : ((const struct retro_core_options_v2_intl *)data)->us;
      for (const struct retro_core_option_v2_definition *d = o ? o->definitions : 0; d && d->key; d++) { const char *v = d->default_value ? d->default_value : d->values[0].value; if (v) set_option(d->key, v, strlen(v), 0); }
      return true;
    }
    case RETRO_ENVIRONMENT_GET_VARIABLE: {
      struct retro_variable *v = data; struct option *o = v->key ? find_option(v->key) : 0;
      v->value = o ? o->value : 0; return o != 0;
    }
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE: *(bool *)data = options_changed; options_changed = 0; return true;
    case RETRO_ENVIRONMENT_SET_MEMORY_MAPS: {
      const struct retro_memory_map *m = data; region_count = 0;
      for (unsigned i = 0; i < m->num_descriptors && region_count < MAX_REGIONS; i++) {
        const struct retro_memory_descriptor *d = &m->descriptors[i];
        if (!d->ptr) continue;
        size_t len = d->len ? d->len : d->select ? (size_t)(~d->select & 0xffffffffu) + 1 : 0;
        regions[region_count++] = (struct region){ (uint32_t)d->start, (uint32_t)len, (uint32_t)(uintptr_t)d->ptr + (uint32_t)d->offset, (uint32_t)d->flags };
      }
      return true;
    }
    /* Hands the game over from memory, for cores that would otherwise open a file. */
    case RETRO_ENVIRONMENT_GET_GAME_INFO_EXT: if (!game.data) return false; game_ref = &game; *(const struct retro_game_info_ext **)data = game_ref; return true;
    case RETRO_ENVIRONMENT_SET_CONTENT_INFO_OVERRIDE: return true;
    case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO: take_av(data); return true;
    case RETRO_ENVIRONMENT_SET_GEOMETRY: aspect = ((const struct retro_game_geometry *)data)->aspect_ratio; return true;
    case RETRO_ENVIRONMENT_GET_AUDIO_VIDEO_ENABLE: if (data) *(int *)data = (video_on ? 1 : 0) | (audio_on ? 2 : 0); return true;
    case RETRO_ENVIRONMENT_GET_INPUT_BITMASKS: return true;
    case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS: case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO: case RETRO_ENVIRONMENT_SET_PERFORMANCE_LEVEL:
    case RETRO_ENVIRONMENT_SET_SUPPORT_ACHIEVEMENTS: case RETRO_ENVIRONMENT_SET_SUBSYSTEM_INFO: case RETRO_ENVIRONMENT_SET_SUPPORT_NO_GAME:
    case RETRO_ENVIRONMENT_SET_SERIALIZATION_QUIRKS: return true;
    default: return false;
  }
}

static void video(const void *data, unsigned w, unsigned h, size_t pitch) {
  /* NULL means "same as before". A picture that arrives while skipping ahead is kept too: a game that draws only every
     second or third frame may have nothing new on the last one. */
  if (!data) return;
  if (w > MAX_W) w = MAX_W;
  if (h > MAX_H) h = MAX_H;
  fb_w = (int)w; fb_h = (int)h; dirty = 1;
  uint32_t *out = fb;
  for (unsigned y = 0; y < h; y++) {
    const uint8_t *row = (const uint8_t *)data + y * pitch;
    if (format == RETRO_PIXEL_FORMAT_XRGB8888) {
      const uint32_t *s = (const uint32_t *)row;
      for (unsigned x = 0; x < w; x++) { uint32_t p = s[x]; *out++ = 0xff000000u | (p & 0xff00u) | ((p >> 16) & 0xffu) | ((p & 0xffu) << 16); }
    } else if (format == RETRO_PIXEL_FORMAT_RGB565) {
      const uint16_t *s = (const uint16_t *)row;
      for (unsigned x = 0; x < w; x++) { uint32_t p = s[x], r = p >> 11, g = (p >> 5) & 63, b = p & 31; *out++ = 0xff000000u | (((b << 3) | (b >> 2)) << 16) | (((g << 2) | (g >> 4)) << 8) | ((r << 3) | (r >> 2)); }
    } else {
      const uint16_t *s = (const uint16_t *)row;
      for (unsigned x = 0; x < w; x++) { uint32_t p = s[x], r = (p >> 10) & 31, g = (p >> 5) & 31, b = p & 31; *out++ = 0xff000000u | (((b << 3) | (b >> 2)) << 16) | (((g << 3) | (g >> 2)) << 8) | ((r << 3) | (r >> 2)); }
    }
  }
}
static size_t audio_batch(const int16_t *data, size_t n) {
  size_t room = MAX_AUDIO - (size_t)audio_len, k = n < room ? n : room;
  memcpy(audio + audio_len * 2, data, k * 4); audio_len += (int)k;
  return n;
}
static void audio_sample(int16_t l, int16_t r) { int16_t s[2] = { l, r }; audio_batch(s, 1); }
static void input_poll(void) {}
static int16_t input_state(unsigned port, unsigned device, unsigned index, unsigned id) {
  if (port > 3) return 0;
  switch (device & RETRO_DEVICE_MASK) {
    case RETRO_DEVICE_JOYPAD: return id == RETRO_DEVICE_ID_JOYPAD_MASK ? (int16_t)pad[port] : id < 16 ? (pad[port] >> id) & 1 : 0;
    case RETRO_DEVICE_ANALOG: return index < 2 && id < 2 ? analog[port][index][id] : 0;
    case RETRO_DEVICE_POINTER: return id == RETRO_DEVICE_ID_POINTER_X ? pointer_x : id == RETRO_DEVICE_ID_POINTER_Y ? pointer_y : id == RETRO_DEVICE_ID_POINTER_PRESSED ? pointer_down : id == RETRO_DEVICE_ID_POINTER_COUNT ? pointer_down : 0;
    default: return 0;
  }
}

void *EXPORT(pc_alloc)(uint32_t n) { return malloc(n); }
void EXPORT(pc_free)(void *p) { free(p); }
void EXPORT(pc_option)(const char *key, const char *value) { set_option(key, value, strlen(value), 1); options_changed = 1; }
void EXPORT(pc_log)(int level) { log_level = level; }
void EXPORT(pc_init)(void) {
  retro_set_environment(environment);
  retro_set_video_refresh(video); retro_set_audio_sample(audio_sample); retro_set_audio_sample_batch(audio_batch);
  retro_set_input_poll(input_poll); retro_set_input_state(input_state);
  retro_init();
}
/* The ROM buffer stays owned by this module for as long as the game runs (cores may keep pointers into it). */
int EXPORT(pc_load)(void *data, uint32_t size, const char *path) {
  struct retro_game_info info = { path, data, size, 0 };
  rom = data;
  const char *slash = strrchr(path, '/'), *base = slash ? slash + 1 : path, *dot = strrchr(base, '.');
  snprintf(game_name, sizeof game_name, "%.*s", dot ? (int)(dot - base) : (int)strlen(base), base);
  snprintf(game_ext, sizeof game_ext, "%s", dot ? dot + 1 : "");
  for (char *c = game_ext; *c; c++) if (*c >= 'A' && *c <= 'Z') *c += 32;
  game = (struct retro_game_info_ext){ .full_path = path, .dir = "/game", .name = game_name, .ext = game_ext, .data = data, .size = size, .persistent_data = true };
  if (!retro_load_game(&info)) return 0;
  struct retro_system_av_info av; memset(&av, 0, sizeof av);
  retro_get_system_av_info(&av); take_av(&av);
  retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
  frames = 0;
  return 1;
}
void EXPORT(pc_device)(int port, int device) { retro_set_controller_port_device((unsigned)port, (unsigned)device); }
/* Runs n frames. Only the last one is drawn when draw is 1, so skipping ahead costs only CPU emulation. */
void EXPORT(pc_run)(int n, int draw, int sound) {
  audio_len = 0; dirty = 0;
  for (int i = 0; i < n; i++) { video_on = draw && i == n - 1; audio_on = sound; retro_run(); frames++; }
  video_on = 1;
}
int EXPORT(pc_dirty)(void) { return dirty; }
int EXPORT(pc_frames)(void) { return frames; }
uint32_t *EXPORT(pc_fb)(void) { return fb; }
int EXPORT(pc_w)(void) { return fb_w; }
int EXPORT(pc_h)(void) { return fb_h; }
double EXPORT(pc_aspect)(void) { return aspect; }
double EXPORT(pc_fps)(void) { return fps; }
double EXPORT(pc_rate)(void) { return rate; }
int16_t *EXPORT(pc_audio)(void) { return audio; }
int EXPORT(pc_audio_len)(void) { return audio_len; }
void EXPORT(pc_pad)(int port, int mask) { if (port >= 0 && port < 4) pad[port] = (uint16_t)mask; }
void EXPORT(pc_analog)(int port, int stick, int x, int y) { if (port >= 0 && port < 4 && stick >= 0 && stick < 2) { analog[port][stick][0] = (int16_t)x; analog[port][stick][1] = (int16_t)y; } }
void EXPORT(pc_pointer)(int x, int y, int down) { pointer_x = (int16_t)x; pointer_y = (int16_t)y; pointer_down = down; }
uint32_t EXPORT(pc_state_size)(void) { return (uint32_t)retro_serialize_size(); }
int EXPORT(pc_state_save)(void *p, uint32_t n) { return retro_serialize(p, n); }
int EXPORT(pc_state_load)(const void *p, uint32_t n) { return retro_unserialize(p, n); }
void *EXPORT(pc_mem)(int id) { return retro_get_memory_data((unsigned)id); }
uint32_t EXPORT(pc_mem_size)(int id) { return (uint32_t)retro_get_memory_size((unsigned)id); }
struct region *EXPORT(pc_regions)(void) { return regions; }
int EXPORT(pc_region_count)(void) { return region_count; }
void EXPORT(pc_reset)(void) { retro_reset(); }
void EXPORT(pc_cheat_clear)(void) { retro_cheat_reset(); }
void EXPORT(pc_cheat)(int index, int on, const char *code) { retro_cheat_set((unsigned)index, on != 0, code); }
