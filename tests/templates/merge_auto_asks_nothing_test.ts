import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { between, flat, phase, stopsOrAsks } from "./task_docs.ts";

/**
 * cli#860 — under `merge: auto` the merge asks nothing: a branch that changes the agents'
 * instruction files, the gates or `.specnaut/workflow.yml` lands, and the final report lists what
 * changed. Under `manual` both questions stay. The branch's own workflow.yml never sets the mode:
 * the base's copy decides, so a base set to `manual` is still asked.
 */

const CHAIN = flat(phase("auto-chain").content);
const MERGE = flat(phase("merge").content);

/** merge.md from `marker` to the next `stop`. */
const section = (marker: string, stop: string) => between(MERGE, marker, stop);

/**
 * Whether a passage stops or asks the user anything, by the shared lexicon, the auto clause's
 * "nothing is asked" exempt. A stop reworded in other words than the one it replaced still
 * stops, so the absence checks below read the passage, not one phrase of it.
 */
const asks = (text: string) => stopsOrAsks(text, "nothing is asked");

/** `text` with each clause cut out, every clause asserted present first. */
function without(text: string, ...clauses: string[]): string {
  for (const c of clauses) assert(text.includes(c), `lost the clause: ${c.slice(0, 60)}`);
  return clauses.reduce((rest, c) => rest.replace(c, " "), text);
}

Deno.test("auto-chain: a branch that edits workflow.yml is read at the base, never forced manual", () => {
  // The decider itself: the one diff that answers `manual` before merge-mode.sh runs watches the
  // scripts alone, so a branch's workflow.yml can only be read at the base, never force a mode.
  const decider = between(CHAIN, "**The branch does not choose its own mode:**", "- **`auto`** —");
  const forced = [...decider.matchAll(/diff --quiet [^;]*? -- ([^;]+); then echo manual/g)];
  assertEquals(forced.map((m) => m[1].trim()), [".specnaut/scripts/"], "a diff forces manual");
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
  const manual = between(step0, "Otherwise, under `manual`, show the user", "Under `auto`");
  const again = "under `manual`, a diff it has not shown asks again";
  assert(asks(manual), "the manual clause no longer asks");
  // Outside its two manual clauses, step 0 asks nothing: in auto, or in any mode.
  assert(!asks(without(step0, manual, again)), "step 0 asks outside manual");
  assertStringIncludes(step0, "Otherwise, under `manual`, show the user");
  // Under manual, the question is the one asked today.
  assertStringIncludes(step0, "which agents and the harness read. Land it?");
  assertStringIncludes(step0, "Under `auto`, nothing is asked: the paths go into the report");
});

Deno.test("merge full tier: under auto it runs the branch's gates without asking, and lists them", () => {
  const tier = section("**The full tier** —", " 2. **`--pr` only**");
  const manual = between(tier, "Under `manual`, show that diff", "Under `auto`");
  assert(asks(manual), "the manual clause no longer asks");
  // Outside its manual clause, the tier neither asks nor sets the mode: a gates change does not
  // turn the run manual, however that is worded.
  const rest = without(tier, manual);
  assert(!asks(rest), "the full tier asks outside manual");
  assert(!rest.includes("`manual`"), "a gates change still forces manual");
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
