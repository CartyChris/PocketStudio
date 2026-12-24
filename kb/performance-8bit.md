---
id: performance-8bit
title: Speed on old consoles
kind: craft
when: a console game slows down, flickers or runs out of time in a frame
tags: performance, cycles, speed, optimize, slowdown, budget, flicker, lookup table
systems: nes, gb, gbc, sms, gg, a26, gba, nds
---
## Time per frame
| System | CPU cycles per frame | Time to write video memory |
|---|---|---|
| Atari 2600 | 19,912 | none: 76 cycles per line |
| NES | 29,780 | about 2,270 |
| Game Boy | 17,556 (x4 clocks) | 1,140 + short gaps per line |
| SMS, Game Gear | 59,736 | about 15,900 |
| GBA | 280,896 | whole frame with two pages |

## Measure first
Change the background colour when your logic begins and back when it ends: the height of the coloured band is the time used. On GBA read line 0x04000006 before and after:
```c
// build: gba
#include <pocket.h>
#define LINE (*(volatile u16 *)0x04000006)
int cost_in_lines(void (*work)(void)) {                 /* 228 lines = one frame */
  int a, b;
  pk_vsync(); a = LINE; work(); b = LINE;
  return b >= a ? b - a : b + 228 - a;
}
```

## What helps most, in order
1. Do less: update far enemies every second frame, check collisions only against the player.
2. Spread out: object `i` runs its slow logic when `(frame + i) & 3 == 0`.
3. Precompute: tables for multiply, sine, row addresses.
4. Move work out of the blank: prepare a buffer, copy it there.
5. Only then unroll loops and count cycles.

## Table instead of multiply
```
; build: nes
row = $30
ptr = $31
.org $C100
row_address:                ; ptr = $0400 + row * 32
    ldx row
    lda rows_lo,x
    sta ptr
    lda rows_hi,x
    sta ptr+1
    rts
rows_lo:
    .byte $00,$20,$40,$60,$80,$A0,$C0,$E0,$00,$20,$40,$60,$80,$A0,$C0
rows_hi:
    .byte $04,$04,$04,$04,$04,$04,$04,$04,$05,$05,$05,$05,$05,$05,$05
```

## 6502
- Structure of arrays: `lda enemy_x,x` instead of records. Hot values in zero page.
- Count down to 0: `dex` + `bne` saves the compare. Keep loops inside one 256-byte page (+1 cycle when a branch crosses).

## SM83 and Z80
- `ld a,[hl+]` (Game Boy) walks data at 2 cycles; keep one object aligned so `inc l` is enough.
- Z80: `otir` for video data, `ex de,hl`, avoid `ix` and `iy` (19 cycles per access).

## ARM and C on GBA
- `int` for locals: u8 and s16 locals add masking instructions. No division by variables in loops; `/ 8` as `>> 3` for non-negative numbers.
- Do not redraw what is covered. One pk_rect is far cheaper than many pk_pixel calls. Our C compiler does little optimisation: move repeated expressions out of loops yourself.

## Flicker on purpose
More sprites per line than allowed: rotate the order in the sprite table each frame (start at a different object), so that all blink a bit instead of one vanishing.

## Signs
| On screen | Cause |
|---|---|
| Half speed in busy scenes | logic takes longer than one frame |
| Torn band near the top | video copy runs past the blank |
| Sprites vanish side by side | 8 (NES, SMS) or 10 (Game Boy) per line reached |
