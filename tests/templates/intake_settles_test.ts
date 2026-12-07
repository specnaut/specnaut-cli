import { assert, assertStringIncludes } from "@std/assert";
import { flat, phase } from "./task_docs.ts";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";

/**
 * cli#862 — the intake gate keeps its two reads, and an unsettled landing it finds is settled by
 * the agent in the same turn, then the asked work goes on. No consumer of `wip-audit.sh`'s classes
 * points a person at `/task resume <n>`; a settle that fails is retried once, reported, and the
 * work goes on where it does not depend on that item.
 */

const GATE = (() => {
  const text = flat(phase("auto-chain").content);
  const start = text.indexOf("## The intake gate");
  assert(start >= 0, "auto-chain.md lost its intake gate");
  return text.slice(start, text.indexOf("## Failure", start));
})();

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
  assert(
    !GATE.includes("`specnaut/unpushed-*` branch holds work"),
    "the gate still decides by name",
  );
  assertStringIncludes(GATE, "`phases/merge-close.md` § Re-entry finishes it for `<n>`");
  assert(
    !/: stop, and `\/task (resume|plan) </.test(GATE),
    "the gate still hands a person a command",
  );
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
  for (
    const stop of [
      "Otherwise nothing: name each sha",
      "point where `phases/auto-chain.md` points, then stop",
      "name its fix in `phases/auto-chain.md`, and stop",
    ]
  ) {
    assert(!r.includes(stop), `resume.md still stops: ${stop}`);
  }
  assertStringIncludes(r, "| the unpushed read prints a sha | the intake gate settles it");
});

Deno.test("implement adopts an ACTIVE branch in place and lets the gate settle UNPUSHED", () => {
  const text = flat(phase("implement").content);
  assertStringIncludes(text, "`ACTIVE` anywhere else: adopt that branch in place");
  assertStringIncludes(text, "`UNPUSHED`: the intake gate settles it");
  assertStringIncludes(flat(phase("plan-reentry").content), "settles an `UNPUSHED` one first");
});
