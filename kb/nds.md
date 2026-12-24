---
id: nds
title: Nintendo DS
kind: system
when: you write, debug or mod a Nintendo DS game
tags: nds, ds, dual screen, arm9, arm7, pocket.h, touch
systems: nds
---
Two CPUs: ARM9 at 67 MHz (game) and ARM7 at 33.5 MHz (sound, touch, wifi). 4 MB main RAM, 656 KB video RAM. Our toolchain: the same C and `pocket.h` as GBA; `rom.json`: `{ "system": "nds", "title": "..." }`.

## What our build gives you
- One 256x192 bitmap screen, 256 colours, double buffered. `SCREEN_W` is 256 and `SCREEN_H` 192: always use the names, never 240 or 160.
- Buttons: A, B, Select, Start, D-pad, L, R. X, Y and the touch screen are not available through pocket.h.
- `pk_beep` is silent and `pk_save`/`pk_load` do nothing on DS. Show every event visually as well.
- The game runs on the ARM9; the ARM7 runs a tiny idle program.
- Preview: DS runs in the EmulatorJS player, not in PocketCore, so automatic play and RAM tools may not be available. Develop the logic as gba first, then switch `system` to nds.

## One source for both consoles
```c
// build: nds
#include <pocket.h>
#ifdef POCKET_NDS
#define TITLE "DS VERSION"
#else
#define TITLE "GBA VERSION"
#endif
int main(void) {
  int x = SCREEN_W / 2, y = SCREEN_H / 2;
  pk_init();
  for (;;) {
    u32 k = pk_keys();
    if ((k & KEY_LEFT) && x > 0) x -= 2;
    if ((k & KEY_RIGHT) && x < SCREEN_W - 8) x += 2;
    if ((k & KEY_UP) && y > 12) y -= 2;
    if ((k & KEY_DOWN) && y < SCREEN_H - 8) y += 2;
    pk_clear(NAVY);
    pk_text(4, 2, TITLE, WHITE);
    pk_rect(x, y, 8, 8, YELLOW);
    pk_flip();
  }
}
```

## Hardware facts (for mods and reading code)
| Item | Value |
|---|---|
| Screens | two of 256x192, 59.83 frames per second, 263 lines, blank from line 192 |
| Colours | 15-bit; palettes at 0x05000000 (main) and 0x05000400 (sub) |
| Main RAM | 0x02000000, 4 MB |
| Main and sub display control | 0x04000000 and 0x04001000 |
| Buttons | 0x04000130 as on GBA; X and Y in 0x04000136, readable by the ARM7 only |
| Video RAM banks A to D | 128 KB each, switched by 0x04000240 to 0x04000243 |
| Sprites | 128 per screen, at 0x07000000 and 0x07000400 |
| 3D | main screen only, about 2048 triangles per frame |
| Divide and square root | hardware units at 0x04000280 and 0x040002B0 |

## ROM layout (for mods)
Header 0x000 title (12 bytes), 0x00C game code, 0x020 ARM9 offset, 0x030 ARM7 offset, 0x040 file name table, 0x048 file allocation table, 0x068 banner, 0x15E header CRC16 over 0x000 to 0x15D. Files inside the ROM are listed by the allocation table as start and end pairs, so a file can only grow if it is moved to the end and its entry updated. Text is often UTF-16 little-endian; graphics are commonly NCLR (palette), NCGR (tiles), NSCR (map) and LZ77 compressed with first byte 0x10.

## Budget
Main CPU is about 4 times a GBA, but a full 256x192 redraw is 28 percent more pixels. 60 to 100 small software sprites plus text are safe.

## Five common bugs
| On screen | Cause |
|---|---|
| Game sits in the top left with an empty border | GBA numbers 240 and 160 written in the code |
| No sound | expected: pk_beep is silent on DS |
| Best score is gone after restart | expected: no save support on DS in this build |
| Works on gba, garbage on nds | direct writes to 0x06000000 or GBA registers; use pocket.h only |
| Old picture stays | drawing cached or before pk_flip; draw the whole frame every loop |
