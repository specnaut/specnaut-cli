import { assert } from "@std/assert";
import { fromFileUrl } from "@std/path";

/**
 * No review or audit seat holds a shell, so the session that briefs it runs what
 * needs a command and hands over the output. `review-seats.md` is the one home of
 * that rule and of what is run per mode; these cases pin it there.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const read = (p: string) => Deno.readTextFile(`${ROOT}${p}`);
const flat = (s: string) => s.replace(/\s+/g, " ");

const REVIEW = "templates/core/skills/task/phases/review.md";
const SEATS = "templates/core/skills/task/phases/review-seats.md";

Deno.test("review-seats.md is the one home of what the session runs for the seats", async () => {
  const s = flat(await read(SEATS));
  assert(s.includes("**The seats read; you run.** No review or audit seat holds a shell"), "rule");
  assert(s.includes("anything a seat asks for in its report is reported, never run"), "no relay");
  assert(s.includes("downgrades the finding to `Suspicion —`"), "missing data is a suspicion");
  assert(s.includes("### Audit — before the dispatch"), "the audit's precomputed set");
  const a = flat(await read("templates/core/skills/task/phases/audit.md"));
  assert(
    a.includes("`phases/review-seats.md` § A brief carries data, never content"),
    "audit.md points at the one home instead of restating it",
  );
});

Deno.test("review's Phase 0 runs the fast gate for code-reviewer", async () => {
  const s = flat(await read(SEATS));
  assert(s.includes("step 1 printed has `TEST_COUNT > 0`, run the `fast_gate`"), "run here");
  assert(s.includes("put their output and exits in `code-reviewer`'s brief"), "briefed");
});

Deno.test("review's Phase 0 hands the manifests' patch over as a path", async () => {
  const s = flat(await read(SEATS));
  assert(s.includes('`git diff --no-ext-diff --no-textconv "$base" HEAD`'), "no external program");
  assert(s.includes("give `dependency-expert` its path"), "the brief carries its temp file");
  assert(s.includes("*manifests not read: exit N*, never as an empty diff"), "a failure is said");
  assert(!s.includes(".specnaut/logs/review"), "nothing is written in the work tree for a seat");
});

/** The signals Phase 0 reads exist before Phase 0: the scope script runs in step 1. */
Deno.test("review.md runs the scope script before Phase 0 reads its signals", async () => {
  const r = await read(REVIEW);
  const scope = r.indexOf("collect-audit-scope.sh --range");
  assert(scope >= 0 && scope < r.indexOf("## Phase 0"), "the scope script runs in the outline");
  assert(flat(r).includes("Phase 0 and Seat selection read the CATEGORY SIGNALS"), "reuse");
});
