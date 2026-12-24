---
id: fixed-point-math
title: Fixed-point math
kind: craft
when: you need fractions, angles, sine, square root or division without floating point
tags: fixed point, 8.8, 16.16, sine, sqrt, division, math, random
systems: gba, nds, gb, nes, sms, a26
---
## Formats
| Format | One | Range | Use |
|---|---|---|---|
| 4.4 in a byte | 16 | 0 to 15.9 | speeds on 8-bit |
| 8.8 in 16 bits | 256 | -128 to 127.99 | positions and speeds on 8-bit |
| 24.8 in 32 bits | 256 | 8 million | positions on GBA and DS |
| 16.16 in 32 bits | 65536 | 32,767 | scaling, 3D |

To pixels: `x >> 8`. From a constant: 1.5 = 384. Add formats only when they match.

## Helpers
```c
// build: gba
#include <pocket.h>
#define FP(n) ((s32)((n) * 256))                        /* whole numbers or constant fractions like 3 / 2 */
s32 fmul(s32 a, s32 b) { return (a * b) >> 8; }         /* the product must stay below 2^31 */
s32 fdiv(s32 a, s32 b) { return (a << 8) / b; }
s32 approach(s32 v, s32 to, s32 by) { return v < to ? (v + by > to ? to : v + by) : (v - by < to ? to : v - by); }
u32 isqrt(u32 n) {
  u32 r = 0, bit = 1u << 30;
  while (bit > n) bit >>= 2;
  while (bit) { if (n >= r + bit) { n -= r + bit; r = (r >> 1) + bit; } else r >>= 1; bit >>= 2; }
  return r;
}
s32 isin(int a) {                                       /* 256 steps per turn, result -256..256, error under 2 percent */
  int h = a & 127, v = (h * (128 - h)) >> 4;            /* parabola 0..256 */
  v = (v * (199 + ((57 * v) >> 8))) >> 8;
  return (a & 128) ? -v : v;
}
s32 icos(int a) { return isin(a + 64); }
int distance(int dx, int dy) {                          /* within about 7 percent, no root */
  int a = dx < 0 ? -dx : dx, b = dy < 0 ? -dy : dy;
  return a > b ? a + (b * 3 >> 3) : b + (a * 3 >> 3);
}
```

## Aim at a target
`d = distance(dx, dy); vx = dx * speed / d; vy = dy * speed / d` with speed in 8.8 and d not 0. Two divisions once per shot are fine.

## On 8-bit CPUs
- Keep the fraction in its own byte: add low bytes, then high bytes with carry (snippets in kb:nes and kb:gb).
- Negative speeds: two's complement in both bytes; -0.5 is $FF80.
- Times 10: `x*8 + x*2`. Divide by 10: count subtractions, or keep decimal digits from the start.

## Random numbers for 8-bit
```
; build: nes
seed = $40                  ; never 0
.org $C100
random:                     ; 255 values before it repeats; result in A
    lda seed
    asl
    bcc no_eor
    eor #$1D
no_eor:
    sta seed
    rts
```
Range 0 to 7: `and #7`. Stir the seed once per frame and with button input.

## Traps
- `-1 >> 8` is -1, not 0: values just below zero appear one pixel to the left.
- `(a * b) >> 8` overflows when both are above 181 pixels in 24.8.
- Dividing before multiplying loses digits: `x * 3 / 4`, not `x / 4 * 3`.
- Angles: use 256 steps per turn so that a byte wraps by itself.
