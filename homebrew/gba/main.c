/* Spark Catcher: a tiny Game Boy Advance homebrew written for PocketStudio.
   Mode 3 (240x160, 15-bit colour), D-pad to move, hold A to boost.
   Built with clang + ld.lld, no SDK: see homebrew/gba/build.mjs. */
typedef unsigned short u16; typedef unsigned int u32; typedef signed int s32;

#define REG_DISPCNT  (*(volatile u16 *)0x04000000)
#define REG_VCOUNT   (*(volatile u16 *)0x04000006)
#define REG_KEYINPUT (*(volatile u16 *)0x04000130)
#define VRAM         ((volatile u16 *)0x06000000)
#define RGB(r, g, b) ((u16)((r) | ((g) << 5) | ((b) << 10)))
#define W 240
#define H 160

enum { KEY_A = 1, KEY_B = 2, KEY_RIGHT = 16, KEY_LEFT = 32, KEY_UP = 64, KEY_DOWN = 128 };

/* Mod me! Player, spark, score bar and flash colours. The PFPAL tag lets
   patch tools find this table in the ROM (see color-mod.ips). */
static const volatile struct { char tag[8]; u16 c[4]; } PAL __attribute__((used, aligned(4))) = {
  { 'P', 'F', 'P', 'A', 'L', '0', '1', 0 },
  { RGB(10, 31, 26), RGB(31, 28, 6), RGB(23, 16, 31), RGB(31, 31, 31) }
};

static u16 sky(s32 x, s32 y) {
  s32 b = 6 + (y * 10) / H, g = 1 + (y * 4) / H;
  u32 h = ((u32)x * 73856093u) ^ ((u32)y * 19349663u);                /* hashed star field */
  h ^= h >> 13; h *= 0x5bd1e995u; h ^= h >> 15;
  if (y < 120 && (h & 255u) == 0) return (h & 256u) ? RGB(31, 29, 22) : RGB(24, 26, 31);
  if (y >= 140) return RGB(3, 6 + (x & 1), 4);                         /* ground */
  return RGB(2, g, b);
}
static void rect(s32 x, s32 y, s32 w, s32 h, s32 color) {           /* color < 0: restore the sky */
  for (s32 j = y; j < y + h; j++) {
    if (j < 0 || j >= H) continue;
    for (s32 i = x; i < x + w; i++) if (i >= 0 && i < W) VRAM[j * W + i] = color < 0 ? sky(i, j) : (u16)color;
  }
}
static void vsync(void) { while (REG_VCOUNT >= 160) {} while (REG_VCOUNT < 160) {} }
static u32 rnd(u32 *s) { *s = *s * 1664525u + 1013904223u; return *s >> 8; }

int main(void) {
  REG_DISPCNT = 3 | (1 << 10);                 /* mode 3, BG2 on */
  for (s32 y = 0; y < H; y++) for (s32 x = 0; x < W; x++) VRAM[y * W + x] = sky(x, y);
  u32 seed = 0x1234567u;
  s32 px = 112 << 4, py = 120 << 4, sx = 60, sy = 50, score = 0, flash = 0, frame = 0;
  for (;;) {
    vsync();
    u16 keys = ~REG_KEYINPUT;
    s32 sp = (keys & KEY_A) ? 40 : 22, ox = px >> 4, oy = py >> 4;
    if (keys & KEY_LEFT) px -= sp;
    if (keys & KEY_RIGHT) px += sp;
    if (keys & KEY_UP) py -= sp;
    if (keys & KEY_DOWN) py += sp;
    if (px < 0) px = 0; if (px > (W - 10) << 4) px = (W - 10) << 4;
    if (py < 12 << 4) py = 12 << 4; if (py > (H - 10) << 4) py = (H - 10) << 4;
    s32 nx = px >> 4, ny = py >> 4;
    if (nx != ox || ny != oy) rect(ox, oy, 10, 10, -1);
    /* Spark twinkles; catching it scores and moves it. */
    s32 tw = (frame >> 3) & 1;
    rect(sx, sy, 6, 6, tw ? PAL.c[1] : PAL.c[3]);
    if (nx < sx + 6 && nx + 10 > sx && ny < sy + 6 && ny + 10 > sy) {
      rect(sx, sy, 6, 6, -1);
      sx = 4 + rnd(&seed) % (W - 14); sy = 14 + rnd(&seed) % (H - 30);
      if (score < 58) { rect(2 + score * 4, 2, 3, 6, PAL.c[2]); score++; }
      flash = 6;
    }
    rect(nx, ny, 10, 10, flash ? PAL.c[3] : PAL.c[0]);
    if (flash) flash--;
    frame++;
  }
}
