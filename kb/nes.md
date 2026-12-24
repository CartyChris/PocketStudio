---
id: nes
title: NES and Famicom
kind: system
when: you write, debug or mod a NES game
tags: nes, famicom, 6502, ppu, chr, nametable, attribute, mapper, assembly
systems: nes
---
6502 family CPU at 1.79 MHz, 2 KB RAM. Two ways to build: C, best for anything bigger than a demo (the console compilers (see `c-consoles`), started from an example game: `examples.list` {"system":"nes"}), or our own assembler, described here. Assembler: 6502 assembly, 16 or 32 KB program + 8 KB graphics (mapper 0). `rom.json`: `{ "system": "nes", "mirroring": "vertical" }`. Code at `.org $C000` (or $8000 for 32 KB), vectors at $FFFA: nmi, reset, irq. Graphics go in `.segment chr`.

## Screen
- 256x240 (top and bottom 8 lines are often hidden), 60.1 frames per second, 262 lines.
- Tiles 8x8 at 2 bits, 16 bytes each; 256 for background and 256 for sprites.
- Name table 32x30 tiles at $2000, attributes at $23C0: one byte per 32x32 pixels, two bits per 16x16 block. Colour therefore changes only every 16 pixels.
- 4 background + 4 sprite palettes, 3 colours each plus one shared backdrop ($3F00). 54 usable colours. Never use $0D: some TVs lose sync.
- 64 sprites, 8 per line. OAM: y-1, tile, flags (bits 0-1 palette, 5 behind, 6 flip x, 7 flip y), x.

## Registers
| Address | Name | Use |
|---|---|---|
| $2000 | PPUCTRL | bit 7 NMI, 5 tall sprites, 4 background tiles at $1000, 3 sprite tiles at $1000, 2 step 32, 1-0 name table |
| $2001 | PPUMASK | $1E everything on, 0 off |
| $2002 | PPUSTATUS | bit 7 blank began, bit 6 sprite 0 hit; reading resets the address latch |
| $2005 | scroll | write x, then y |
| $2006, $2007 | address (high, low), data | only in the blank or with the screen off |
| $4014 | sprite DMA | write the page, e.g. #$02 for $0200; costs 513 cycles |
| $4016 | pad 1 | write 1, 0, then read 8 times: A B Select Start Up Down Left Right |

## Memory map
$0000-$00FF zero page (fast), $0100-$01FF stack, $0200-$02FF sprite copy by habit, $0300-$07FF free, $6000-$7FFF save RAM on some boards, $8000-$FFFF program.

## Frame shape that never glitches
Main loop: game logic, fill the sprite page, put video writes in a buffer, set `ready`, wait. NMI: sprite DMA, flush the buffer, reset scroll.
```
; build: nes
ready = $10
buf_len = $11
buf = $0300                 ; entries: high, low, value
.org $C100
nmi:
    pha
    txa
    pha
    lda ready
    beq nmi_done
    lda #0
    sta $2003
    lda #$02
    sta $4014
    ldx #0
flush:
    cpx buf_len
    beq flushed
    lda buf,x
    sta $2006
    lda buf+1,x
    sta $2006
    lda buf+2,x
    sta $2007
    inx
    inx
    inx
    bne flush
flushed:
    lda #0
    sta buf_len
    sta ready
    sta $2005               ; the scroll must be set after every $2006 write
    sta $2005
nmi_done:
    pla
    tax
    pla
irq:
    rti
wait_frame:                 ; call at the end of the main loop
    lda #1
    sta ready
wait_more:
    lda ready
    bne wait_more
    rts
```
Room in the blank: about 2270 cycles; minus 513 for sprites leaves space for some 40 to 60 single tile writes.

## Fixed point jump
```
; build: nes
ylo = $20
yhi = $21
vlo = $22
vhi = $23
GROUND = 184
.org $C100
jump:                       ; speed -4.0
    lda #0
    sta vlo
    lda #$FC
    sta vhi
    rts
fall:                       ; speed += 0.25 per frame, y += speed
    clc
    lda vlo
    adc #$40
    sta vlo
    lda vhi
    adc #0
    sta vhi
    clc
    lda ylo
    adc vlo
    sta ylo
    lda yhi
    adc vhi
    sta yhi
    cmp #GROUND
    bcc in_air
    lda #GROUND
    sta yhi
    lda #0
    sta ylo
    sta vlo
    sta vhi
in_air:
    rts
```

## Sound
$4015 = $0F switches on both squares, triangle and noise. Square 1: $4000 (duty, volume), $4001 (sweep, write $08), $4002 low, $4003 high. Period = 1789773 / (16 x Hz) - 1; the triangle uses 32 instead of 16.
```
; build: nes
.org $C100
blip:                       ; 880 Hz, short
    lda #$01
    sta $4015
    lda #$84
    sta $4000
    lda #$08
    sta $4001
    lda #$7E
    sta $4002
    lda #$08
    sta $4003
    rts
```

## Budget
29,780 cycles per frame, roughly 8,000 to 10,000 instructions. Zero page access 3 cycles, absolute 4, taken branch 3. No multiply: use tables.

## Five common bugs
| On screen | Cause |
|---|---|
| Whole picture jumps when the score changes | $2005 not written after $2006 |
| Garbage bands or flicker | video writes outside the blank |
| Sprite one line too low | y is stored as y-1 |
| Sprites in the top left corner | unused sprites left at 0; set y to $FF |
| Gray screen forever | wrong vectors, or no wait for two blanks after reset |
