import { assert, assertStringIncludes } from "@std/assert";
import { flat, phase, rootAgents } from "./task_docs.ts";

/**
 * #458 — the chain must not stall between phases. Since autopilot became the
 * default it stopped at most once, at the plan (#630); since cli#869 the plan is a
 * report that decides every open question, and the review verdict is the one stop,
 * only under `merge: manual`.
 *
 * The rule is written in TWO places on purpose, and the reason is mechanical:
 * a phase file is only read once that phase is already running, so the rule
 * arrives *after* the decision to stop. The scaffolded `AGENTS.md` is always in
 * context, and is the only place the rule can PREVENT the stall rather than
 * describe it. A future reader will mistake this for duplication — these locks
 * are what stop them acting on that.
 *
 * The observed failure was specific: the chain stops just before implementing,
 * to ask permission it was already given at the plan stop.
 */

// The five sentences that have actually been used to stall the chain, each refused in writing —
// quoting one lets a model recognise its own reasoning. One home since cli#679: auto-chain.md.
const EXCUSES: ReadonlyArray<[label: string, fragment: string]> = [
  ["task count", "lot of tasks"],
  ["MVP fork", "MVP"],
  ["real code", "real code gets written"],
  ["audit scope", "re-confirm scope"],
  ["checkpointing", "checkpointing each step"],
];

Deno.test("the scaffolded AGENTS.md carries the stop rule — it is the always-loaded carrier", () => {
  const { content } = rootAgents();
  assertStringIncludes(content, "runs on autopilot after the plan");
  // The plan is a report, and the one stop is tied to the opt-in that creates it (cli#869).
  assertStringIncludes(content, "The end of `plan` is a report, not a stop.");
  assert(!content.includes("stops at most once"), "AGENTS.md still stops at the plan");
  assertStringIncludes(content, "The review verdict — only under `merge: manual`");
  assertStringIncludes(content, ".specnaut/workflow.yml");
  // Under the default the merge and the push are not asked for.
  assertStringIncludes(content, "`merge` and the push are automatic");
  // The positive instruction, not just the prohibition.
  assertStringIncludes(content, "in the same turn");
  // Blocked-is-not-stopped, and the exit criterion: harm, never the severity word (cli#873).
  assertStringIncludes(content, "Genuinely blocked");
  assertStringIncludes(content, "nothing left that would hurt a user, a maintainer or the data");
  // Standing merge authorisation is not re-collected.
  assertStringIncludes(content, "without a second confirmation");
});

Deno.test("the excuse catalogue has one home, and it is not the always-on file (cli#679)", () => {
  const { content } = rootAgents();
  assert(!content.includes("| The excuse |"), "AGENTS.md restates the excuse table");
  for (const [label, fragment] of EXCUSES) {
    assert(!content.includes(fragment), `AGENTS.md restates the "${label}" excuse`);
  }
});

Deno.test("auto-chain.md carries the same rule for the phase that is already running", () => {
  const content = flat(phase("auto-chain").content);
  assertStringIncludes(content, "The end of `plan` is a report, never a stop.");
  assert(!content.includes("STOP 1"), "auto-chain.md still draws a plan stop");
  // D4: the mode has one reader, at the review→merge boundary.
  assertStringIncludes(content, "read here and nowhere else");
  // D5: the per-run override comes first.
  assertStringIncludes(content, "`--manual-merge`");
  assertStringIncludes(content, "Ready to merge?");
  // D1: autopilot is not a licence to press on through a blocker.
  for (const halt of ["a FAIL verdict", "a refused push"]) {
    assertStringIncludes(content, halt);
  }
  for (const [label, fragment] of EXCUSES) {
    assertStringIncludes(content, fragment, `auto-chain.md must refuse the "${label}" excuse`);
  }
  // The triage rule that terminates the review loop.
  assertStringIncludes(content, "does not terminate");
  assertStringIncludes(content, "would hurt a user");
});

Deno.test("every chaining phase ends by invoking the next one itself", () => {
  // The gap this closes: the instruction used to live only in auto-chain.md,
  // which a running phase may never load.
  for (const [name, next] of [["plan", "implement"], ["implement", "review"]] as const) {
    const content = flat(phase(name).content);
    assertStringIncludes(
      content,
      `INVOKE \`${next}\``,
      `${name}.md must end by invoking ${next} itself`,
    );
    assertStringIncludes(content, "same turn", `${name}.md must say "same turn"`);
    // Whether the boundary stops is auto-chain.md's to say (cli#709): the phase points there.
    assertStringIncludes(content, "`phases/auto-chain.md`", `${name}.md must point at the stops`);
  }
});

/**
 * Spec 041's guardrail, enforced (cli#709): each chain rule has one home and
 * every other doc points at it. "Who decides" lives in plan.md step 6; the
 * chain's stops live in auto-chain.md. A restatement is a second decider that
 * drifts from the first — these are the sentences that had been copied.
 */
Deno.test("the stop rules and who decides each have one home (spec 041)", () => {
  const chain = flat(phase("auto-chain").content);
  assert(!chain.includes("settle technical forks"), "auto-chain.md restates who decides");
  assertStringIncludes(chain, "`phases/plan.md` step 6");
  for (const name of ["plan", "implement"]) {
    const content = flat(phase(name).content).toLowerCase();
    for (const restated of ["pause only when the run was started with", "nothing after it asks"]) {
      assert(!content.includes(restated), `${name}.md restates the stop rule: "${restated}"`);
    }
  }
});

Deno.test("review.md does not re-ask between fix cycles and reports harm, not labels", () => {
  const { content } = phase("review");
  assertStringIncludes(content, "Do not ask the user between cycles");
  assertStringIncludes(content, "harm, not labels");
  assertStringIncludes(content, "valid and valuable verdict");
  assertStringIncludes(content, "does not terminate");
});

Deno.test("the plan report decides every open question and asks none (cli#869)", () => {
  const content = flat(phase("plan").content);
  // Whether anything after it stops is auto-chain.md's (cli#709).
  assertStringIncludes(content, "The plan waits on no answer, and `phases/auto-chain.md` says");
  assertStringIncludes(content, "take the most reasonable assumption");
  assertStringIncludes(content, "write it in `plan.md` as `assumed: <answer>` with its date");
  // Only the irreversible or destructive part is held back, and the rest still ships.
  assertStringIncludes(content, "**set aside, never assumed** — a part that is irreversible or");
  assertStringIncludes(content, "everything else ships");
  // A question both lists match is set aside, and a breaking change says why it is no such part.
  assertStringIncludes(content, "and any question 3 lists that is one too");
  assertStringIncludes(content, "breaking a public surface (a revert undoes it until a release");
  assertStringIncludes(content, "The run's final report repeats 3 and 4.");
  assert(!content.includes("The plan stop"), "plan.md still names a plan stop");
  // Discovery still needs an acceptance check.
  assertStringIncludes(content, "how acceptance is checked");
});
