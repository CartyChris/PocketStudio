/* Runtime for PocketStudio homebrew: the pocket.h library plus the few C support routines compilers expect.
   Built once with clang (scripts/build-toolchain.mjs) and linked into every game. */
#include "pocket.h"
#include "font5x7.h"

/* ---------- compiler support ---------- */
void *memcpy(void *d, const void *s, size_t n) {
  u8 *a = d; const u8 *b = s;
  if (!(((u32)a | (u32)b) & 3)) { while (n >= 4) { *(u32 *)a = *(const u32 *)b; a += 4; b += 4; n -= 4; } }
  while (n--) *a++ = *b++;
  return d;
}
void *memmove(void *d, const void *s, size_t n) {
  u8 *a = d; const u8 *b = s;
  if (a <= b || a >= b + n) return memcpy(d, s, n);
  while (n--) a[n] = b[n];
  return d;
}
void *memset(void *d, int c, size_t n) {
  u8 *a = d;
  while (n && ((u32)a & 3)) { *a++ = (u8)c; n--; }
  { u32 w = (u8)c * 0x01010101u; while (n >= 4) { *(u32 *)a = w; a += 4; n -= 4; } }
  while (n--) *a++ = (u8)c;
  return d;
}
void __aeabi_memcpy(void *d, const void *s, size_t n) { memcpy(d, s, n); }
void __aeabi_memcpy4(void *d, const void *s, size_t n) { memcpy(d, s, n); }
void __aeabi_memcpy8(void *d, const void *s, size_t n) { memcpy(d, s, n); }
void __aeabi_memmove(void *d, const void *s, size_t n) { memmove(d, s, n); }
void __aeabi_memmove4(void *d, const void *s, size_t n) { memmove(d, s, n); }
void __aeabi_memset(void *d, size_t n, int c) { memset(d, c, n); }
void __aeabi_memset4(void *d, size_t n, int c) { memset(d, c, n); }
void __aeabi_memclr(void *d, size_t n) { memset(d, 0, n); }
void __aeabi_memclr4(void *d, size_t n) { memset(d, 0, n); }
void __aeabi_memclr8(void *d, size_t n) { memset(d, 0, n); }
int memcmp(const void *x, const void *y, size_t n) { const u8 *a = x, *b = y; for (; n--; a++, b++) if (*a != *b) return *a - *b; return 0; }
size_t strlen(const char *s) { const char *p = s; while (*p) p++; return (size_t)(p - s); }
int strcmp(const char *a, const char *b) { while (*a && *a == *b) a++, b++; return (u8)*a - (u8)*b; }
char *strcpy(char *d, const char *s) { char *r = d; while ((*d++ = *s++)) {} return r; }

typedef unsigned long long u64;
u64 __pk_udivmod64(u64 n, u64 d, u64 *rem) {
  u64 q = 0, r = 0;
  if (d) for (int i = 63; i >= 0; i--) { r = (r << 1) | ((n >> i) & 1); if (r >= d) { r -= d; q |= 1ull << i; } }
  *rem = r; return q;
}
long long __pk_divmod64(long long n, long long d, long long *rem) {
  u64 r, q = __pk_udivmod64(n < 0 ? -(u64)n : (u64)n, d < 0 ? -(u64)d : (u64)d, &r);
  *rem = n < 0 ? -(long long)r : (long long)r;
  return (n < 0) != (d < 0) ? -(long long)q : (long long)q;
}
/* 64-bit shifts by a variable amount (TinyCC calls these). */
long long __ashldi3(long long a, int n) { union { u64 v; u32 w[2]; } u = { (u64)a }; n &= 63; if (n >= 32) { u.w[1] = u.w[0] << (n - 32); u.w[0] = 0; } else if (n) { u.w[1] = (u.w[1] << n) | (u.w[0] >> (32 - n)); u.w[0] <<= n; } return (long long)u.v; }
long long __lshrdi3(long long a, int n) { union { u64 v; u32 w[2]; } u = { (u64)a }; n &= 63; if (n >= 32) { u.w[0] = u.w[1] >> (n - 32); u.w[1] = 0; } else if (n) { u.w[0] = (u.w[0] >> n) | (u.w[1] << (32 - n)); u.w[1] >>= n; } return (long long)u.v; }
long long __ashrdi3(long long a, int n) { union { u64 v; u32 w[2]; } u = { (u64)a }; n &= 63; if (n >= 32) { u.w[0] = (u32)((s32)u.w[1] >> (n - 32)); u.w[1] = (u32)((s32)u.w[1] >> 31); } else if (n) { u.w[0] = (u.w[0] >> n) | (u.w[1] << (32 - n)); u.w[1] = (u32)((s32)u.w[1] >> n); } return (long long)u.v; }

/* ---------- hardware ---------- */
#define IO16(a) (*(volatile u16 *)(a))
#define IO32(a) (*(volatile u32 *)(a))
#define REG_DISPCNT IO16(0x04000000)
#define REG_VCOUNT  IO16(0x04000006)
#define REG_KEYS    IO16(0x04000130)

static const u16 PK_DEFAULT[16] = {
  RGB(1, 1, 3), RGB(4, 6, 13), RGB(12, 4, 12), RGB(1, 13, 7), RGB(17, 9, 5), RGB(9, 9, 11), RGB(21, 22, 24), RGB(31, 31, 30),
  RGB(29, 6, 9), RGB(31, 18, 3), RGB(31, 28, 7), RGB(8, 27, 8), RGB(5, 19, 31), RGB(17, 13, 24), RGB(31, 15, 21), RGB(31, 24, 18)
};
static u32 held, down, frames, rng = 0x2545F491u;
static int beeping;
static const signed char HEX[128] = {
  -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1, -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
  -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,  0, 1, 2, 3, 4, 5, 6, 7, 8, 9,-1,-1,-1,-1,-1,-1,
  -1,10,11,12,13,14,15,-1,-1,-1,-1,-1,-1,-1,-1,-1, -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
  -1,10,11,12,13,14,15,-1,-1,-1,-1,-1,-1,-1,-1,-1, -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1 };

#ifdef POCKET_NDS
static u16 pal[256];
static u16 *back = (u16 *)0x06820000;                 /* VRAM bank B is drawn while A is shown */
static int shown = 0;
void pk_color(int i, u16 c) { pal[i & 255] = c | 0x8000; }
static inline void span(int x, int y, int w, int c) { u16 *p = back + y * SCREEN_W + x, v = pal[c & 255]; while (w--) *p++ = v; }
static inline u16 *row_at(int y) { return back + y * SCREEN_W; }
static inline void dot(u16 *row, int x, int c) { row[x] = pal[c & 255]; }
static void video_init(void) {
  IO16(0x04000304) = 0x8203;                          /* both screens and 2D engines on, main engine on top */
  *(volatile u16 *)0x05000400 = 0;                    /* bottom screen: plain black */
  IO32(0x04001000) = 0x10000;
  *(volatile u8 *)0x04000240 = 0x80; *(volatile u8 *)0x04000241 = 0x80;   /* VRAM A and B as plain memory */
  IO32(0x04000000) = 2u << 16;                        /* display VRAM bank A */
}
static void show_back(void) {
  shown ^= 1;                                          /* show what was just drawn */
  IO32(0x04000000) = (2u << 16) | ((u32)shown << 18);
  back = (u16 *)(shown ? 0x06800000 : 0x06820000);
}
#else
#define PALETTE ((volatile u16 *)0x05000000)
static u16 *back = (u16 *)0x0600A000;
void pk_color(int i, u16 c) { PALETTE[i & 255] = c; }
/* Mode 4 is 8 bits per pixel, but video memory only takes 16-bit writes, so odd edges are merged. */
static inline void span(int x, int y, int w, int c) {
  u16 *row = back + y * (SCREEN_W / 2);
  u16 both = (u16)((c & 255) * 0x0101);
  if (x & 1) { u16 *p = row + (x >> 1); *p = (u16)((*p & 0x00FF) | (both & 0xFF00)); x++; w--; }
  { u16 *p = row + (x >> 1); int n = w >> 1; while (n--) *p++ = both; if (w & 1) *p = (u16)((*p & 0xFF00) | (both & 0x00FF)); }
}
static inline u16 *row_at(int y) { return back + y * (SCREEN_W / 2); }
static inline void dot(u16 *row, int x, int c) { u16 *p = row + (x >> 1); u32 v = *p; *p = (u16)(x & 1 ? (v & 0x00FF) | ((u32)(c & 255) << 8) : (v & 0xFF00) | (u32)(c & 255)); }
/* The VBlank interrupt keeps button taps that fall between two frames of a slow game, and lets the CPU sleep while waiting. */
static volatile u32 tapped; static u32 last_keys; static bool irq_on;
static void on_irq(void) {
  u16 f = IO16(0x04000202);
  if (f & 1) { u32 now = ~(u32)REG_KEYS & 0x3FF; tapped |= now & ~last_keys; last_keys = now; }
  IO16(0x04000202) = f; IO16(0x03007FF8) |= f;
}
static void irq_init(void) {
  IO16(0x04000208) = 0; IO32(0x03007FFC) = (u32)on_irq; IO16(0x04000004) = 8; IO16(0x04000200) = 1; IO16(0x04000208) = 1; irq_on = true;
}
static void video_init(void) { REG_DISPCNT = 4 | (1 << 10); irq_init(); }
static void show_back(void) {
  REG_DISPCNT ^= 1 << 4;                               /* swap pages */
  back = (u16 *)((REG_DISPCNT & (1 << 4)) ? 0x06000000 : 0x0600A000);
}
#endif

void pk_rect(int x, int y, int w, int h, int c) {
  if (x < 0) { w += x; x = 0; } if (y < 0) { h += y; y = 0; }
  if (x + w > SCREEN_W) w = SCREEN_W - x; if (y + h > SCREEN_H) h = SCREEN_H - y;
  if (w <= 0 || h <= 0) return;
  while (h--) span(x, y++, w, c);
}
#ifdef POCKET_NDS
void pk_clear(int c) { pk_rect(0, 0, SCREEN_W, SCREEN_H, c); }
#else
/* 38,400 pixels, eight words per store: about a tenth of a frame. */
void pk_clear(int c) {
  u32 w = (u32)(c & 255) * 0x01010101u, n = SCREEN_W * SCREEN_H / 32; u32 *p = (u32 *)back;
  __asm__ volatile("mov r4,%2\n mov r5,%2\n mov r6,%2\n mov r7,%2\n mov r8,%2\n mov r9,%2\n mov r10,%2\n mov r12,%2\n 1: stmia %0!,{r4-r10,r12}\n subs %1,%1,#1\n bne 1b"
    : "+r"(p), "+r"(n) : "r"(w) : "r4", "r5", "r6", "r7", "r8", "r9", "r10", "r12", "cc", "memory");
}
#endif
void pk_pixel(int x, int y, int c) { if ((unsigned)x < SCREEN_W && (unsigned)y < SCREEN_H) span(x, y, 1, c); }
void pk_frame(int x, int y, int w, int h, int c) { pk_rect(x, y, w, 1, c); pk_rect(x, y + h - 1, w, 1, c); pk_rect(x, y, 1, h, c); pk_rect(x + w - 1, y, 1, h, c); }

static void glyph(int x, int y, char ch, int c) {
  if (ch < 32 || ch > 126) ch = '?';
  const unsigned char *g = PK_FONT[ch - 32];
  if (x >= 0 && y >= 0 && x <= SCREEN_W - 5 && y <= SCREEN_H - 7) {       /* wholly on screen: no per-dot checks */
    for (int j = 0; j < 7; j++) { u16 *r = row_at(y + j); for (int i = 0; i < 5; i++) if (g[i] & (1 << j)) dot(r, x + i, c); }
    return;
  }
  for (int i = 0; i < 5; i++) for (int j = 0; j < 7; j++) if (g[i] & (1 << j)) pk_pixel(x + i, y + j, c);
}
void pk_text(int x, int y, const char *s, int c) {
  int x0 = x;
  for (; *s; s++) { if (*s == '\n') { x = x0; y += 9; continue; } glyph(x, y, *s, c); x += 6; }
}
void pk_number(int x, int y, int n, int c) {
  char buf[12], *p = buf + 11; u32 v = n < 0 ? -(u32)n : (u32)n;
  *p = 0;
  do { *--p = (char)('0' + v % 10); v /= 10; } while (v);
  if (n < 0) *--p = '-';
  pk_text(x, y, p, c);
}
static inline int hexval(char ch) { return HEX[ch & 127]; }
void pk_sprite_scaled(int x, int y, const char *const *rows, int h, int scale) {
  for (int j = 0; j < h; j++) {
    const char *s = rows[j];
    for (int i = 0; s[i];) {                                              /* runs of one colour become one rectangle */
      int c = hexval(s[i]), n = 1; while (s[i + n] && hexval(s[i + n]) == c) n++;
      if (c >= 0) pk_rect(x + i * scale, y + j * scale, n * scale, scale, c);
      i += n;
    }
  }
}
void pk_sprite(int x, int y, const char *const *rows, int h) {
  for (int j = 0; j < h; j++) {
    int yy = y + j; if ((unsigned)yy >= SCREEN_H) continue;
    u16 *r = row_at(yy); const char *s = rows[j]; int xx = x;
    for (; *s; s++, xx++) { int c = hexval(*s); if (c >= 0 && (unsigned)xx < SCREEN_W) dot(r, xx, c); }
  }
}
bool pk_overlap(int ax, int ay, int aw, int ah, int bx, int by, int bw, int bh) { return ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah; }

void pk_vsync(void) {
#ifndef POCKET_NDS
  if (irq_on) { __asm__ volatile("swi 0x050000" ::: "r0", "r1", "r2", "r3", "r12", "lr", "cc", "memory"); return; }   /* sleep until VBlank */
#endif
  while (REG_VCOUNT >= SCREEN_H) {} while (REG_VCOUNT < SCREEN_H) {}
}
u32 pk_keys(void) { return held; }
u32 pk_pressed(void) { return down; }
u32 pk_frames(void) { return frames; }
void pk_seed(u32 s) { rng = s ? s : 1; }
u32 pk_rand(void) { rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return rng; }
int pk_range(int lo, int hi) { return hi <= lo ? lo : lo + (int)(pk_rand() % (u32)(hi - lo + 1)); }

#ifdef POCKET_NDS
void pk_beep(int hz, int n) { (void)hz; (void)n; }
void pk_save(const void *data, int n) { (void)data; (void)n; }
void pk_load(void *data, int n) { (void)data; (void)n; }
#else
void pk_beep(int hz, int n) {
  if (hz < 64) hz = 64;
  IO16(0x04000084) = 0x80; IO16(0x04000080) = 0x1177; IO16(0x04000082) = 2;
  IO16(0x04000060) = 0; IO16(0x04000062) = 0xC080; IO16(0x04000064) = (u16)(0x8000 | ((2048 - 131072 / hz) & 2047));
  beeping = n;
}
void pk_save(const void *data, int n) { const u8 *s = data; volatile u8 *d = (volatile u8 *)0x0E000000; for (int i = 0; i < n && i < 32768; i++) d[i] = s[i]; }
void pk_load(void *data, int n) { u8 *d = data; const volatile u8 *s = (const volatile u8 *)0x0E000000; for (int i = 0; i < n && i < 32768; i++) d[i] = s[i]; }
#endif

void pk_flip(void) {
  pk_vsync();
  show_back();
  {
    u32 now = ~(u32)REG_KEYS & 0x3FF; down = now & ~held;
#ifndef POCKET_NDS
    IO16(0x04000208) = 0; down |= tapped & ~held; tapped = 0; IO16(0x04000208) = 1;
#endif
    held = now | down;                                 /* a tap shorter than a frame still counts as held for this frame */
  }
  frames++;
#ifndef POCKET_NDS
  if (beeping && --beeping == 0) { IO16(0x04000062) = 0; IO16(0x04000064) = 0x8000; }
#endif
}
void pk_init(void) {
  video_init();
  for (int i = 0; i < 16; i++) pk_color(i, PK_DEFAULT[i]);
  pk_clear(0); pk_flip(); pk_clear(0); pk_flip();
  held = down = 0; frames = 0;
}
