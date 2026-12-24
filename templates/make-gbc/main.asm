; Gem Grab - your own Game Boy (Color) game in SM83 assembly. Change anything and the ROM rebuilds.
; D-pad: move and grab the gem. rom.json: "gbc" for colour, "gb" for the original Game Boy.

LY   = $FF44
LCDC = $FF40
; work RAM
PX = $C000
PY = $C001
GX = $C002
GY = $C003
SCORE = $C004          ; two decimal digits: tens, ones
SEED = $C006

.org $0150
main:
    di
    ld sp,$FFFE
    call vblank
    xor a
    ldh [LCDC],a            ; screen off while video memory is loaded

    ld hl,shapes            ; tiles 1 and 2: the player and the gem
    ld de,$8010
    ld bc,shapes_end-shapes
    call copy
    ld hl,font              ; the font, placed so that tile number = ASCII code
    ld de,$8200
    ld bc,font_end-font
    call copy

    ld hl,$9800             ; clear the background to spaces
    ld bc,$0400
clear_bg:
    ld a,32
    ld [hl+],a
    dec bc
    ld a,b
    or c
    jr nz,clear_bg

    ld hl,title
    ld de,$9800+32+6
    call text
    ld hl,label
    ld de,$9800+32*17+1
    call text

    ld hl,$FE00             ; hide every sprite
    ld b,160
clear_oam:
    xor a
    ld [hl+],a
    dec b
    jr nz,clear_oam

    ; colours (Game Boy Color), and shades for the original Game Boy
    ld a,$80
    ldh [$FF68],a
    ld hl,bg_colors
    ld b,8
bg_pal:
    ld a,[hl+]
    ldh [$FF69],a
    dec b
    jr nz,bg_pal
    ld a,$80
    ldh [$FF6A],a
    ld hl,sprite_colors
    ld b,16
obj_pal:
    ld a,[hl+]
    ldh [$FF6B],a
    dec b
    jr nz,obj_pal
    ld a,$E4
    ldh [$FF47],a
    ldh [$FF48],a
    ldh [$FF49],a

    ld a,76
    ld [PX],a
    ld a,100
    ld [PY],a
    ld a,40
    ld [GX],a
    ld a,50
    ld [GY],a
    xor a
    ld [SCORE],a
    ld [SCORE+1],a
    ld a,$5B
    ld [SEED],a
    ld a,$93
    ldh [LCDC],a            ; screen, background and sprites on

loop:
    call vblank
    ; draw: two sprites (y+16, x+8, tile, palette) and the score
    ld hl,$FE00
    ld a,[PY]
    add a,16
    ld [hl+],a
    ld a,[PX]
    add a,8
    ld [hl+],a
    ld a,1
    ld [hl+],a
    xor a
    ld [hl+],a
    ld a,[GY]
    add a,16
    ld [hl+],a
    ld a,[GX]
    add a,8
    ld [hl+],a
    ld a,2
    ld [hl+],a
    ld a,1
    ld [hl+],a
    ld a,[SCORE]
    add a,48
    ld [$9800+32*17+8],a
    ld a,[SCORE+1]
    add a,48
    ld [$9800+32*17+9],a

    ld a,$20                ; choose the D-pad, read it (pressed = 1)
    ldh [$FF00],a
    ldh a,[$FF00]
    ldh a,[$FF00]
    cpl
    and $0F
    ld b,a
    ld a,[SEED]             ; stir the random number with every frame
    add a,b
    add a,13
    ld [SEED],a

    ld a,[PX]
    bit 0,b
    jr z,not_right
    cp 152
    jr z,not_right
    inc a
not_right:
    bit 1,b
    jr z,not_left
    or a
    jr z,not_left
    dec a
not_left:
    ld [PX],a
    ld a,[PY]
    bit 2,b
    jr z,not_up
    cp 10
    jr z,not_up
    dec a
not_up:
    bit 3,b
    jr z,not_down
    cp 128
    jr z,not_down
    inc a
not_down:
    ld [PY],a

    ; touching the gem? (both distances under 7 pixels)
    ld a,[PX]
    ld b,a
    ld a,[GX]
    sub b
    add a,6
    cp 13
    jr nc,loop_again
    ld a,[PY]
    ld b,a
    ld a,[GY]
    sub b
    add a,6
    cp 13
    jr nc,loop_again

    ld a,[SCORE+1]          ; score + 1, in decimal
    inc a
    cp 10
    jr nz,ones_ok
    ld a,[SCORE]
    inc a
    cp 10
    jr nz,tens_ok
    xor a
tens_ok:
    ld [SCORE],a
    xor a
ones_ok:
    ld [SCORE+1],a
    ldh a,[$FF04]           ; the divider register is a handy source of randomness
    ld b,a
    ld a,[SEED]
    xor b
    and $7F
    add a,16
    ld [GX],a
    ld a,[SEED]
    add a,b
    swap a
    and $5F
    add a,20
    ld [GY],a
loop_again:
    jp loop

vblank:                     ; wait for the start of the next screen refresh
    ldh a,[LY]
    cp 144
    jr z,vblank
vblank_wait:
    ldh a,[LY]
    cp 144
    jr nz,vblank_wait
    ret
copy:                       ; bc bytes from hl to de
    ld a,[hl+]
    ld [de],a
    inc de
    dec bc
    ld a,b
    or c
    jr nz,copy
    ret
text:                       ; zero-terminated string from hl to de
    ld a,[hl+]
    or a
    ret z
    ld [de],a
    inc de
    jr text

title:
    .asciiz "GEM GRAB"
label:
    .asciiz "SCORE"
bg_colors:                  ; four 15-bit colours: background ... text
    .word $28A2, $5294, $2D6B, $7FFF
sprite_colors:              ; palette 0: player, palette 1: gem
    .word 0, $7FE0, $03FF, $7FFF
    .word 0, $3C1F, $7C1F, $7FFF

shapes:                     ; 8x8 tiles; . is see-through, 1-3 are colours
    .row "...33..."
    .row "..3113.."
    .row "..3113.."
    .row ".311113."
    .row "31111113"
    .row "31233213"
    .row "33.22.33"
    .row "...22..."

    .row "........"
    .row "...11..."
    .row "..1331.."
    .row ".132331."
    .row ".123321."
    .row "..1221.."
    .row "...11..."
    .row "........"
shapes_end:
font:
    .font 32, 95
font_end:
