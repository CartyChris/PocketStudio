---
id: gb
title: Game Boy and Game Boy Color
kind: system
when: you write, debug or mod a Game Boy or Game Boy Color game
tags: game boy, gbc, dmg, sm83, lcdc, oam, stat, assembly
systems: gb, gbc
---
SM83 CPU at 4.19 MHz (1.05 million machine cycles per second; Color can double it). Two ways to build: C, best for anything bigger than a demo (the console compilers (see `c-consoles`), started from an example game: `examples.list` {"system":"gbc"}), or our own assembler, described here. Assembler: SM83 assembly, 32 KB ROM without bank switching. `rom.json` system `gb` or `gbc`. Start with `main:` at `.org $0150`; $0104 to $014F belongs to the header.

## Screen
- 160x144, 59.73 frames per second, 154 lines, blank from line 144 to 153.
- Tiles 8x8 at 2 bits per pixel, 16 bytes each. 384 tiles in $8000-$97FF; Color has a second bank (VBK $FF4F).
- Background map 32x32 at $9800 (or $9C00), scroll SCY $FF42, SCX $FF43. Window map on top: WY $FF4A, WX $FF4B (x + 7).
- 40 sprites 8x8 or 8x16, 10 per line. OAM $FE00: y+16, x+8, tile, flags.
- Gray: 4 shades through BGP $FF47, OBP0 $FF48, OBP1 $FF49 ($E4 = normal order). Color: 8 background + 8 sprite palettes of 4, 15-bit little-endian, through $FF68/$FF69 and $FF6A/$FF6B.

## Registers
| Address | Name | Note |
|---|---|---|
| $FF40 | LCDC | bit 7 screen, 6 window map, 5 window, 4 tile area, 3 map, 2 tall sprites, 1 sprites, 0 background. $93 is a good start |
| $FF41 | STAT | low two bits: 0 and 1 safe for video RAM, 2 and 3 busy |
| $FF44 | LY | current line |
| $FF46 | DMA | copies 160 bytes from $XX00 to OAM; run it from HRAM |
| $FF00 | JOYP | write $20 for D-pad, $10 for buttons; 0 = pressed |
| $FF04 | DIV | free-running counter, handy for random seeds |
| $FF0F, $FFFF | IF, IE | interrupts: bit 0 vblank ($40), 1 stat, 2 timer, 4 joypad |

## Memory map
$0000-$7FFF ROM, $8000-$9FFF video RAM, $A000-$BFFF cartridge RAM (needs a mapper), $C000-$DFFF work RAM, $FE00-$FE9F OAM, $FF80-$FFFE fast RAM.

## Read all eight buttons
```
; build: gb
KEYS = $C010
HITS = $C011
read_pad:                   ; KEYS: Start Select B A Down Up Left Right (bit 7..0), 1 = held
    ld a,$20
    ldh [$FF00],a
    ldh a,[$FF00]
    ldh a,[$FF00]           ; read twice: the lines need time to settle
    cpl
    and $0F
    ld b,a
    ld a,$10
    ldh [$FF00],a
    ldh a,[$FF00]
    ldh a,[$FF00]
    ldh a,[$FF00]
    cpl
    and $0F
    swap a
    or b
    ld b,a
    ld a,[KEYS]
    xor b
    and b
    ld [HITS],a             ; went down in this frame
    ld a,b
    ld [KEYS],a
    ld a,$30
    ldh [$FF00],a
    ret
```

## Jump with a fraction byte
```
; build: gbc
Y_LO = $C020
Y_HI = $C021
V_LO = $C022
V_HI = $C023
GROUND = 120
jump:                       ; take-off speed -3.5 pixels per frame
    ld a,$80
    ld [V_LO],a
    ld a,$FC
    ld [V_HI],a
    ret
fall:                       ; call once per frame: speed += 0.25, y += speed
    ld a,[V_LO]
    add a,$40
    ld [V_LO],a
    ld a,[V_HI]
    adc a,0
    ld [V_HI],a
    ld a,[V_LO]
    ld b,a
    ld a,[Y_LO]
    add a,b
    ld [Y_LO],a
    ld a,[V_HI]
    ld b,a
    ld a,[Y_HI]
    adc a,b
    ld [Y_HI],a
    cp GROUND
    ret c
    ld a,GROUND
    ld [Y_HI],a
    xor a
    ld [Y_LO],a
    ld [V_LO],a
    ld [V_HI],a
    ret
```

## Sound
Turn on with NR52 $FF26 = $80, NR51 $FF25 = $FF, NR50 $FF24 = $77. Square 1 is $FF10-$FF14, square 2 $FF16-$FF19, wave $FF1A-$FF1E, noise $FF20-$FF23. Pitch value = 2048 - 131072 / Hz.
```
; build: gb
sound_on:
    ld a,$80
    ldh [$FF26],a
    ld a,$FF
    ldh [$FF25],a
    ld a,$77
    ldh [$FF24],a
    ret
blip:                       ; 880 Hz on square 2, fades out
    ld a,$80
    ldh [$FF16],a
    ld a,$F2
    ldh [$FF17],a
    ld a,$6B
    ldh [$FF18],a
    ld a,$87
    ldh [$FF19],a
    ret
```

## Budget
17,556 machine cycles per frame, 1140 of them in the blank: about 100 bytes of video RAM writes with a simple loop. `ld a,[hl+]` 2 cycles, `ld a,[nn]` 4, `call` 6, `ret` 4.

## Five common bugs
| On screen | Cause |
|---|---|
| Random missing or wrong tiles | writing video RAM while the screen draws; wait for LY = 144 or STAT mode 0 or 1 |
| Damage line or freeze when switching the screen off | LCDC bit 7 cleared outside the blank |
| Garbage sprites at start | OAM never cleared; fill $FE00-$FE9F with 0 |
| All white on Color, fine on gray | no colour palettes written |
| Sprite 8 or 16 pixels off | forgot y+16, x+8 |
