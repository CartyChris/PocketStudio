---
id: sms-gg
title: Master System and Game Gear
kind: system
when: you write, debug or mod a Master System or Game Gear game
tags: sms, master system, game gear, z80, vdp, psg, assembly, sega
systems: sms, gg
---
Z80 at 3.58 MHz, 8 KB RAM at $C000. Two ways to build: C, best for anything bigger than a demo (the console compilers (see `c-consoles`), started from an example game: `examples.list` {"system":"sms"}), or our own assembler, described here. Assembler: Z80 assembly, 32 KB ROM without paging. `rom.json` system `sms` or `gg`. Start at `.org 0` with `di`, `im 1`, `jp main`; $7FF0-$7FFF belongs to the header.

## Screen
- Master System 256x192, 59.9 frames per second. Game Gear shows the middle 160x144: x 48 to 207, y 24 to 167. Keep everything inside it.
- Tiles 8x8 at 4 bits, 32 bytes each, up to 448 in 16 KB of video RAM.
- Name table 32x28 at $3800, 2 bytes per cell: tile (9 bits), bit 9 flip x, 10 flip y, 11 sprite palette, 12 in front of sprites.
- 64 sprites 8x8 or 8x16, 8 per line. Table $3F00: 64 y values, then from $3F80 pairs of x and tile. y = 208 ends the list. The picture shows a sprite at y+1.
- Two palettes of 16: one byte per colour `%00BBGGRR` on Master System; two bytes `GGGGRRRR 0000BBBB` on Game Gear.

## Ports
| Port | Use |
|---|---|
| $BE | video data |
| $BF | video control: write low byte, then high byte + command ($40 write video RAM, $C0 write colours, $80 + n register n); read = status, bit 7 is the blank |
| $7E | current line |
| $7F | sound chip |
| $DC | pad 1, 0 = pressed: bit 0 up, 1 down, 2 left, 3 right, 4 button 1, 5 button 2 |
| $00 | Game Gear only, bit 7 Start |

Pause on Master System is an interrupt (NMI, address $0066), not a button bit.

## Registers of the video chip
0: $04 normal, bit 4 line interrupt. 1: $80 off, $C0 screen on, +$20 frame interrupt, +$02 tall sprites. 2: $FF name table $3800. 5: $FF sprite table $3F00. 6: $FB sprite tiles from $0000, $FF from $2000. 7: border colour. 8: scroll x, 9: scroll y.

## Set a video address, place many sprites
```
; build: sms
SPRITES = $C100             ; 64 y values, then 64 pairs of x and tile
vram:                       ; hl = address, write mode
    ld a,l
    out ($BF),a
    ld a,h
    or $40
    out ($BF),a
    ret
sprites:                    ; copy the table; call right after the blank begins
    ld hl,$3F00
    call vram
    ld hl,SPRITES
    ld b,64
    ld c,$BE
    otir
    ld hl,$3F80
    call vram
    ld hl,SPRITES+64
    ld b,128
    ld c,$BE
    otir
    ret
```

## Buttons with "just pressed"
```
; build: gg
HELD = $C010
HIT = $C011
read_pad:
    in a,($DC)
    cpl
    and $3F
    ld b,a
    ld a,(HELD)
    xor b
    and b
    ld (HIT),a
    ld a,b
    ld (HELD),a
    ret
```

## Sound (SN76489)
Three squares and noise on port $7F. Pitch = 3579545 / (32 x Hz). First byte `1cc0llll` (channel, low 4 bits), second `00hhhhhh`. Volume `1cc1vvvv`, 0 is loud, 15 is off.
```
; build: sms
beep:                       ; channel 0, 440 Hz (254 = $FE), full volume
    ld a,$8E
    out ($7F),a
    ld a,$0F
    out ($7F),a
    ld a,$90
    out ($7F),a
    ret
quiet:                      ; silence all four; do this at start-up too
    ld a,$9F
    out ($7F),a
    ld a,$BF
    out ($7F),a
    ld a,$DF
    out ($7F),a
    ld a,$FF
    out ($7F),a
    ret
```

## Budget
59,736 cycles per frame, 228 per line. The blank is 70 lines, about 15,900 cycles: `otir` moves one byte in 21, so 700 bytes fit. During the picture leave at least 26 cycles between data writes. `ld a,(nn)` 13, `ld a,(hl)` 7, `call` 17, `ret` 10.

## Five common bugs
| On screen | Cause |
|---|---|
| Loud tone from power-on | sound chip not silenced |
| Sprites end too early | a sprite with y = 208 hides all after it |
| Tiles with stray lines | data written too fast during the picture |
| Nothing visible on Game Gear | drawn outside the middle 160x144, or one-byte colours |
| Game freezes with interrupts on | status port not read in the interrupt routine |
