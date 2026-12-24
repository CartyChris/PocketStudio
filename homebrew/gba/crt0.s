@ GBA cartridge entry: branch over the header, set the stack, call main.
    .section .crt0, "ax"
    .arm
    .global _start
_start:
    b       start
    .fill   156, 1, 0           @ logo area (left empty: emulators with HLE BIOS do not check it)
    .ascii  "SPARKCATCHER"      @ 0xA0 title (12 bytes)
    .ascii  "PFSC"              @ 0xAC game code
    .ascii  "PF"                @ 0xB0 maker code
    .byte   0x96, 0x00, 0x00    @ fixed value, unit code, device type
    .fill   7, 1, 0             @ reserved
    .byte   0x00                @ 0xBC version
    .byte   0x00                @ 0xBD header checksum (fixed up by build.mjs)
    .byte   0x00, 0x00          @ reserved
start:
    mov     r0, #0x12           @ IRQ mode stack
    msr     cpsr_c, r0
    ldr     sp, =0x03007FA0
    mov     r0, #0x1F           @ system mode stack
    msr     cpsr_c, r0
    ldr     sp, =0x03007F00
    bl      main
1:  b       1b
    .ltorg
