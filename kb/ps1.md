---
id: ps1
title: PlayStation
kind: system
when: you mod or port a PlayStation (PS1) game, or are asked to build one
tags: ps1, psx, playstation, mips, gte, vram, tim, disc
systems: psx
---
MIPS R3000A at 33.87 MHz, 2 MB RAM, 1 MB video RAM, 512 KB sound RAM. Our toolchain: C through the console compilers (see `c-consoles`), started from an example game: `examples.list` {"system":"ps1"}. GCC with a small 3D library (`psx.h`), `rom.json` system `ps1`; the result is a PS-EXE that PocketCore plays and ports to HTML. Commercial discs run in the EmulatorJS player.

## Screen
- 256 to 640 wide, 240 or 480 high, 60 (NTSC) or 50 (PAL) frames per second; many games update at 30.
- Video RAM is one 1024x512 picture with 16-bit pixels. Textures have 4-bit, 8-bit (with a colour table) or 15-bit pixels.
- No depth buffer: polygons are sorted back to front. Textures are not perspective correct and corners snap to whole pixels: this makes the typical wobble.

## Memory
Main RAM 0x80000000 to 0x801FFFFF (also 0x00000000), fast RAM 0x1F800000 (1 KB), registers 0x1F801000. All values are little-endian. GTE numbers are 4.12 fixed point: one = 4096.

## Disc
A `.bin` has 2352 bytes per sector; the data are 2048 bytes from offset 24. Any changed sector needs new error codes (EDC and ECC), else a console rejects it; emulators often accept it. The program is named in `SYSTEM.CNF`. `.TIM` pictures start with `10 00 00 00`.

## The PS1 look in HTML
Render at 320x240, no texture filtering, snap projected corners to whole pixels, colours to 15 bits with a 4x4 dither, fog to hide a short view distance, 30 updates per second.

## Common problems
| Sign | Cause |
|---|---|
| Mod has no effect | the file on the disc is compressed or loaded from another copy |
| Hang while loading | file grew past its sectors |
| Black textures in a remake | colour 0x0000 means see-through |
