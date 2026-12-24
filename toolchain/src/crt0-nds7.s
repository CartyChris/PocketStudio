@ The DS's second processor (ARM7) has nothing to do: idle.
    .section .crt0, "ax"
    .arm
    .global _start
_start:
    mov     r0, #0x04000000
    str     r0, [r0, #0x208]
1:  b       1b
