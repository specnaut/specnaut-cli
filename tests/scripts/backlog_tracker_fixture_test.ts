import { assert, assertEquals } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";

/**
 * The `gh` stand-in applies a command's `--jq` with the jq on PATH, as gh applies its built-in one.
 * jq 1.6, which some runners still ship, has no `-b`: the stub must answer under it, and a jq call
 * that fails must fail the stub rather than read as an empty answer, or every test built on it
 * would pass on nothing.
 */

const LIST = "gh issue list --repo acme/my-app --json number --jq '.[].number'";

/** A `jq` first on PATH: `refuse` names what it refuses, as jq 1.6 refuses `-b`. */
function jqThat(refuse: string): string {
  return `mkdir -p jq16 && real=$(command -v jq) && printf '%s\\n' '#!/usr/bin/env bash' ` +
    `'${refuse}' "exec '$real' \\"\\$@\\"" > jq16/jq && chmod +x jq16/jq && PATH="$PWD/jq16:$PATH" `;
}

Deno.test("the gh stand-in answers under a jq with no -b, as jq 1.6 is", async () => {
  const p = await project("github");
  try {
    const r = await p.sh(
      jqThat('for a; do [ "$a" != -b ] || { echo "Unknown arguments: -b" >&2; exit 2; }; done') +
        LIST,
    );
    assertEquals([r.code, r.stdout.replaceAll("\r\n", "\n")], [0, "5\n6\n"], r.stderr);
  } finally {
    await p.cleanup();
  }
});

Deno.test("the gh stand-in fails when its jq does", async () => {
  const p = await project("github");
  try {
    const r = await p.sh(jqThat("exit 5") + LIST);
    assert(r.code !== 0, `a failed --jq read as an answer: ${JSON.stringify(r.stdout)}`);
  } finally {
    await p.cleanup();
  }
});
