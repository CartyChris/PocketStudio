---
id: platformer-physics
title: Platformer physics in fixed point
kind: craft
when: you build running, jumping, slopes, one-way platforms or moving platforms
tags: platformer, jump, gravity, physics, velocity, movement, tile
systems: all
---
## Design the jump by height and time
Pick height `h` (pixels) and frames to the top `t`. Then gravity `g = 2h / t²` and take-off speed `v = 2h / t`.

| Feel | h | t | v | g | in 8.8: v, g |
|---|---|---|---|---|---|
| Snappy | 40 | 16 | 5.0 | 0.313 | 1280, 80 |
| Classic | 48 | 22 | 4.36 | 0.198 | 1117, 51 |
| Floaty | 56 | 30 | 3.73 | 0.124 | 956, 32 |

Falling: 1.5 x gravity, limit 4 to 5 pixels per frame (always below the tile size, or things fall through floors).

## Running
Top speed 1.5 to 2.5 pixels per frame on a 240 pixel screen. Reach it in 6 to 10 frames, stop in 4 to 8, turn at double strength. In the air 60 to 80 percent of the ground acceleration.

## Move and collide, one axis at a time
```c
// build: gba
#include <pocket.h>
#define T 8
#define MW 30
#define MH 20
static const char *const map[MH] = {
  "##############################", "#............................#", "#............................#", "#............................#",
  "#............................#", "#............................#", "#............................#", "#............................#",
  "#.....................####...#", "#............................#", "#...............###..........#", "#............................#",
  "#.........####...............#", "#............................#", "#....###.....................#", "#............................#",
  "#.................####.......#", "#............................#", "#............................#", "##############################" };
static bool solid(int px, int py) {
  int tx = px >> 3, ty = py >> 3;
  if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return true;
  return map[ty][tx] == '#';
}
static int x = 20 << 8, y = 130 << 8, vx, vy; static bool ground;
enum { PW = 6, PH = 10 };                                /* player size */
static bool blocked(int px, int py) { return solid(px, py) || solid(px + PW - 1, py) || solid(px, py + PH - 1) || solid(px + PW - 1, py + PH - 1) || solid(px, py + PH / 2) || solid(px + PW - 1, py + PH / 2); }
static void step(u32 held, u32 hit) {
  int want = (held & KEY_RIGHT) ? 448 : (held & KEY_LEFT) ? -448 : 0, d = want - vx, n;
  vx += d > 56 ? 56 : d < -56 ? -56 : d;
  if (ground && (hit & KEY_A)) vy = -1117;
  vy += vy < 0 ? 51 : 77;
  if (vy > 1200) vy = 1200;
  n = x + vx;
  if (blocked(n >> 8, y >> 8)) vx = 0; else x = n;
  n = y + vy; ground = false;
  if (!blocked(x >> 8, n >> 8)) y = n;
  else if (vy > 0) { y = ((((n >> 8) + PH - 1) & ~7) - PH) << 8; vy = 0; ground = true; }
  else { y = ((((n >> 8) >> 3) + 1) << 3) << 8; vy = 0; }
}
int main(void) {
  int i, j;
  pk_init();
  for (;;) {
    step(pk_keys(), pk_pressed());
    pk_clear(NAVY);
    for (j = 0; j < MH; j++) for (i = 0; i < MW; i++) if (map[j][i] == '#') pk_rect(i * T, j * T, T, T, FOREST);
    pk_rect(x >> 8, y >> 8, PW, PH, YELLOW);
    pk_flip();
  }
}
```

## Special ground
- One-way platform: solid only if `vy >= 0` and the feet were above its top in the previous frame.
- Moving platform: move the platform first, add its movement to the rider, then move the rider.
- Slope: after the horizontal step, look up the height for `x & 7` in a table of 8 values and set y. While walking down, pull the player down by up to 2 pixels to stay in contact.
- Ladder: gravity off, y speed 1 pixel, snap x to the middle.

## Common bugs
| Symptom | Cause |
|---|---|
| Sticks to walls while falling | x and y tested together; do one axis at a time |
| Sinks in by one pixel or trembles | position not snapped to the tile edge |
| Falls through floors when fast | speed above tile size; limit it or move in two halves |
| Cannot enter a gap as wide as the player | hit box 1 to 2 pixels narrower than the tile |
| Runs slower to the left | shifting negatives rounds down; keep the fraction in the position, not in the pixel value |
