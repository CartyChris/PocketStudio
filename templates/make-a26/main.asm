; Block Hunt - your own Atari 2600 game in 6502 assembly. Change anything and the ROM rebuilds.
; Joystick: move the blue hunter onto the gold block. Each catch adds a mark at the top.

VSYNC = $00
VBLANK = $01
WSYNC = $02
NUSIZ0 = $04
COLUP0 = $06
COLUP1 = $07
COLUPF = $08
COLUBK = $09
PF0 = $0D
PF1 = $0E
PF2 = $0F
RESP0 = $10
GRP0 = $1B
GRP1 = $1C
HMP0 = $20
HMOVE = $2A
SWCHA = $0280
INTIM = $0284
TIM64T = $0296

px = $80
py = $81
tx = $82
ty = $83
score = $84
seed = $85
line = $86

.org $F000
reset:
    sei
    cld
    ldx #$FF
    txs
    lda #0
clear:
    sta $00,x
    dex
    bne clear
    lda #70
    sta px
    lda #100
    sta py
    lda #30
    sta tx
    lda #40
    sta ty
    lda #$5A
    sta seed

frame:
    lda #2
    sta VSYNC
    sta WSYNC
    sta WSYNC
    sta WSYNC
    lda #0
    sta VSYNC
    lda #43              ; time the blank area with the timer
    sta TIM64T

    ; joystick (0 = pushed)
    lda SWCHA
    asl                  ; right
    bcs no_right
    ldx px
    cpx #150
    bcs no_right
    inc px
no_right:
    asl                  ; left
    bcs no_left
    ldx px
    cpx #2
    bcc no_left
    dec px
no_left:
    asl                  ; down
    bcs no_down
    ldx py
    cpx #16
    bcc no_down
    dec py
no_down:
    asl                  ; up
    bcs no_up
    ldx py
    cpx #170
    bcs no_up
    inc py
no_up:
    inc seed

    lda px               ; caught the block?
    sec
    sbc tx
    clc
    adc #7
    cmp #15
    bcs no_catch
    lda py
    sec
    sbc ty
    clc
    adc #7
    cmp #15
    bcs no_catch
    inc score
    lda seed
    asl
    eor px
    and #$7F
    clc
    adc #12
    sta tx
    lda seed
    eor py
    and #$7F
    clc
    adc #24
    sta ty
no_catch:

    lda px
    ldx #0
    jsr position
    lda tx
    ldx #1
    jsr position
    sta WSYNC
    sta HMOVE

    lda #$9A
    sta COLUP0
    lda #$1E
    sta COLUP1
    lda #$0E
    sta COLUPF

wait_blank:
    lda INTIM
    bne wait_blank
    sta WSYNC
    sta VBLANK           ; picture on (A = 0)

    lda #192
    sta line
kernel:
    sta WSYNC
    ldx #$82             ; sky colour
    lda line
    cmp #184
    bcc no_marks
    ldx #$80
    lda score            ; one playfield block per catch, up to 8
    and #7
    tay
    lda marks,y
    sta PF1
    jmp colour
no_marks:
    lda #0
    sta PF1
colour:
    stx COLUBK
    lda line             ; is the hunter on this line?
    sec
    sbc py
    cmp #8
    bcs blank0
    tay
    lda hunter,y
    jmp set0
blank0:
    lda #0
set0:
    sta GRP0
    lda line
    sec
    sbc ty
    cmp #8
    bcs blank1
    lda #$7E
    jmp set1
blank1:
    lda #0
set1:
    sta GRP1
    dec line
    bne kernel

    lda #2
    sta WSYNC
    sta VBLANK
    lda #0
    sta GRP0
    sta GRP1
    sta PF1
    ldx #30
overscan:
    sta WSYNC
    dex
    bne overscan
    jmp frame

; Put object X (0 = player 0, 1 = player 1) at horizontal position A.
position:
    sta WSYNC
    sec
divide:
    sbc #15
    bcs divide
    eor #7
    asl
    asl
    asl
    asl
    sta HMP0,x
    sta RESP0,x
    rts

hunter:
    .byte %01000010, %00100100, %00111100, %11111111, %11011011, %01111110, %00111100, %00011000
marks:
    .byte 0, %10000000, %11000000, %11100000, %11110000, %11111000, %11111100, %11111110

.org $FFFC
.word reset, reset
