import { assert, assertEquals } from "@std/assert";
import { fromFileUrl, join } from "@std/path";

/**
 * The boundary check and the size ratchet print what a branch may name - a path, a value of their
 * config - so every line goes through `printf` with a literal format, never `echo`: under bash's
 * `xpg_echo` an `echo` reads backslashes, and turns the escaped `\033` of a quoted name back into
 * ESC. A value as the format is the same fault. The sweep reads the two gates and every file they
 * source.
 */

const DIR = fromFileUrl(new URL("../../templates/core/specnaut/scripts/bash/", import.meta.url));
const GATES = ["boundary-check.sh", "size-ratchet.sh"];

/** The gates and every file they source beside themselves, followed through each sourced file. */
function swept(): string[] {
  const names = new Set(GATES);
  for (const name of names) {
    const text = Deno.readTextFileSync(join(DIR, name));
    for (const [, next] of text.matchAll(/(?:^|[\s{;&|])\. "[^\n]*?\/([\w.-]+\.sh)"/gm)) {
      names.add(next);
    }
  }
  return [...names];
}

/** What is wrong with one line of shell: an `echo`, or a `printf` whose format is not a literal. */
function fault(line: string): string | undefined {
  if (line.trimStart().startsWith("#")) return undefined;
  if (/\becho\b/.test(line)) return "echo";
  for (const m of line.matchAll(/\bprintf\s+(?:-v\s+\S+\s+)?(\S)/g)) {
    if (m[1] !== "'") return "a printf format that is not a single-quoted literal";
  }
}

Deno.test("the gates and every file they source print with printf and a literal format", () => {
  const files = swept();
  for (const name of ["_config.sh", "_config_utf8.sh", "_c_quoted.sh", "_size_exempt.sh"]) {
    assert(files.includes(name), `the sweep no longer reads ${name}`);
  }
  const faults: string[] = [];
  let printed = 0;
  for (const name of files) {
    Deno.readTextFileSync(join(DIR, name)).split("\n").forEach((line, i) => {
      const why = fault(line);
      if (why) faults.push(`${name}:${i + 1}: ${why}: ${line.trim()}`);
      if (/\bprintf\s/.test(line)) printed++;
    });
  }
  assert(printed > 40, `the sweep read only ${printed} printf lines`);
  assertEquals(faults, []);
});
