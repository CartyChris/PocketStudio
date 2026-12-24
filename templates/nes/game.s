; Color Lab: a tiny NES homebrew written for PocketStudio (mapper 0, 16 KB PRG + 8 KB CHR).
; Text is stored as plain ASCII and the font tiles sit at their ASCII codes, so the
; strings below are visible to ROM tools and easy to mod. D-pad moves the star, A cycles the background.
; Zero page: $10 star x, $11 star y, $12 colour index, $13 buttons, $14 previous buttons.
.org $C000
TITLE:    .asciiz "POCKETFORGE NES"
LINE1:    .asciiz "PRESS A TO CHANGE COLOR"
LINE2:    .asciiz "D-PAD MOVES THE STAR"
PALTAG:   .ascii "PALETTE:"
PALDATA:  .byte $0F,$30,$21,$11, $0F,$30,$21,$11, $0F,$30,$21,$11, $0F,$30,$21,$11
          .byte $0F,$28,$16,$30, $0F,$28,$16,$30, $0F,$28,$16,$30, $0F,$28,$16,$30
BGTAG:    .ascii "BGCOLORS:"
BGCOLORS: .byte $0F,$01,$09,$14

RESET:    sei
          cld
          ldx #$40
          stx $4017
          ldx #$FF
          txs
          inx
          stx $2000
          stx $2001
          stx $4010
vb1:      bit $2002
          bpl vb1
          lda #$FF
          ldx #0
clroam:   sta $0200,x
          inx
          bne clroam
vb2:      bit $2002
          bpl vb2
          lda $2002
          lda #$3F
          sta $2006
          lda #$00
          sta $2006
          ldx #0
pal:      lda PALDATA,x
          sta $2007
          inx
          cpx #32
          bne pal
          lda #$20
          sta $2006
          lda #$00
          sta $2006
          ldy #4
          ldx #0
          lda #$20
clrnt:    sta $2007
          inx
          bne clrnt
          dey
          bne clrnt
          lda #$23
          sta $2006
          lda #$C0
          sta $2006
          ldx #64
          lda #0
attr:     sta $2007
          dex
          bne attr
          lda #$21          ; row 8, column 8
          sta $2006
          lda #$08
          sta $2006
          ldx #0
t1:       lda TITLE,x
          beq t1d
          sta $2007
          inx
          jmp t1
t1d:      lda #$21          ; row 14, column 4
          sta $2006
          lda #$C4
          sta $2006
          ldx #0
t2:       lda LINE1,x
          beq t2d
          sta $2007
          inx
          jmp t2
t2d:      lda #$22          ; row 17, column 6
          sta $2006
          lda #$26
          sta $2006
          ldx #0
t3:       lda LINE2,x
          beq t3d
          sta $2007
          inx
          jmp t3
t3d:      lda #120
          sta $10
          lda #160
          sta $11
          lda #0
          sta $12
          sta $14
          sta $2005
          sta $2005
          lda #%10000000
          sta $2000
          lda #%00011110
          sta $2001
forever:  jmp forever

NMI:      pha
          txa
          pha
          lda #1
          sta $4016
          lda #0
          sta $4016
          ldx #8
rd:       lda $4016
          lsr a
          rol $13
          dex
          bne rd
          lda $13
          and #%00000001
          beq nr
          inc $10
nr:       lda $13
          and #%00000010
          beq nl
          dec $10
nl:       lda $13
          and #%00000100
          beq nd
          inc $11
nd:       lda $13
          and #%00001000
          beq nu
          dec $11
nu:       lda $13
          and #%10000000
          beq noa
          lda $14
          and #%10000000
          bne noa
          inc $12
          lda $12
          and #3
          sta $12
          tax
          lda #$3F
          sta $2006
          lda #$00
          sta $2006
          lda BGCOLORS,x
          sta $2007
noa:      lda $13
          sta $14
          lda $11
          sta $0200
          lda #$02
          sta $0201
          lda #0
          sta $0202
          lda $10
          sta $0203
          lda #0
          sta $2003
          lda #2
          sta $4014
          lda #0
          sta $2005
          sta $2005
          lda #%10000000
          sta $2000
          pla
          tax
          pla
IRQ:      rti
          .pad $FFFA
          .word NMI, RESET, IRQ
