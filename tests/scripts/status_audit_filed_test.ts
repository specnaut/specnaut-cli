import { assertEquals, assertStringIncludes } from "@std/assert";
import { ago, line, project, view } from "./status_audit_fixture.ts";

/**
 * specnaut-cli#876 — `status-audit.sh` tallies the findings reviews filed, apart from their
 * verdicts. `log-subagent.sh` records `filed_count` (review-findings-contract's `FILED_COUNT`)
 * only when the block's `FILED:` lines back it; the audit still treats the ledger as subagent
 * output, so anything but a whole number is `invalid`, counted and never summed.
 */

async function audit(lines: string[]) {
  const p = await project(lines);
  try {
    return await p.run();
  } finally {
    await p.cleanup();
  }
}

Deno.test("#876: 7. Verdict summary sums filed_count over the reviews that recorded one", async () => {
  const r = await audit([
    line({ ts: ago(3), agent: "code-reviewer", review_verdict: "needs_followup", filed_count: 2 }),
    line({ ts: ago(2), agent: "security-expert", review_verdict: "fail", filed_count: 0 }),
    line({ ts: ago(1), agent: "architect-expert", review_verdict: "pass" }),
  ]);
  assertEquals(r.code, 0, r.stderr);
  assertStringIncludes(view(r.stdout, 7), "  filed_count: 2 across 2 review(s)\n");
});

Deno.test("#876: a filed_count that is not a whole number is invalid, never summed", async () => {
  const r = await audit([
    line({ ts: ago(4), agent: "code-reviewer", filed_count: 1 }),
    line({ ts: ago(3), agent: "security-expert", filed_count: "3" }),
    line({ ts: ago(2), agent: "dependency-expert", filed_count: -1 }),
    line({ ts: ago(1), agent: "architect-expert", filed_count: 1.5 }),
  ]);
  assertEquals(r.code, 0, r.stderr);
  assertStringIncludes(view(r.stdout, 7), "  filed_count: 1 across 1 review(s), invalid 3\n");
  assertStringIncludes(r.stdout, "3 invalid field value(s), shown as invalid\n");
});
