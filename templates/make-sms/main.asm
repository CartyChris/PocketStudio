; Orb Chase - your own Master System game in Z80 assembly. Change anything and the ROM rebuilds.
; D-pad: move and catch the orb.

VDP_DATA = $BE
VDP_CTRL = $BF
PX = $C000
PY = $C001
OX = $C002
OY = $C003
SCORE = $C004
SEED = $C006

.org 0
    di
    im 1
    jp main

.org $0080
main:
    ld sp,$DFF0
    ld hl,registers
    ld b,22
    ld c,VDP_CTRL
    otir

    ld hl,$0000 | $4000     ; clear video memory
    call address
    ld bc,$4000
wipe:
    xor a
    out (VDP_DATA),a
    dec bc
    ld a,b
    or c
    jr nz,wipe

    ld hl,$C000             ; colours: background palette, then sprite palette
    call address
    ld hl,colors
    ld b,32
    ld c,VDP_DATA
    otir

    ld hl,$4020             ; tiles 1 and 2 (32 bytes each)
    call address
    ld hl,shapes
    ld bc,shapes_end-shapes
    call copy
    ld hl,$4000+32*32       ; the font: tile number = ASCII code
    call address
    ld hl,font
    ld bc,font_end-font
    call copy

    ld hl,$3800+$4000+64*1+22
    call address
    ld hl,title
    call text
    ld hl,$3800+$4000+64*22+2
    call address
    ld hl,label
    call text

    ld a,120
    ld (PX),a
    ld a,100
    ld (PY),a
    ld a,60
    ld (OX),a
    ld a,60
    ld (OY),a
    xor a
    ld (SCORE),a
    ld (SCORE+1),a

    ld a,$C0                ; screen on
    out (VDP_CTRL),a
    ld a,$81
    out (VDP_CTRL),a

loop:
    in a,(VDP_CTRL)         ; wait for the next screen refresh
    bit 7,a
    jr z,loop

    ld hl,$3F00+$4000       ; sprite heights, then 208 = end of list
    call address
    ld a,(PY)
    out (VDP_DATA),a
    ld a,(OY)
    out (VDP_DATA),a
    ld a,208
    out (VDP_DATA),a
    ld hl,$3F80+$4000       ; x position and tile for each
    call address
    ld a,(PX)
    out (VDP_DATA),a
    ld a,1
    out (VDP_DATA),a
    ld a,(OX)
    out (VDP_DATA),a
    ld a,2
    out (VDP_DATA),a

    ld hl,$3800+$4000+64*22+14
    call address
    ld a,(SCORE)
    call digit
    ld a,(SCORE+1)
    call digit

    in a,($DC)              ; controller 1: 0 = pressed
    cpl
    ld b,a
    ld hl,SEED
    inc (hl)
    bit 0,b
    jr z,no_up
    ld hl,PY
    dec (hl)
no_up:
    bit 1,b
    jr z,no_down
    ld hl,PY
    inc (hl)
no_down:
    bit 2,b
    jr z,no_left
    ld hl,PX
    dec (hl)
no_left:
    bit 3,b
    jr z,no_right
    ld hl,PX
    inc (hl)
no_right:

    ld a,(PX)               ; touching the orb?
    ld b,a
    ld a,(OX)
    sub b
    add a,6
    cp 13
    jp nc,loop
    ld a,(PY)
    ld b,a
    ld a,(OY)
    sub b
    add a,6
    cp 13
    jp nc,loop

    ld a,(SCORE+1)
    inc a
    cp 10
    jr nz,ones_ok
    ld a,(SCORE)
    inc a
    cp 10
    jr nz,tens_ok
    xor a
tens_ok:
    ld (SCORE),a
    xor a
ones_ok:
    ld (SCORE+1),a
    ld a,r
    ld b,a
    ld a,(SEED)
    xor b
    and $7F
    add a,48
    ld (OX),a
    ld a,(SEED)
    add a,b
    rlca
    rlca
    and $5F
    add a,32
    ld (OY),a
    jp loop

address:                    ; hl = video address, with the write bits already set
    ld a,l
    out (VDP_CTRL),a
    ld a,h
    out (VDP_CTRL),a
    ret
copy:
    ld a,(hl)
    out (VDP_DATA),a
    inc hl
    dec bc
    ld a,b
    or c
    jr nz,copy
    ret
text:                       ; each screen cell is two bytes: tile, then flags
    ld a,(hl)
    or a
    ret z
    out (VDP_DATA),a
    xor a
    out (VDP_DATA),a
    inc hl
    jr text
digit:
    add a,48
    out (VDP_DATA),a
    xor a
    out (VDP_DATA),a
    ret

registers:
    .byte $04,$80, $80,$81, $FF,$82, $FF,$83, $FF,$84, $FF,$85, $FB,$86, $00,$87, $00,$88, $00,$89, $FF,$8A
colors:                     ; 6-bit colours, %BBGGRR
    .byte $10,$3F,$2A,$15,0,0,0,0,0,0,0,0,0,0,0,0
    .byte $00,$3F,$0F,$03,$3C,0,0,0,0,0,0,0,0,0,0,0
title:
    .asciiz "ORB CHASE"
label:
    .asciiz "SCORE"
shapes:                     ; 8x8 tiles; . is see-through, 1-F are colours
    .row "...11..."
    .row "..1221.."
    .row "..1221.."
    .row ".122221."
    .row "12222221"
    .row "12311321"
    .row "11.33.11"
    .row "...33..."

    .row "..4444.."
    .row ".441144."
    .row "44122144"
    .row "41222214"
    .row "41222214"
    .row "44122144"
    .row ".441144."
    .row "..4444.."
shapes_end:
font:
    .font 32, 95
font_end:
