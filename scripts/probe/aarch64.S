/*
 * The filter probe's code on aarch64, the source of PROBE_CODE.aarch64
 * (src/domain/sandbox_filter_probe_code.ts). scripts/check-probe-code.ts assembles it with GNU
 * binutils and requires the shipped bytes to equal what it gives: that proves the bytes are this
 * source, not that the source does what is meant, which the live filter test shows.
 *
 * FPROG and TABLE are where the sock_fprog and the call table sit, counted from the code's first
 * byte; COUNT is the number of calls. Every constant is an explicit movz. The check runs, with each
 * set it compares:
 *
 * assemble: as --defsym FPROG={fprog} --defsym TABLE={table} --defsym COUNT={count}
 */
        .text
        .globl _start
_start:
        movz x8, #167           /* prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) */
        movz x0, #38
        movz x1, #1
        movz x2, #0
        movz x3, #0
        movz x4, #0
        svc #0
        movz x8, #167           /* prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &fprog) */
        movz x0, #22
        movz x1, #2
        adr x2, fprog
        svc #0
        cbnz x0, fail
        adr x19, table
        movz x20, #COUNT
        sub sp, sp, #16
loop:
        ldr x8, [x19]           /* r = syscall(nr, arg0, arg1, 0, 0, 0) */
        ldr x0, [x19, #8]
        ldr x1, [x19, #16]
        movz x2, #0
        movz x3, #0
        movz x4, #0
        movz x5, #0
        svc #0
        neg w0, w0              /* byte = ((-r) & 0x3f) + '0' */
        and w0, w0, #0x3f
        add w0, w0, #0x30
        strb w0, [sp]
        movz x8, #64            /* write(1, &byte, 1) */
        movz x0, #1
        mov x1, sp
        movz x2, #1
        svc #0
        add x19, x19, #24
        subs x20, x20, #1
        b.ne loop
        movz x8, #94            /* exit_group(0) */
        movz x0, #0
        svc #0
fail:
        movz x8, #94            /* exit_group(2) */
        movz x0, #2
        svc #0
        .org FPROG
fprog:
        .org TABLE
table:
