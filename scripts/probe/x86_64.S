/*
 * The filter probe's code on x86_64, the source of PROBE_CODE.x86_64
 * (src/domain/sandbox_filter_probe_code.ts). scripts/check-probe-code.ts assembles it with GNU
 * binutils and requires the shipped bytes to equal what it gives: that proves the bytes are this
 * source, not that the source does what is meant, which the live filter test shows.
 *
 * FPROG and TABLE are where the sock_fprog and the call table sit, counted from the code's first
 * byte; COUNT is the number of calls. The check runs, with each set it compares:
 *
 * assemble: as --64 --defsym FPROG={fprog} --defsym TABLE={table} --defsym COUNT={count}
 */
        .intel_syntax noprefix
        .text
        .globl _start
_start:
        mov eax, 157            /* prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) */
        mov edi, 38
        mov esi, 1
        xor edx, edx
        xor r10d, r10d
        xor r8d, r8d
        syscall
        mov eax, 157            /* prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &fprog) */
        mov edi, 22
        mov esi, 2
        lea rdx, [rip + fprog]
        syscall
        test rax, rax
        jne fail
        lea rbx, [rip + table]
        mov r12d, COUNT
        sub rsp, 16
loop:
        mov rax, [rbx]          /* r = syscall(nr, arg0, arg1, 0, 0, 0) */
        mov rdi, [rbx + 8]
        mov rsi, [rbx + 16]
        xor edx, edx
        xor r10d, r10d
        xor r8d, r8d
        xor r9d, r9d
        syscall
        neg eax                 /* byte = ((-r) & 0x3f) + '0' */
        and eax, 0x3f
        add eax, 0x30
        mov [rsp], al
        mov eax, 1              /* write(1, &byte, 1) */
        mov edi, 1
        mov rsi, rsp
        mov edx, 1
        syscall
        add rbx, 24
        dec r12d
        jne loop
        mov eax, 231            /* exit_group(0) */
        xor edi, edi
        syscall
fail:
        mov eax, 231            /* exit_group(2) */
        mov edi, 2
        syscall
        .org FPROG
fprog:
        .org TABLE
table:
