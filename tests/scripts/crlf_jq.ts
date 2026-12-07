import { assert } from "@std/assert";
import { join } from "@std/path";

/**
 * A native Windows jq.exe writes stdout in text mode, every \n as \r\n (cli#701). The tests that
 * prove a script survives it on every OS stand that jq in with what is here, its one home.
 */

/** Bash that copies stdin with a \r before every \n; a last line without one is left alone. */
export const TO_CRLF =
  `{ while IFS= read -r l; do printf '%s\\r\\n' "$l"; done; printf '%s' "$l"; }`;

async function bash(script: string): Promise<string> {
  const out = await new Deno.Command("bash", { args: ["-c", script], stdout: "piped" }).output();
  return new TextDecoder().decode(out.stdout);
}

/**
 * Writes `<dir>/jq`, which runs the jq on PATH and writes as jq.exe does, with that jq's exit
 * status. Where that jq already is jq.exe it adds nothing: doubled, the \r\n would be one no jq
 * writes. Each run that carries a program touches `<dir>/ran`, so a test can require that the
 * shim was reached: `common.sh`'s probe as it is sourced (`jq -n 1`) does not.
 */
export async function writeCrlfJq(dir: string): Promise<void> {
  const real = (await bash("command -v jq")).trim();
  assert(real, "jq is not on PATH");
  const native = (await bash(`'${real}' -n 1`)).endsWith("\r\n");
  const run = native ? `'${real}' "$@"` : `'${real}' "$@" | ${TO_CRLF}\nexit "\${PIPESTATUS[0]}"`;
  await Deno.writeTextFile(
    join(dir, "jq"),
    `#!/usr/bin/env bash\n[ "$*" = "-n 1" ] || : >>"$(dirname "$0")/ran"\n${run}\n`,
  );
  await Deno.chmod(join(dir, "jq"), 0o755);
}
