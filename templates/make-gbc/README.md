# Your own Game Boy / Color game

Edit `main.asm` (or ask the AI to). PocketStudio assembles it (SM83) into a real cartridge image and runs it.
Download it from Preview → ROM.

## The assembler
Labels (`name:`, local `.name`), `NAME = value`, `.org .byte .word .asciiz .res .align .include .incbin`,
`.row "..1221.."` (8 rows make a tile) and `.font 32, 95`.

## Limits
- The builder writes the cartridge header and checksums. Leave `$0104-$014F` empty.
- `"gbc"` in rom.json builds a colour game, `"gb"` a classic one.
- 32 KB, no bank switching yet.
- Real hardware also checks a logo in the header: run `rgbfix -v` on the downloaded file first.
