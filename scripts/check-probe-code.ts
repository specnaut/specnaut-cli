/**
 * The filter probe's shipped machine code (`PROBE_CODE`) checked against its assembly source
 * (`scripts/probe/<arch>.S`): the source assembled with GNU binutils, natively, with the command
 * its header names, for the parameter set the current profile gives (`probeParameters`) and two
 * synthetic ones, so each displacement is checked at more than one point. For each, the code's
 * `length` bytes must equal `emit`'s, and the bytes past them up to the `sock_fprog` must be zero:
 * the source holds no instruction the shipped code lacks. It proves the bytes are the source, not
 * that the source does what is meant; the live filter test shows that.
 *
 * CI runs it on each leg of sandbox-linux. It never skips: no assembler is a failure (exit 1).
 *
 *   deno run --allow-read --allow-write=/tmp --allow-run=as,objcopy scripts/check-probe-code.ts \
 *     --arch x86_64|aarch64
 *
 * On a host without that machine's binutils, run it in a container pinned by digest, the tree
 * mounted read-only, the assembler's files written to a scratch mount on `/tmp` (`<arch>` x86_64 or
 * aarch64, `<platform>` linux/amd64 or linux/arm64):
 *
 *   docker run --rm --platform <platform> -v "$PWD:/src:ro" -v "$(mktemp -d):/tmp" \
 *     -w /src denoland/deno:debian-2.9.8@sha256:a0d88a7fcbd44f062cba2748e19df67d30290ad12aa203c7c1e0b12462c483f0 sh -c 'apt-get update -qq &&
 *     apt-get install -y -qq binutils >/dev/null &&
 *     deno run --allow-read --allow-write=/tmp --allow-run=as,objcopy \
 *     scripts/check-probe-code.ts --arch <arch>'
 */

import { parseArgs } from "@std/cli/parse-args";
import { fromFileUrl } from "@std/path";
import { PROBE_CODE } from "../src/domain/sandbox_filter_probe_code.ts";
import { probeCalls } from "../src/domain/sandbox_filter_probe.ts";
import { type ProbeParameters, probeParameters } from "../src/domain/sandbox_filter_probe_elf.ts";
import type { FilterArch } from "../src/domain/sandbox_syscalls.ts";

const ARCHES: readonly FilterArch[] = ["x86_64", "aarch64"];

/** The parameter sets checked on `arch`: the profile's, then two that move every offset. */
function parameterSets(arch: FilterArch): ProbeParameters[] {
  const fprog = Math.ceil(PROBE_CODE[arch].length / 8) * 8;
  return [
    probeParameters(arch, probeCalls(arch)),
    { fprog, table: fprog + 24, count: 1 },
    { fprog: 0x2000, table: 0x3006, count: 4095 },
  ];
}

/**
 * The assembler's options `source`'s header names, its placeholders filled from `set`. The
 * command must be `as`, and only options follow it, each a flag or a `--defsym` value: a header
 * cannot make this check run another program, or write elsewhere than its own folder.
 */
function assembleFlags(source: string, set: ProbeParameters): string[] {
  const line = Deno.readTextFileSync(source).match(/^ \* assemble: (.+)$/m)?.[1];
  if (line === undefined) throw new Error(`${source} names no "assemble:" command`);
  const [program, ...flags] = line.replace("{fprog}", `${set.fprog}`)
    .replace("{table}", `${set.table}`).replace("{count}", `${set.count}`).split(/\s+/);
  const bad = flags.find((f, i) =>
    flags[i - 1] === "--defsym" ? !/^[A-Z]+=[0-9]+$/.test(f) : !/^--?[a-z0-9]+$/.test(f)
  );
  if (program !== "as" || bad !== undefined || flags.at(-1) === "--defsym") {
    throw new Error(`${source}'s "assemble:" command must be \`as\` and its options alone`);
  }
  return flags;
}

/** What `source` assembles to under `set`, its files made in `dir`; a failure is thrown. */
function assembled(source: string, set: ProbeParameters, dir: string): Uint8Array {
  const [object, binary] = [`${dir}/probe.o`, `${dir}/probe.bin`];
  ran("as", [...assembleFlags(source, set), "-o", object, source]);
  ran("objcopy", ["-O", "binary", "-j", ".text", object, binary]);
  return Deno.readFileSync(binary);
}

/** Runs `program` with `args`; one that fails is thrown, with what it said. */
function ran(program: string, args: string[]): void {
  const out = new Deno.Command(program, { args, stdout: "null", stderr: "piped" }).outputSync();
  if (!out.success) {
    throw new Error(`${program} failed: ${new TextDecoder().decode(out.stderr).trim()}`);
  }
}

/** Why `bytes` is not `arch`'s shipped code under `set`; `null` when it is. */
function mismatch(arch: FilterArch, set: ProbeParameters, bytes: Uint8Array): string | null {
  const { length } = PROBE_CODE[arch];
  const shipped = PROBE_CODE[arch].emit(set.fprog, set.table, set.count);
  const at = [...shipped].findIndex((b, i) => bytes[i] !== b);
  if (at >= 0) return `byte ${at} is ${hex(bytes[at])} in the source, ${hex(shipped[at])} shipped`;
  const tail = bytes.subarray(length, set.fprog);
  if (tail.length !== set.fprog - length || tail.some((b) => b !== 0)) {
    return `the source holds more than the shipped ${length} bytes before the sock_fprog`;
  }
  return null;
}

const hex = (b: number | undefined) => b === undefined ? "absent" : `0x${b.toString(16)}`;

function main(): number {
  const { arch } = parseArgs(Deno.args, { string: ["arch"] });
  if (!ARCHES.includes(arch as FilterArch)) {
    console.error("usage: check-probe-code.ts --arch x86_64|aarch64");
    return 2;
  }
  const source = fromFileUrl(new URL(`./probe/${arch}.S`, import.meta.url));
  const dir = Deno.makeTempDirSync({ dir: "/tmp", prefix: "probe-code-" });
  try {
    return checked(arch as FilterArch, source, dir);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}

/** 0 once every parameter set of `arch` assembles from `source` to the shipped code; else 1. */
function checked(arch: FilterArch, source: string, dir: string): number {
  for (const set of parameterSets(arch)) {
    const why = mismatch(arch, set, assembled(source, set, dir));
    const what = `${arch} at fprog ${set.fprog}, table ${set.table}, count ${set.count}`;
    if (why !== null) {
      console.error(`error: PROBE_CODE.${arch} is not its source, ${what}: ${why}`);
      return 1;
    }
    console.log(`ok: PROBE_CODE.${arch} is its source, ${what}`);
  }
  return 0;
}

try {
  Deno.exit(main());
} catch (err) {
  console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
  Deno.exit(1);
}
