---
id: genesis
title: Genesis and Mega Drive
kind: system
when: you mod or port a Genesis or Mega Drive game, or need its graphics, colour or memory layout
tags: genesis, mega drive, 68000, vdp, sega, ym2612, md
systems: genesis, segaMD
---
68000 at 7.67 MHz + Z80 for sound, 64 KB RAM, 64 KB video RAM. Our toolchain: C through the console compilers (see `c-consoles`), started from an example game: `examples.list` {"system":"genesis"}. GCC with SGDK: `#include <genesis.h>`, `rom.json` system `genesis`. All words are big-endian.

## Screen
- 320x224 (or 256x224), 59.92 frames per second. Two scrolling layers + window + sprites.
- 64 colours at once: 4 palettes of 16 from 512. Colour word `0000BBB0 GGG0RRR0`: `0E EE` white, `00 0E` red, `00 E0` green, `0E 00` blue. 3-bit to 8-bit: `v * 255 / 7`, or `v * 36`.
- Tiles 8x8 at 4 bits, 32 bytes, two pixels per byte, left pixel in the high half: easy to read.
- 80 sprites (64 in 256 wide mode), up to 32x32 pixels; per line 20 sprites or 320 pixels.

## Memory map
| Address | What |
|---|---|
| $000000-$3FFFFF | ROM |
| $A00000 | Z80 RAM, 8 KB |
| $A10003 | pad 1 data; $A10009 control |
| $C00000 | video data; $C00004 video control and status |
| $C00011 | square wave chip |
| $FF0000-$FFFFFF | RAM; emulators list it from $FF0000, code often says $FFFFxxxx |

## Header
0x100 `SEGA`, 0x120 and 0x150 titles, 0x18E checksum (sum of big-endian words from 0x200 to the end), 0x1A4 ROM end, 0x1F0 regions (J U E). First longword of the ROM = stack, second = start address.

## Modding notes
- 68000 immediates: `70 03` moveq #3,d0; `7E xx` moveq d7; `33 FC 00 03 aaaa aaaa` move.w #3 to an address; `13 FC 00 03` the byte version. No-op `4E 71`, return `4E 75`.
- Find lives: search RAM, set a write watch, look for `move.b #3` during start-up.
- Text is frequently ASCII or offset ASCII (A = 0x0A or 0x01). Palettes are often raw: search the 32 bytes from palette RAM.
- Pointers are 4 bytes, big-endian, always even. A word read from an odd address crashes.
- After any change fix 0x18E, or the game shows a red screen.

## Porting to HTML
Two layers with per-line scrolling: record the scroll table of each frame; draw 224 strips of 1 pixel only where the values differ. FM sound: two or three detuned oscillators with a fast decay come close. Physics often use 8.8 or 16.16: look for longwords beside the positions.

## Budget
About 128,000 cycles per frame, 262 lines, DMA about 7 KB in the blank at 320 wide.

## Five common bugs in mods
| On screen | Cause |
|---|---|
| Solid red screen | checksum not fixed |
| Address error or reset | odd address or changed instruction length |
| Swapped colours | bytes in little-endian order |
| Only part of a sprite is changed | sprites use column order: tiles go down first, then right |
| Text overlaps the next word | string longer than its slot |
