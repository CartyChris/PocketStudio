@ Nintendo DS ARM9 start-up (the builder writes the .nds header around it).
    .section .crt0, "ax"
    .arm
    .global _start
_start:
    mov     r0, #0x04000000
    str     r0, [r0, #0x208]    @ interrupts off
    mov     r0, #0x12
    msr     cpsr_c, r0
    ldr     sp, =0x023EF800
    mov     r0, #0x1F
    msr     cpsr_c, r0
    ldr     sp, =0x023EF000
    ldr     r1, =__bss_start
    ldr     r2, =__bss_end
    mov     r3, #0
2:  cmp     r1, r2
    strlo   r3, [r1], #4
    blo     2b
    mov     r0, #0
    mov     r1, #0
    bl      main
3:  b       3b
    .ltorg
