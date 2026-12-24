---
id: pce
title: PC Engine and TurboGrafx-16
kind: system
when: you mod or port a PC Engine or TurboGrafx-16 game, or need its hardware facts
tags: pce, pc engine, turbografx, huc6280, vdc, hucard
systems: pce
---
HuC6280 (6502 family) at 7.16 MHz, 8 KB RAM, 64 KB video RAM. Our toolchain: C through the console compilers (see `c-consoles`), started from an example game: `examples.list` {"system":"pce"}. cc65, 32 KB HuCard, `rom.json` system `pce`.

## Screen
- Usually 256x224 to 256x240, 60 frames per second (59.8), one background layer + sprites.
- 16 background and 16 sprite palettes of 16 colours, 9-bit colour `0000000G GGRRRBBB`, little-endian.
- Tiles 8x8 at 4 bits, 32 bytes: 16 bytes planes 0 and 1 in row pairs, then 16 bytes planes 2 and 3 (same order as SNES).
- Sprites 16x16 up to 32x64, 64 in total, 16 per line (256 pixels). Sprite data: four full 16x16 planes one after the other, 128 bytes.

## Memory
RAM is bank $F8, seen by the CPU at $2000-$3FFF; tools here list it from 0x1F0000. Zero page is $2000-$20FF, stack $2100. Registers are bank $FF at $0000-$1FFF: video $0000-$0003, colours $0400-$0405, sound $0800, pad $1000. The CPU maps eight 8 KB windows, so a ROM file offset is `bank x 8192 + (address & 0x1FFF)`, plus 512 when the file has a copier header (size mod 8192 = 512).

## Modding notes
- Same bytes as 6502: `A9 03` LDA #3, `EA` no-op, plus extras such as `D4` (high speed) and block copies `73`.
- No checksum in the cartridge: `fixChecksum` has nothing to do.
- USA cards may have the bit order of every byte reversed; if text and code look random, reverse the bits.

## Porting to HTML
Sound is six channels with 32-step waves: use `createPeriodicWave` or a small looped buffer. Background scroll may change per line: record it for each of the lines.

## Common bugs in mods
| On screen | Cause |
|---|---|
| Black screen | header not counted in the offset |
| Wrong colours | 9-bit colours treated as 15-bit |
| Sprite in stripes | sprite planes read in tile order |
