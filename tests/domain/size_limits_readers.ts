/**
 * The two readers of `.specnaut/size-limits.yml` answering in one canonical form, for the tests
 * that hold them to one answer: `config_size_limits` in `_config.sh` and `readSizeLimits`.
 */

import { fromFileUrl } from "@std/path";
import type { SizeConfig } from "../../src/domain/size_limits.ts";

export const CONFIG_SH = fromFileUrl(
  new URL("../../templates/core/specnaut/scripts/bash/_config.sh", import.meta.url),
);

/** Every C0 byte and DEL worth a case: a NUL (awk cannot hold one), SOH, ESC and DEL. */
export const CONTROL_BYTES = ["\x00", "\x01", "\x1b", "\x7f"];
export const hex = (byte: string) => `0x${byte.charCodeAt(0).toString(16)}`;

/** The TypeScript answer, in the bash reader's canonical form. */
export function tsDump(config: SizeConfig): string {
  if (config.kind === "unreadable") return `unreadable: ${config.reason}\n`;
  const v = (n: number | null) => n === null ? "none" : String(n);
  const { units, exempt } = config.limits;
  return Object.entries(units).map(([u, l]) => `${u} ${v(l.target)} ${v(l.ceiling)} ${l.source}\n`)
    .join("") + exempt.map((g) => `exempt ${g}\n`).join("");
}

/** The bash answer for the config at `path`. */
export async function bashDump(path: string): Promise<string> {
  const script = '. "$1"; out="$(config_size_limits "$2")"; rc=$?; ' +
    'if [ "$rc" = 2 ]; then printf "unreadable: %s\\n" "$out"; ' +
    'elif [ "$rc" = 0 ]; then printf "%s\\n" "$out"; else echo "exit $rc"; fi';
  const { stdout, stderr } = await new Deno.Command("bash", {
    args: ["-c", script, "_", CONFIG_SH, path],
    stdout: "piped",
    stderr: "piped",
  }).output();
  return new TextDecoder().decode(stdout) + new TextDecoder().decode(stderr);
}

/** Runs `body` in a fresh temporary directory, removed whatever the outcome (cli#853). */
export async function inTempDir<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = await Deno.makeTempDir();
  try {
    return await body(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}
