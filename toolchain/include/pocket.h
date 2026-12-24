/* pocket.h - the PocketStudio game library for Game Boy Advance and Nintendo DS homebrew.
   The same source builds for both. Graphics are a double-buffered bitmap with a 256-colour palette:
   draw the whole frame, then call pk_flip(). No floating point (neither console has an FPU). */
#ifndef POCKET_H
#define POCKET_H
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>
#include <string.h>

typedef uint8_t u8;  typedef uint16_t u16; typedef uint32_t u32;
typedef int8_t s8;   typedef int16_t s16;  typedef int32_t s32;

#ifdef POCKET_NDS
#define SCREEN_W 256
#define SCREEN_H 192
#else
#define SCREEN_W 240
#define SCREEN_H 160
#endif

/* Buttons, as returned by pk_keys() and pk_pressed(). */
enum { KEY_A = 1, KEY_B = 2, KEY_SELECT = 4, KEY_START = 8, KEY_RIGHT = 16, KEY_LEFT = 32,
       KEY_UP = 64, KEY_DOWN = 128, KEY_R = 256, KEY_L = 512 };

/* A 15-bit colour; r, g and b are 0..31. */
#define RGB(r, g, b) ((u16)((r) | ((g) << 5) | ((b) << 10)))

/* The 16 colours loaded by pk_init(). Change any of the 256 with pk_color(). */
enum { BLACK, NAVY, PLUM, FOREST, BROWN, SLATE, SILVER, WHITE, RED, ORANGE, YELLOW, GREEN, BLUE, VIOLET, PINK, SKIN };

void pk_init(void);                                   /* call once, first */
void pk_color(int index, u16 rgb);                    /* set a palette colour */
void pk_clear(int c);
void pk_pixel(int x, int y, int c);
void pk_rect(int x, int y, int w, int h, int c);      /* filled, clipped to the screen */
void pk_frame(int x, int y, int w, int h, int c);     /* outline */
void pk_text(int x, int y, const char *s, int c);     /* 6x8 font; '\n' starts a new line */
void pk_number(int x, int y, int n, int c);
/* A sprite drawn from text rows: '.' or ' ' is see-through, '0'-'9' and 'A'-'F' are palette colours 0..15.
   Every row must have the same length. Example: static const char *const ship[] = { "..77..", ".7CC7.", "77CC77" }; */
void pk_sprite(int x, int y, const char *const *rows, int h);
void pk_sprite_scaled(int x, int y, const char *const *rows, int h, int scale);
bool pk_overlap(int ax, int ay, int aw, int ah, int bx, int by, int bw, int bh);

void pk_flip(void);                                   /* wait for the screen, show the frame, read buttons */
void pk_vsync(void);
u32 pk_keys(void);                                    /* buttons held */
u32 pk_pressed(void);                                 /* buttons that went down this frame */
u32 pk_frames(void);                                  /* frames since pk_init() */
void pk_seed(u32 seed);
u32 pk_rand(void);
int pk_range(int lo, int hi);                         /* random, lo..hi inclusive */
void pk_beep(int hz, int frames);                     /* square wave (GBA only; silent on DS) */
void pk_save(const void *data, int n);                /* up to 32 KB of cartridge save RAM (GBA only) */
void pk_load(void *data, int n);
#endif
