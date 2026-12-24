@ Cartridge header and start-up for the Game Boy Advance.
    .section .crt0, "ax"
    .arm
    .global _start
_start:
    b       start
    .fill   156, 1, 0           @ logo area: empty (emulators do not check it; real hardware does, see README)
    .fill   12, 1, 0            @ 0xA0 title, written by the builder
    .fill   4, 1, 0             @ 0xAC game code
    .fill   2, 1, 0             @ 0xB0 maker code
    .byte   0x96, 0x00, 0x00    @ fixed value, unit code, device type
    .fill   7, 1, 0
    .byte   0x00                @ 0xBC version
    .byte   0x00                @ 0xBD header checksum, written by the builder
    .byte   0x00, 0x00
start:
    mov     r0, #0x12           @ IRQ mode stack
    msr     cpsr_c, r0
    ldr     sp, =0x03007FA0
    mov     r0, #0x1F           @ system mode stack
    msr     cpsr_c, r0
    ldr     sp, =0x03007F00
    ldr     r0, =0x04000204     @ cartridge timing: 3/1 wait states and prefetch (the power-on default is far slower)
    ldr     r1, =0x4317
    strh    r1, [r0]
    ldr     r0, =__fast_lma     @ hot code runs from the console's 32-bit internal RAM
    ldr     r1, =__fast_start
    ldr     r2, =__fast_end
    bl      copy
    ldr     r0, =__data_lma     @ initialised data
    ldr     r1, =__data_start
    ldr     r2, =__data_end
    bl      copy
    ldr     r1, =__bss_start    @ clear zero-initialised data
    ldr     r2, =__bss_end
    mov     r3, #0
2:  cmp     r1, r2
    strlo   r3, [r1], #4
    blo     2b
    mov     r0, #0
    mov     r1, #0
    bl      main
3:  b       3b
copy:
    cmp     r1, r2
    ldrlo   r3, [r0], #4
    strlo   r3, [r1], #4
    blo     copy
    bx      lr
    .ltorg
    .asciz  "SRAM_V113"         @ tells emulators the cartridge has save RAM
    .balign 4
