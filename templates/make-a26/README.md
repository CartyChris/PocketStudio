# Your own Atari 2600 game

Edit `main.asm` (or ask the AI to). PocketStudio assembles it (6502) into a real cartridge image and runs it.
Download it from Preview → ROM.

## The assembler
Labels (`name:`, local `.name`), `NAME = value`, `.org .byte .word .asciiz .res .align .include .incbin`,
`.row "..1221.."` (8 rows make a tile) and `.font 32, 95`.

## Limits
- 4 KB cartridge at `$F000`.
- The 2600 draws the picture line by line as your code runs, so timing matters: keep the work inside each line short.
