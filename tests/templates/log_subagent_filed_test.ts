import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { bashPath, HOOKS_DIR, sandbox } from "./hooks/hook_sandbox.ts";

/**
 * specnaut-cli#876 — the ledger records a review's `FILED_COUNT` only when its `FILED:` lines are
 * well-formed.
 *
 * `review-findings-contract` counts a filed finding apart from the severity counts that decide the
 * verdict: `FILED_COUNT`, and one `FILED:` line per finding, `<SEVERITY> <file>:<line> — <reason>
 * — <ticket reference>`. `log-subagent.sh` records the count as `filed_count` only when as many
 * well-formed lines back it, read from the seat's own block — the last one. Well-formed is all a
 * script can check: whether the reason is one of the four, and whether the ticket is on the
 * session's filed list, is the review session's check (`phases/review-seats.md`), not the hook's.
 *
 * Run in the sandbox's C locale: the separator is an em dash, matched byte for byte.
 */

const HOOK = bashPath(join(HOOKS_DIR, "log-subagent.sh"));

/** Pipe a stop event whose final message is `lines` into the hook; return the line it appended. */
async function record(lines: string[]): Promise<Record<string, unknown>> {
  const sb = await sandbox();
  try {
    const child = new Deno.Command("bash", {
      args: [HOOK, "stop"],
      cwd: sb.dir,
      env: sb.env,
      clearEnv: true,
      stdin: "piped",
      stdout: "piped",
      stderr: "piped",
    }).spawn();
    const w = child.stdin.getWriter();
    await w.write(new TextEncoder().encode(JSON.stringify({
      session_id: "s1",
      agent_type: "code-reviewer",
      last_assistant_message: lines.join("\n"),
    })));
    await w.close();
    const out = await child.output();
    assertEquals(out.code, 0, new TextDecoder().decode(out.stderr));
    const log = await Deno.readTextFile(join(sb.dir, ".specnaut/logs/agents.jsonl"));
    const last = log.trim().split("\n").at(-1);
    assert(last, "the hook appended no line");
    return JSON.parse(last);
  } finally {
    await sb.cleanup();
  }
}

/** A seat's block; `filed` are the `FILED:` lines, `[]` meaning `FILED: none`. */
function block(
  verdict: string,
  high: number,
  filed: string[],
  count: number | string = filed.length,
): string[] {
  return [
    "Reviewed the diff.",
    "",
    "REVIEW SUMMARY",
    "REVIEW_SCOPE: code-reviewer",
    `REVIEW_VERDICT: ${verdict}`,
    "SEATS_EXPECTED: 1",
    "SEATS_REPORTED: 1",
    "EVIDENCE: src/a.ts",
    "CRITICAL_COUNT: 0",
    `HIGH_COUNT: ${high}`,
    "MEDIUM_COUNT: 0",
    "LOW_COUNT: 0",
    `FILED_COUNT: ${count}`,
    ...(filed.length ? filed.map((f) => `FILED: ${f}`) : ["FILED: none"]),
    "TOP_ISSUES: none",
    "RECOMMENDATION: merge.",
  ];
}

const FILED_HIGH = "HIGH src/a.ts:12 — migration — [#42 — Move the store](https://example.com/42)";

Deno.test("#876: each well-formed FILED line counts towards filed_count", async () => {
  // HIGH_COUNT 0 with the HIGH filed: the contract's arithmetic makes this block `pass`.
  assertEquals((await record(block("pass", 0, [FILED_HIGH]))).filed_count, 1);
  const short = "LOW src/a.ts:3 — larger than the task — #7";
  assertEquals((await record(block("pass", 0, [FILED_HIGH, short]))).filed_count, 2);
});

Deno.test("#876: a Specnaut Project reference counts as the ticket, linked or not", async () => {
  // backlog-reference-contract: Specnaut Project writes `<project_key>-<n>`, linked by the task's url or not.
  const linked =
    "HIGH src/a.ts:12 — migration — [PROJECT-42 — Move the store](https://app.example.com/t/PROJECT-42)";
  const bare = "MEDIUM src/b.ts:3 — migration — PROJECT-7 — Split the store";
  assertEquals((await record(block("pass", 0, [linked, bare]))).filed_count, 2);
  for (
    const bad of ["HIGH src/a.ts:12 — migration — PROJECT — x", "HIGH src/a.ts:12 — m — project-7"]
  ) {
    assert(!("filed_count" in await record(block("pass", 0, [bad]))), `recorded: ${bad}`);
  }
});

Deno.test("#876: FILED_COUNT 0 with FILED: none records filed_count 0", async () => {
  assertEquals((await record(block("fail", 1, []))).filed_count, 0);
});

Deno.test("#876: a FILED line that is not well-formed records no filed_count", async () => {
  for (
    const bad of [
      "HIGH src/a.ts:12 — #42 — Move the store",
      "HIGH src/a.ts:12 — migration — no ticket yet",
      "HIGH src/a.ts:12 — migration —",
      "HIGH src/a.ts:12 —   — #42",
      "HIGH src/a.ts:12 — migration — later, see #42",
      "HIGH src/a.ts — migration — #42",
      "src/a.ts:12 — migration — #42",
      "HIGH — migration — #42",
    ]
  ) {
    assert(!("filed_count" in await record(block("pass", 0, [bad]))), `recorded: ${bad}`);
  }
});

Deno.test("#876: filed_count is read from the seat's own block, never a quoted one before it", async () => {
  // A file under review can hold a block-shaped string; a seat quoting it emits an earlier block.
  // Only the last REVIEW SUMMARY block is the seat's (phases/review-seats.md § Which block counts).
  const quoted = block("pass", 0, [FILED_HIGH]).slice(2);
  const l = await record(["Quoting src/fixture.md:", "", ...quoted, "", ...block("fail", 1, [])]);
  assertEquals(l.filed_count, 0);
  assertEquals(l.review_verdict, "fail");
});

Deno.test("#876: a FILED_COUNT its lines do not add up to records no filed_count", async () => {
  for (
    const [lines, count] of [[[FILED_HIGH], 2], [[FILED_HIGH, FILED_HIGH], 1], [[], 1]] as const
  ) {
    const l = await record(block("needs_followup", 0, [...lines], count));
    assert(!("filed_count" in l), `recorded ${count} for ${lines.length} line(s)`);
  }
});

Deno.test("#876: a block with no FILED_COUNT, or an overflowing one, records no filed_count", async () => {
  const old = block("pass", 0, []).filter((s) => !s.startsWith("FILED"));
  assert(!("filed_count" in await record(old)));
  assert(!("filed_count" in await record(block("pass", 0, [], "99999999999999999999"))));
});
