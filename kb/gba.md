---
id: gba
title: Game Boy Advance
kind: system
when: you write, debug or mod a Game Boy Advance game
tags: gba, arm7, advance, pocket.h, mode 4, thumb, dma
systems: gba
---
ARM7TDMI at 16.78 MHz, no FPU, no divide instruction. Our toolchain: C with `pocket.h` (bitmap mode 4, 240x160, 256 colours, two pages). `rom.json`: `{ "system": "gba", "title": "..." }`.

## Screen and colours
- 240x160, 59.73 frames per second, 15-bit colour: `RGB(r,g,b)` with 0 to 31 each.
- Palette RAM 0x05000000: 256 background + 256 sprite colours, 2 bytes each. Index 0 is the backdrop.
- Modes 0 to 2 use tiles, 3 is a 15-bit bitmap (one page), 4 is an 8-bit bitmap (two pages), 5 is 160x128 15-bit (two pages).
- Video RAM (96 KB) ignores single-byte writes: they fill both bytes of the halfword. pocket.h handles this; your own pointer code must write u16.

## pocket.h in one look
`pk_init pk_color pk_clear pk_pixel pk_rect pk_frame pk_text pk_number pk_sprite pk_sprite_scaled pk_overlap pk_flip pk_vsync pk_keys pk_pressed pk_frames pk_seed pk_rand pk_range pk_beep pk_save pk_load`
- Colours 0 to 15 are set by pk_init: BLACK NAVY PLUM FOREST BROWN SLATE SILVER WHITE RED ORANGE YELLOW GREEN BLUE VIOLET PINK SKIN. Set 16 to 255 yourself.
- pk_flip waits for the refresh, shows the frame and reads the buttons. Call it exactly once per loop.
- Text is 6x8 pixels per letter: 40 letters per line, 20 lines.

```c
// build: gba
#include <pocket.h>
static const char *const guy[] = { "..FF..", ".FFFF.", "..FF..", ".8888.", "8.88.8", "..88..", ".2..2.", ".2..2." };
int main(void) {
  int x = 100 << 8, y = 0, vy = 0, floor_y = 140 - 8;
  pk_init();
  pk_color(16, RGB(6, 12, 24));
  for (;;) {
    if (pk_keys() & KEY_LEFT) x -= 384;                 /* 1.5 pixels in 8.8 fixed point */
    if (pk_keys() & KEY_RIGHT) x += 384;
    if ((pk_pressed() & KEY_A) && y == floor_y << 8) { vy = -1100; pk_beep(660, 4); }
    vy += 56; y += vy;
    if (y > floor_y << 8) { y = floor_y << 8; vy = 0; }
    pk_clear(16);
    pk_rect(0, 140, SCREEN_W, 20, FOREST);
    pk_sprite(x >> 8, y >> 8, guy, 8);
    pk_flip();
  }
}
```

## Memory map
| Address | Size | What |
|---|---|---|
| 0x02000000 | 256 KB | main RAM, 16-bit bus, slow |
| 0x03000000 | 32 KB | fast RAM, 32-bit bus; stack at the top |
| 0x04000000 | | registers |
| 0x05000000 | 1 KB | palettes |
| 0x06000000 | 96 KB | video RAM; mode 4 pages at +0 and +0xA000 |
| 0x07000000 | 1 KB | 128 sprites |
| 0x08000000 | up to 32 MB | cartridge |
| 0x0E000000 | 32 or 64 KB | save RAM, 8-bit access only |

## Registers you will meet
DISPCNT 0x04000000 (mode bits 0-2, page bit 4, BG2 bit 10, sprites bit 12), VCOUNT 0x04000006 (blank from line 160 to 227), KEYINPUT 0x04000130 (0 = pressed: A B Select Start Right Left Up Down R L), BG0CNT 0x04000008, BG0HOFS 0x04000010, DMA3 0x040000D4, sound on 0x04000084 bit 7, square channel 2 at 0x04000068.

## Sprites and tiles (hardware)
- 128 sprites from 8x8 to 64x64; 4-bit (16 colours) or 8-bit. In bitmap modes sprite tiles must be number 512 or higher.
- Cost per line: about 1210 cycles with the default setting, 8 pixels cost 8 cycles, so roughly 1200 sprite pixels per line.
- pocket.h draws sprites in software: no such limit, but every pixel costs CPU time.

## Budget per frame
280,896 cycles, 228 lines, 1232 cycles per line. A full pk_clear costs roughly a tenth of the frame. Rules of thumb for this library: 20 to 40 small sprites plus text is safe. Division by a variable costs 50 to 100+ cycles: use shifts, or multiply by a reciprocal.

## Sound
Four Game Boy style channels plus two sample channels. `pk_beep(hz, frames)` plays one square wave; a new beep replaces the last. Lowest note 64 Hz.
```c
// build: gba
#include <pocket.h>
static const u16 tune[] = { 523, 659, 784, 1047, 784, 659, 523, 0 };
static int note, wait;
void music(void) {                                      /* call once per frame */
  if (wait > 0) { wait--; return; }
  if (tune[note]) pk_beep(tune[note], 6);
  note = (note + 1) & 7; wait = 9;
}
```

## Limits of our build
C only (no C++), no `float` or `double`, no malloc, no printf; use pk_number. One beep at a time. Up to 32 KB save with pk_save. Files: every .c and .h in the project is compiled.

## Five common bugs
| On screen | Cause |
|---|---|
| White or black screen, no loop | crash or endless wait before the first pk_flip |
| Picture tears or doubles | drawing without pk_flip, or pk_flip called twice per loop |
| Vertical double-width pixels | byte writes to video RAM; use u16 or pk_pixel |
| Sprite is slanted | rows of different length in the sprite text |
| Object jumps from right edge to left | negative position kept in an unsigned type; use int |
