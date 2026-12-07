import { assertEquals, assertMatch } from "@std/assert";
import type { Run } from "./hook_sandbox.ts";

/**
 * cli#859 — what a guard that could not run answers: exit 0, so the call goes through, and ONE
 * line on stderr after a fixed lead, naming the cause. The lead tells it from a silent allow and
 * from a deny; each caller passes a `cause` only the path under test prints, so a guard that
 * stopped earlier, on another failure, does not pass.
 */
export function assertSkipped(r: Run, guard: string, cause: RegExp, label = ""): void {
  assertEquals([r.code, r.stdout], [0, ""], `${label}: ${r.stderr}`);
  assertEquals(
    r.stderr.split("\n").length,
    2,
    `${label}: one warning line ending in a newline, got ${JSON.stringify(r.stderr)}`,
  );
  assertMatch(r.stderr, new RegExp(`^specnaut ${guard}: skipped, the call goes ahead: `), label);
  assertMatch(r.stderr, cause, label);
}
