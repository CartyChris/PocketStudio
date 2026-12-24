# Your own NES game

Edit `main.asm` (or ask the AI to). PocketStudio assembles it (6502) into a real cartridge image and runs it.
Download it from Preview → ROM.

## The assembler
Labels (`name:`, local `.name`), `NAME = value`, `.org .byte .word .asciiz .res .align .include .incbin`,
`.row "..1221.."` (8 rows make a tile) and `.font 32, 95`.

## Limits
- Builds mapper 0 (NROM): up to 32 KB of program and 8 KB of graphics.
- Graphics go in `.segment chr`. With no graphics at all, an ASCII font is filled in.
- `"mirroring": "horizontal"` or `"vertical"` in rom.json.
