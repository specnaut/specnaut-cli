import { assertEquals } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";
import { AFTER_ESCAPE } from "./secret_samples.ts";

/**
 * cli#877: a token right after a typed escape (`\n` as two characters, in a JSON string or an
 * escaped log line) is refused by the bash reader of `_secret_patterns.txt`, through the
 * `secret-scan.sh` every backlog write runs. The binary's reader is `credential_check_test.ts`'s;
 * the glued words that must still pass are in SURVIVORS, judged by `secret_scan_test.ts`.
 */
Deno.test("secret-scan.sh refuses every anchored token family right after a typed escape", async () => {
  const p = await project("local");
  try {
    for (const [i, [, text]] of AFTER_ESCAPE.entries()) await p.write(`s${i}`, text);
    const r = await p.sh(
      `for i in $(seq 0 ${AFTER_ESCAPE.length - 1}); do ` +
        `c=$(bash .specnaut/scripts/backlog/secret-scan.sh --no-clean "s$i" 2>&1 >/dev/null); ` +
        `r=$?; c=\${c#REFUSED }; echo "$r \${c%%[ :]*}"; done`,
    );
    assertEquals(
      r.stdout.trimEnd().split("\n"),
      AFTER_ESCAPE.map(() => "1 secret"),
      `${AFTER_ESCAPE.map(([f, t], i) => `${i} ${f}: ${t.slice(0, 24)}`).join("\n")}\n${r.stderr}`,
    );
  } finally {
    await p.cleanup();
  }
});
