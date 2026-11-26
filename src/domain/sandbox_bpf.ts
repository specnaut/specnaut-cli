/**
 * Classic BPF as the kernel's syscall filters take it: the instructions both filters the CLI builds
 * use (bubblewrap's, `seccompFilter`, and the filter probe's own, `probeFilter`), their return
 * actions, and `struct sock_filter[]`'s encoding. One home, so the two filters cannot come to
 * disagree on an opcode or an action.
 *
 * Pure: bytes in, bytes out.
 */

/** `BPF_LD | BPF_W | BPF_ABS`: load the 32 bits at an offset of `struct seccomp_data`. */
export const LD_W_ABS = 0x20;
/** `BPF_JMP | BPF_JEQ | BPF_K`. */
export const JEQ_K = 0x15;
/** `BPF_JMP | BPF_JGE | BPF_K`. */
export const JGE_K = 0x35;
/** `BPF_JMP | BPF_JSET | BPF_K`. */
export const JSET_K = 0x45;
/** `BPF_RET | BPF_K`. */
export const RET_K = 0x06;

/** `SECCOMP_RET_*`: what a filter answers a call with. */
export const RET_KILL_PROCESS = 0x80000000;
export const RET_ERRNO = 0x00050000;
export const RET_TRACE = 0x7ff00000;
export const RET_ALLOW = 0x7fff0000;

export type Insn = { code: number; jt: number; jf: number; k: number };

export function insn(code: number, k: number): Insn {
  return { code, jt: 0, jf: 0, k };
}

/** A conditional jump is one byte: a longer one would wrap to another instruction. */
export function jump(offset: number): number {
  if (offset > 255) throw new Error("the syscall filter's jump is out of range");
  return offset;
}

/** `struct sock_filter[]` in the byte order of both architectures: little-endian. */
export function encode(program: readonly Insn[]): Uint8Array {
  const out = new Uint8Array(program.length * 8);
  const view = new DataView(out.buffer);
  program.forEach(({ code, jt, jf, k }, i) => {
    view.setUint16(i * 8, code, true);
    view.setUint8(i * 8 + 2, jt);
    view.setUint8(i * 8 + 3, jf);
    view.setUint32(i * 8 + 4, k >>> 0, true);
  });
  return out;
}
