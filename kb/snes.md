---
id: snes
title: Super Nintendo
kind: system
when: you mod or port a SNES game, or need its graphics, colour or memory layout
tags: snes, super famicom, 65816, mode 7, lorom, hirom, sfc
systems: snes
---
65816 at 3.58 MHz (2.68 in slow ROM), 128 KB RAM, 64 KB video RAM, separate sound CPU. Our toolchain: C through the console compilers (see `c-consoles`), started from an example game: `examples.list` {"system":"snes"}. tcc816 with PVSnesLib: `#include <snes.h>`, `rom.json` system `snes`.

## Screen
- 256x224, 60.1 frames per second, 15-bit colours, 256 palette entries (2 bytes, little-endian `0bbbbbgg gggrrrrr`).
- Mode 1 is the usual one: two layers with 16 colours and one with 4. Mode 7: one layer, 256 colours, rotated and scaled.
- Tiles 8x8 or 16x16. 4-bit tile = 32 bytes: 16 bytes for planes 0 and 1 (row by row pairs), then 16 for planes 2 and 3.
- 128 sprites, two sizes at a time (8 to 64). Per line: 32 sprites or 34 tiles of 8 pixels.

## Registers
| Address | Use |
|---|---|
| $2100 | brightness 0 to 15, bit 7 screen off |
| $2105 | mode and tile size |
| $210D-$2114 | scroll (write twice) |
| $2115-$2119 | video RAM address and data |
| $2121, $2122 | palette index, colour (two writes) |
| $2102-$2104 | sprite table |
| $4200 | NMI and automatic pad reading |
| $4218, $4219 | pad 1: low byte A X L R in bits 7 to 4; high byte B Y Select Start Up Down Left Right |
| $420B, $43xx | DMA |

## Memory
$7E0000-$7FFFFF RAM ($0000-$1FFF is a mirror of its start). Game variables usually sit in $7E0000-$7E1FFF.
File offsets without copier header: LoROM `((bank & 0x7F) << 15) | (addr & 0x7FFF)`; HiROM `((bank & 0x3F) << 16) | addr`.
Header in the file: LoROM 0x7FC0, HiROM 0xFFC0: title (21 bytes), +0x15 map mode, +0x1C complement, +0x1E checksum. The two add up to 0xFFFF. If the size mod 1024 is 512, there is a 512-byte copier header: skip it.

## Modding notes
- Text mostly uses a private table and often control codes; many games compress graphics (LZ variants), so edit palettes and tables first.
- `A9 xx` is LDA with one byte in 8-bit mode, `A9 xx xx` in 16-bit mode. Check the operand width before editing.
- No-op `EA`. Pointers are 2 bytes (same bank) or 3 bytes, low byte first.

## Porting to HTML
Read all layers separately with their scroll values, then the sprite table. Priorities matter: note which sprites pass behind the front layer. Colour math (transparency) is `globalAlpha` 0.5 or `lighter`. Sound: record notes from play; do not copy samples unless you have the rights.

## Budget
About 60,000 slow cycles per frame, 262 lines, DMA of about 6 KB in the blank. Slowdown in the original is part of its feel: ask before removing it.

## Five common bugs in mods
| On screen | Cause |
|---|---|
| Nothing boots | bytes inserted, or offset off by the 512-byte header |
| Wrong colours in one room | the palette is copied from another table per room |
| Garbled text | wrong table, or a control code overwritten |
| Freeze after some minutes | "free space" was not free |
| Works here, not on a console | checksum or copy protection |
