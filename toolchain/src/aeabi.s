@ EABI helpers the compiler calls for division (ARM7 has no divide instruction).
    .text
    .arm
    .global __aeabi_uidiv
    .global __aeabi_uidivmod
    .global __aeabi_idiv
    .global __aeabi_idivmod
__aeabi_uidiv:
__aeabi_uidivmod:
    @ r0 / r1 -> quotient r0, remainder r1
    cmp     r1, #0
    moveq   r0, #0
    bxeq    lr
    mov     r2, #0              @ quotient
    mov     r3, #1
1:  cmp     r1, r0
    bhs     2f
    tst     r1, #0x80000000
    bne     2f
    mov     r1, r1, lsl #1
    mov     r3, r3, lsl #1
    b       1b
2:  cmp     r0, r1
    subhs   r0, r0, r1
    orrhs   r2, r2, r3
    mov     r1, r1, lsr #1
    movs    r3, r3, lsr #1
    bne     2b
    mov     r1, r0
    mov     r0, r2
    bx      lr
__aeabi_idiv:
__aeabi_idivmod:
    push    {r4, r5, lr}
    eor     r4, r0, r1          @ sign of the quotient
    mov     r5, r0              @ sign of the remainder
    cmp     r0, #0
    rsblt   r0, r0, #0
    cmp     r1, #0
    rsblt   r1, r1, #0
    bl      __aeabi_uidivmod
    cmp     r4, #0
    rsblt   r0, r0, #0
    cmp     r5, #0
    rsblt   r1, r1, #0
    pop     {r4, r5, lr}
    bx      lr
    .global __aeabi_uldivmod
    .global __aeabi_ldivmod
__aeabi_uldivmod:
    push    {r11, lr}
    sub     sp, sp, #16
    add     r12, sp, #8
    str     r12, [sp]           @ fifth argument: where the remainder goes
    bl      __pk_udivmod64
    ldr     r2, [sp, #8]
    ldr     r3, [sp, #12]
    add     sp, sp, #16
    pop     {r11, lr}
    bx      lr
__aeabi_ldivmod:
    push    {r11, lr}
    sub     sp, sp, #16
    add     r12, sp, #8
    str     r12, [sp]
    bl      __pk_divmod64
    ldr     r2, [sp, #8]
    ldr     r3, [sp, #12]
    add     sp, sp, #16
    pop     {r11, lr}
    bx      lr
