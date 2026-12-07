import { assert, assertStringIncludes } from "@std/assert";
import { between, flat, phase, stopsOrAsks } from "./task_docs.ts";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";

/**
 * cli#862 — the intake gate keeps its two reads, and an unsettled landing it finds is settled by
 * the agent in the same turn, then the asked work goes on. No consumer of `wip-audit.sh`'s classes
 * points a person at `/task resume <n>`; a settle that fails is retried once, reported, and the
 * work goes on where it does not depend on that item.
 */

const GATE = between(flat(phase("auto-chain").content), "## The intake gate", "## Failure");

/**
 * A stop, a question, or a command handed to a person, in any wording: the absence checks read
 * the passage they guard by the shared lexicon, not for the one phrase the stop used to take.
 * "what was asked" and "the asked work" name the user's request, not a question.
 */
const stops = (text: string) =>
  stopsOrAsks(text, "what was asked", "the asked work") || /\/task\b/.test(text);

const resume = () => {
  const e = CORE_BUNDLE.find((x) => x.category === "backlog-doc" && x.suffix === "resume.md");
  if (!e) throw new Error("missing resume.md");
  return e.content;
};

Deno.test("the gate keeps both reads and settles what it finds, then goes on", () => {
  assertStringIncludes(GATE, "refs/remotes/origin/<base>..refs/heads/<base>` prints nothing");
  assertStringIncludes(GATE, "refs/remotes/origin/<base>:.specnaut/feature.json` fails");
  assertStringIncludes(
    GATE,
    "the agent settles in the same turn, then goes on with what was asked",
  );
  assertStringIncludes(GATE, "`bash .specnaut/scripts/bash/park-base.sh` puts the base back");
  assertStringIncludes(GATE, "land it from `phases/merge.md` step 3");
  // cli#862 review: the class park-base.sh prints decides, never a branch's name.
  assertStringIncludes(GATE, "`REFUSED-LANDING` alone is a landing whose push was refused");
  assertStringIncludes(
    GATE,
    "`POINTS-AT` and `NEW` are work no landing made: report the branch, and never land it",
  );
  // The class decides, never a name: the unpushed read names no keeper branch, and lands only
  // in the REFUSED-LANDING clause ("never land it" is the report case).
  const unpushed = between(GATE, "1. **Unpushed.**", "2. **Closeout pending.**");
  assert(!unpushed.includes("unpushed-"), "the gate still decides by name");
  const refused = between(unpushed, "`REFUSED-LANDING` alone", "`POINTS-AT` and `NEW`");
  assertStringIncludes(refused, "land it from");
  // Any landing verb counts, a path that only names a script (`merge-close.md`) does not.
  const rest = unpushed.replace(refused, " ").replaceAll("never land it", "");
  assert(
    !/\b(land|merge)s?\b(?![-.])/.test(rest),
    "the gate lands a branch outside the REFUSED-LANDING class",
  );
  assertStringIncludes(GATE, "`phases/merge-close.md` § Re-entry finishes it for `<n>`");
  assert(!stops(GATE), "the gate still stops, or hands a person a command");
});

Deno.test("a failed settle is retried once, reported, and the work goes on without it", () => {
  assertStringIncludes(GATE, "**A settle that fails is retried once.**");
  assertStringIncludes(GATE, "the report names the read, what was tried and its result");
  assertStringIncludes(GATE, "it starts from `refs/remotes/origin/<base>`");
});

Deno.test("no consumer of wip-audit.sh's classes points a person at /task resume <n>", () => {
  for (const name of ["auto-chain", "implement", "plan-reentry", "merge-close", "merge"]) {
    const text = flat(phase(name).content);
    assert(!/`\/task resume <(n|id|task)>`/.test(text), `${name}.md still points at /task resume`);
  }
  const r = flat(resume());
  // The re-entry table: a row the intake gate settles goes back to the table, and none stops.
  const table = between(r, "## 2. Re-enter from this table", "**Before any row re-enters a verb**");
  assert(!stops(table), "resume.md's re-entry table still stops");
  const gateTargets = table.split(" | ").filter((cell) => cell.includes("`phases/auto-chain.md`"));
  assert(gateTargets.length >= 4, `the gate's rows are gone: ${gateTargets.length}`);
  for (const cell of gateTargets) assertStringIncludes(cell, "then this table again");
  assertStringIncludes(r, "| the unpushed read prints a sha | the intake gate settles it");
});

Deno.test("implement adopts an ACTIVE branch in place and lets the gate settle UNPUSHED", () => {
  const text = flat(phase("implement").content);
  assertStringIncludes(text, "`ACTIVE` anywhere else: adopt that branch in place");
  assertStringIncludes(text, "`UNPUSHED`: the intake gate settles it");
  assertStringIncludes(flat(phase("plan-reentry").content), "settles an `UNPUSHED` one first");
});
