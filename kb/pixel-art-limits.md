---
id: pixel-art-limits
title: Pixel art inside console limits
kind: craft
when: you draw sprites, tiles or palettes, or convert art for a console
tags: pixel art, palette, colour, sprite, tiles, dither, outline, animation
systems: all
---
## Limits per system
| System | Colours to choose from | Tile colours | On screen |
|---|---|---|---|
| Atari 2600 | 128 | 1 per object and line | 4 per line |
| Game Boy | 4 grays | 4 (3 for sprites) | 4 |
| Game Boy Color | 32,768 | 4 per 8x8 tile, 8 palettes | 56 |
| NES | 54 | 4 per 16x16 area, 3 for sprites | 25 |
| Master System | 64 | 16 per tile, 2 palettes | 32 |
| Game Gear | 4,096 | 16 per tile, 2 palettes | 32 |
| Genesis | 512 | 16 (15) | 61 |
| SNES | 32,768 | 16 (15) | 256 |
| GBA, our bitmap mode | 32,768 | 256 for the whole screen | 256 |

Colour 0 of a sprite is see-through everywhere.

## Art as text
In C (`pk_sprite`): strings with `.` for see-through and 0 to F for palette colours. In assembly: eight `.row "..1221.."` lines per tile, digits 1 to 3 (1 to F on Sega).
```
; build: gbc
tiles:
    .row "..3333.."
    .row ".322223."
    .row "32122123"
    .row "32222223"
    .row "32133123"
    .row "32211223"
    .row ".322223."
    .row "..3333.."
```

## Draw small things that read well
1. Silhouette first, in one colour. If you cannot tell what it is, colour will not help.
2. One light direction (top left). Three tones: base, shadow, light. Shift hue: shadows toward blue, light toward yellow.
3. Player: brightest and most contrasting thing on screen. Danger: warm. Background: dark, low contrast, few details.
4. 8x8: one feature (an eye, a flame). 16x16: head is half the height.
5. No single stray pixels, no staircase of uneven steps, no soft outlines.

## A set of colours for GBA
```c
// build: gba
#include <pocket.h>
void colours(void) {                                    /* 16.. = three tones each of grass, stone, water, fire */
  static const u16 c[] = { RGB(4,10,8), RGB(8,18,9), RGB(17,26,11), RGB(7,7,11), RGB(14,14,18), RGB(23,23,25),
                           RGB(3,6,16), RGB(5,14,25), RGB(15,25,30), RGB(16,4,5), RGB(28,12,4), RGB(31,25,9) };
  int i;
  for (i = 0; i < 12; i++) pk_color(16 + i, c[i]);
}
```

## Animation
Walk: 2 frames are enough at 8x8, 4 at 16x16; change every 6 to 8 frames. Idle: move the upper half by 1 pixel every 30 frames. Explosion: 4 frames, 3 each.

## Tiles
Test a ground tile as a 3x3 block: seams show at once. Three variants, one of them rare, hide the pattern. The top edge must be clearly different from the filling, or players miss where they can stand.

## Converting a picture
Scale down first, then reduce colours, then repair by hand. Below 32x32 redraw rather than convert. NES: give every 16x16 block one palette before drawing.
