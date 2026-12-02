import { assertEquals } from "@std/assert";
import { probeCalls, probeFilter } from "../../src/domain/sandbox_filter_probe.ts";
import { PROBE_CODE } from "../../src/domain/sandbox_filter_probe_code.ts";
import { probeElf } from "../../src/domain/sandbox_filter_probe_elf.ts";

/**
 * The filter probe as a static executable: its code as an assembler gives it, and its headers,
 * filter and table where the code and the kernel look for them. That it runs, and what it answers
 * under the CLI's profile, is the live test's (`sandbox_filter_probe_live_test.ts`).
 */

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

// That the code's bytes are its assembly source (`scripts/probe/`) is `check-probe-code.ts`'s,
// run in CI on each machine's own binutils.
for (const arch of ["x86_64", "aarch64"] as const) {
  Deno.test(`PROBE_CODE.${arch}: its code is as long as it says, whatever its parameters`, () => {
    const code = PROBE_CODE[arch];
    assertEquals(code.emit(0, 0, 1).length, code.length);
    assertEquals(code.emit(0x2000, 0x3006, 4095).length, code.length);
  });

  Deno.test(`probeElf(${arch}): a static executable of one read-and-execute segment`, () => {
    const elf = probeElf(arch, probeCalls(arch));
    const view = new DataView(elf.buffer);
    const u64 = (at: number) => Number(view.getBigUint64(at, true));
    assertEquals([...elf.subarray(0, 7)], [0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
    assertEquals([view.getUint16(16, true), view.getUint16(18, true)], [2, MACHINE[arch]]);
    assertEquals([u64(24), u64(32), view.getUint16(56, true)], [0x400078, 64, 1]);
    // PT_LOAD, R|X, the whole file at the base.
    const load = [view.getUint32(64, true), view.getUint32(68, true), u64(72), u64(80)];
    assertEquals(load, [1, 5, 0, 0x400000]);
    assertEquals([u64(96), u64(104)], [elf.length, elf.length]);
  });

  Deno.test(`probeElf(${arch}): its code, then the sock_fprog, the filter and the table`, () => {
    const calls = probeCalls(arch);
    const elf = probeElf(arch, calls);
    const view = new DataView(elf.buffer);
    const u64 = (at: number) => Number(view.getBigUint64(at, true));
    const code = PROBE_CODE[arch];
    const [fprog, filter] = [120 + Math.ceil(code.length / 8) * 8, probeFilter(calls)];
    const table = fprog + 16 + filter.length;
    const emitted = code.emit(fprog - 120, table - 120, calls.length);
    assertEquals(hex(elf.subarray(120, 120 + code.length)), hex(emitted));
    assertEquals([view.getUint16(fprog, true), u64(fprog + 8)], [
      filter.length / 8,
      0x400000 + fprog + 16,
    ]);
    assertEquals(hex(elf.subarray(fprog + 16, table)), hex(filter));
    const entries = calls.map((_, i) => [0, 8, 16].map((j) => u64(table + i * 24 + j)));
    assertEquals(entries, calls.map((c) => [c.nr, ...c.args]));
    assertEquals(elf.length, table + calls.length * 24);
  });
}

const MACHINE = { x86_64: 62, aarch64: 183 } as const;
