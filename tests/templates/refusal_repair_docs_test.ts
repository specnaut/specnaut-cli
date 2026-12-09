import { assert, assertStringIncludes } from "@std/assert";
import { renderSpecBackend } from "../../src/domain/conditional_render.ts";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import { flat, phase } from "./task_docs.ts";

/**
 * cli#867 — a spec-folder script's refusal is repaired and the script run again; it is never a
 * stop that waits on a person. The rule has one home, the router's section, and each phase that
 * runs one of the three scripts points there instead of mapping its exit to a stop.
 */

const POINTER = "`SKILL.md` § A refusal names its repair";

Deno.test("the router states the repair rule once, with its one stop", () => {
  const skill = CORE_BUNDLE.find((e) =>
    e.category === "backlog-skill" && e.name === "task" && e.suffix === null
  );
  assert(skill, "missing task/SKILL.md");
  const text = flat(skill.content);
  assertStringIncludes(text, "## A refusal names its repair");
  assertStringIncludes(text, "Apply it and run the script again, in the same turn.");
  assertStringIncludes(
    text,
    "Only the same refusal after its repair, a second time, stops the run",
  );
});

Deno.test("each phase that runs a spec-folder script points at the rule", () => {
  const plan = flat(renderSpecBackend(phase("plan").content, "local"));
  assertStringIncludes(plan, `A non-zero exit takes the \`Repair:\` it prints (${POINTER})`);
  assert(
    !plan.includes("A non-zero exit is a stop"),
    "plan.md still stops on create-new-feature.sh",
  );
  for (const backend of ["local", "project"] as const) {
    const implement = flat(renderSpecBackend(phase("implement").content, backend));
    assertStringIncludes(implement, `takes the \`Repair:\` it prints (${POINTER})`, backend);
  }
  const close = flat(phase("merge-close").content);
  assertStringIncludes(close, "bash .specnaut/scripts/bash/remove-spec.sh <branch> <n>");
  assertStringIncludes(close, `stops here, reported with both attempts (${POINTER})`);
  // A refused push that conflicts is repaired: the removal commit dropped, the script run again.
  assertStringIncludes(
    close,
    "a conflict: `git -c core.hooksPath=/dev/null rebase --abort`, drop the removal commit",
  );
  assertStringIncludes(close, "the base the pull fetched — and run the script again.");
  assert(!close.includes("report it unpushed"), "merge-close.md leaves a refused push unpushed");
});

Deno.test("project implement reads the pulled plan, never the local prerequisite check", () => {
  const project = flat(renderSpecBackend(phase("implement").content, "project"));
  assertStringIncludes(project, "Read the pulled `1-plan.md`");
  // check-prerequisites.sh resolves a local spec directory, which a project on Specnaut Project never has.
  assert(
    !project.includes("check-prerequisites.sh"),
    "project implement runs check-prerequisites.sh",
  );
});
