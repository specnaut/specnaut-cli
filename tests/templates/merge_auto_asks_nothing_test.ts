import { assert, assertStringIncludes } from "@std/assert";
import { flat, phase } from "./task_docs.ts";

/**
 * cli#860 — under `merge: auto` the merge asks nothing: a branch that changes the agents'
 * instruction files, the gates or `.specnaut/workflow.yml` lands, and the final report lists what
 * changed. Under `manual` both questions stay. The branch's own workflow.yml never sets the mode:
 * the base's copy decides, so a base set to `manual` is still asked.
 */

const CHAIN = flat(phase("auto-chain").content);
const MERGE = flat(phase("merge").content);

/** merge.md from `marker` to the next `stop`. */
function section(marker: string, stop: string): string {
  const start = MERGE.indexOf(marker);
  assert(start >= 0, `merge.md lost: ${marker}`);
  const end = MERGE.indexOf(stop, start + marker.length);
  assert(end > start, `merge.md: nothing after ${marker} ends at ${stop}`);
  return MERGE.slice(start, end);
}

Deno.test("auto-chain: a branch that edits workflow.yml is read at the base, never forced manual", () => {
  assert(
    !CHAIN.includes("is `manual`, and the script below does not run"),
    "a workflow.yml change still forces manual",
  );
  assertStringIncludes(CHAIN, "The branch does not choose its own mode");
  assertStringIncludes(CHAIN, 'bash .specnaut/scripts/bash/merge-mode.sh --at "$base"');
  assertStringIncludes(
    CHAIN,
    "A branch that changes `.specnaut/workflow.yml` or `.specnaut/scripts/` names it in the final report",
  );
});

Deno.test("auto-chain: step 0's question replaces the merge request under manual only", () => {
  const manual = CHAIN.indexOf("**`manual`** —");
  assert(manual >= 0, "the manual bullet is gone");
  assert(
    CHAIN.indexOf("`phases/merge.md` step 0", manual) > manual,
    "step 0's question is not tied to the manual bullet",
  );
  assertStringIncludes(CHAIN, "Ready to merge?");
});

Deno.test("merge step 0: under auto nothing is asked and the paths go into the report", () => {
  const step0 = section("0. **Show what changes", " 1. **Shape the history.**");
  assert(
    !step0.includes("The question is asked whatever the merge mode says"),
    "step 0 still asks in auto",
  );
  assertStringIncludes(step0, "Otherwise, under `manual`, show the user");
  // Under manual, the question is the one asked today.
  assertStringIncludes(step0, "which agents and the harness read. Land it?");
  assertStringIncludes(step0, "Under `auto`, nothing is asked: the paths go into the report");
});

Deno.test("merge full tier: under auto it runs the branch's gates without asking, and lists them", () => {
  const tier = section("**The full tier** —", " 2. **`--pr` only**");
  assert(!tier.includes("this run's merge mode is `manual`"), "a gates change still forces manual");
  assertStringIncludes(tier, "Under `manual`, show that diff");
  assertStringIncludes(tier, "This branch changes the gates. Yes runs the branch's copy.");
  assertStringIncludes(
    tier,
    "Under `auto`, nothing is asked: the tier runs the branch's copy, and the changed gate files go into the report",
  );
});

Deno.test("merge Output lists, under auto, what changed without a question", () => {
  const out = MERGE.slice(MERGE.indexOf("## Output"));
  assertStringIncludes(
    out,
    "under `auto`, the paths step 0 listed and the gate files the full tier found changed",
  );
});

Deno.test("merge reads the mode auto-chain read, and never merge-mode.sh itself", () => {
  assertStringIncludes(MERGE, "**The merge mode** is the one `phases/auto-chain.md` read");
  assert(!MERGE.includes("merge-mode.sh"), "merge.md must not read the merge mode itself");
});
