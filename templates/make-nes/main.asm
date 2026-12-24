; Coin Dash - your own NES game in 6502 assembly. Change anything and the ROM rebuilds.
; D-pad: move and collect the coin.

px = $00
py = $01
cx = $02
cy = $03
pad = $04
seed = $05
ones = $06
tens = $07
oam = $0200

.org $C000
reset:
    sei
    cld
    ldx #$40
    stx $4017            ; no APU frame interrupts
    ldx #$FF
    txs
    inx
    stx $2000            ; no NMI yet
    stx $2001            ; screen off
    stx $4010
    bit $2002
wait1:
    bit $2002
    bpl wait1
clear:
    lda #0
    sta $0000,x
    sta $0300,x
    lda #$FF
    sta oam,x            ; sprites off screen
    inx
    bne clear
wait2:
    bit $2002
    bpl wait2

    lda #$3F             ; palettes
    sta $2006
    lda #$00
    sta $2006
    ldx #0
palette:
    lda colors,x
    sta $2007
    inx
    cpx #32
    bne palette

    lda #$20             ; clear the first screen
    sta $2006
    lda #$00
    sta $2006
    ldx #4
    ldy #0
    lda #32
blank:
    sta $2007
    iny
    bne blank
    dex
    bne blank

    lda #$20             ; title
    sta $2006
    lda #$8B
    sta $2006
    ldx #0
title_loop:
    lda title,x
    beq title_done
    sta $2007
    inx
    bne title_loop
title_done:
    lda #$23             ; "SCORE"
    sta $2006
    lda #$23
    sta $2006
    ldx #0
score_loop:
    lda score_text,x
    beq score_done
    sta $2007
    inx
    bne score_loop
score_done:
    lda #$23             ; the attribute table: palette 0 everywhere
    sta $2006
    lda #$C0
    sta $2006
    ldx #64
    lda #0
attr:
    sta $2007
    dex
    bne attr

    lda #120
    sta px
    lda #160
    sta py
    lda #64
    sta cx
    lda #80
    sta cy
    lda #$A7
    sta seed
    lda #$80
    sta $2000            ; NMI on
    lda #$1E
    sta $2001            ; background and sprites on

forever:
    jmp forever

nmi:
    lda #0
    sta $2003
    lda #>oam
    sta $4014            ; copy the sprites to the picture chip
    lda #$23             ; the score digits
    sta $2006
    lda #$2A
    sta $2006
    lda tens
    clc
    adc #48
    sta $2007
    lda ones
    clc
    adc #48
    sta $2007
    lda #0
    sta $2005
    sta $2005

    lda #1               ; read controller 1 into "pad": A B Select Start Up Down Left Right
    sta $4016
    lda #0
    sta $4016
    ldx #8
read:
    lda $4016
    lsr
    rol pad
    dex
    bne read

    inc seed
    lda pad
    and #$01
    beq no_right
    inc px
no_right:
    lda pad
    and #$02
    beq no_left
    dec px
no_left:
    lda pad
    and #$04
    beq no_down
    inc py
no_down:
    lda pad
    and #$08
    beq no_up
    dec py
no_up:

    lda px               ; touching the coin?
    sec
    sbc cx
    clc
    adc #6
    cmp #13
    bcs sprites
    lda py
    sec
    sbc cy
    clc
    adc #6
    cmp #13
    bcs sprites
    inc ones
    lda ones
    cmp #10
    bne new_coin
    lda #0
    sta ones
    inc tens
    lda tens
    cmp #10
    bne new_coin
    lda #0
    sta tens
new_coin:
    lda seed
    asl
    eor px
    and #$7F
    clc
    adc #56
    sta cx
    lda seed
    eor py
    and #$7F
    clc
    adc #48
    sta cy

sprites:                 ; y, tile, attributes, x
    lda py
    sta oam
    lda #1
    sta oam+1
    lda #0
    sta oam+2
    lda px
    sta oam+3
    lda cy
    sta oam+4
    lda #2
    sta oam+5
    lda #1
    sta oam+6
    lda cx
    sta oam+7
irq:
    rti

title:
    .asciiz "COIN DASH"
score_text:
    .asciiz "SCORE"
colors:
    .byte $0F,$30,$10,$00,  $0F,$30,$10,$00,  $0F,$30,$10,$00,  $0F,$30,$10,$00
    .byte $0F,$2C,$16,$30,  $0F,$28,$17,$30,  $0F,$2A,$1A,$30,  $0F,$24,$14,$30

.org $FFFA
.word nmi, reset, irq

; ---- graphics ----
.segment chr
.org 1*16
    .row "...33..."     ; tile 1: the runner
    .row "..3113.."
    .row "..3113.."
    .row ".311113."
    .row "31111113"
    .row "31233213"
    .row "33.22.33"
    .row "...22..."

    .row "..1111.."     ; tile 2: the coin
    .row ".133331."
    .row "13311331"
    .row "13311331"
    .row "13311331"
    .row "13311331"
    .row ".133331."
    .row "..1111.."
.org 32*16
    .font 32, 95        ; letters at their ASCII numbers
