# Your own Master System game

Edit `main.asm` (or ask the AI to). PocketStudio assembles it (Z80) into a real cartridge image and runs it.
Download it from Preview → ROM.

## The assembler
Labels (`name:`, local `.name`), `NAME = value`, `.org .byte .word .asciiz .res .align .include .incbin`,
`.row "..1221.."` (8 rows make a tile) and `.font 32, 95`.

## Limits
- 32 KB cartridge; the builder writes the `TMR SEGA` header. Leave `$7FF0-$7FFF` empty.
- `"gg"` in rom.json makes a Game Gear file, but its screen is smaller and its colours are 12-bit, so change the palette code.
