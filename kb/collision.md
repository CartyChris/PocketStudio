---
id: collision
title: Collision detection
kind: craft
when: you test hits between objects, tiles, bullets or shapes, or hits are missed or unfair
tags: collision, hitbox, overlap, aabb, circle, grid, bullet
systems: all
---
## Two boxes
Overlap when `ax < bx+bw && bx < ax+aw && ay < by+bh && by < ay+ah`. In pocket.h: `pk_overlap(ax, ay, aw, ah, bx, by, bw, bh)`.
Shrink the player's hurt box to 60 to 75 percent of the picture and grow pick-ups by 2 to 4 pixels.

On 8-bit CPUs with 8-pixel objects, one subtraction per axis is enough: `(a - b + 7) < 15` as an unsigned byte.
```
; build: sms
; carry set when two 8x8 boxes touch. b,c = x,y of one; d,e = x,y of the other
touch:
    ld a,b
    sub d
    add a,7
    cp 15
    ret nc
    ld a,c
    sub e
    add a,7
    cp 15
    ret
```

## Circles
`dx*dx + dy*dy < r*r` with r as the sum of both radii. No square root. Keep dx and dy below 180 in 16-bit math, or test the box first.

## Against tiles
Convert to a cell with `x >> 3` (8-pixel tiles), test the corners, and the middle of every side longer than a tile. Resolve one axis at a time (kb:platformer-physics).

## Fast bullets
If speed is larger than the target's thickness, steps are skipped. Move in parts of at most the target size, or test the whole path as one long box from the old to the new position.

## Many objects
```c
// build: gba
#include <pocket.h>
#define N 48
typedef struct { s16 x, y; u8 live, team; } Obj;
Obj objs[N];
static u8 head[15 * 10], next[N];                       /* 16-pixel cells; 255 = end */
int count_hits(void) {
  int i, cx, cy, hits = 0;
  memset(head, 255, sizeof head);
  for (i = 0; i < N; i++) if (objs[i].live && objs[i].x >= 0 && objs[i].x < 240 && objs[i].y >= 0 && objs[i].y < 160) {
    int c = (objs[i].y >> 4) * 15 + (objs[i].x >> 4);
    next[i] = head[c]; head[c] = (u8)i;
  }
  for (i = 0; i < N; i++) if (objs[i].live && objs[i].team == 0)
    for (cy = (objs[i].y >> 4) - 1; cy <= (objs[i].y >> 4) + 1; cy++)
      for (cx = (objs[i].x >> 4) - 1; cx <= (objs[i].x >> 4) + 1; cx++) {
        int k;
        if (cx < 0 || cy < 0 || cx >= 15 || cy >= 10) continue;
        for (k = head[cy * 15 + cx]; k != 255; k = next[k])
          if (objs[k].team == 1 && pk_overlap(objs[i].x, objs[i].y, 8, 8, objs[k].x, objs[k].y, 8, 8)) hits++;
      }
  return hits;
}
```
Below 20 against 20 a double loop is simpler and fast enough.

## Common bugs
| Symptom | Cause |
|---|---|
| Hit counts many times | no safe time after a hit (60 to 90 frames) |
| Misses at the screen edge on 8-bit | byte wrap: 250 + 8 becomes 2 |
| Dead objects still hit | live flag not tested |
| "It did not touch me" | box as large as the picture including empty pixels |
