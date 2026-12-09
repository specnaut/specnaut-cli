import { assertEquals, assertNotEquals } from "@std/assert";
import { fromFileUrl } from "@std/path";
import { CORE_BUNDLE } from "../../../src/templates_bundle.ts";
import { renderSpecBackend } from "../../../src/domain/conditional_render.ts";
import { applySpecBackend } from "../../../src/infrastructure/harness/spec_backend_filter.ts";
import type { CoreEntry } from "../../../src/domain/core_bundle.ts";
import { skillDocName } from "../../../src/domain/core_bundle.ts";

// Spec 020 + 021 / SC-002 / FR-003 — LOCAL PARITY. The golden fixtures under
// tests/fixtures/*_local_golden.md pin the `local` render of every phase doc that
// carries `spec-backend=` marker blocks: plan.md / implement.md (spec 020) and
// review.md / tasks.md (spec 021, the project pull-on-entry blocks). A `local`
// project must see exactly this content — the project branches are stripped and
// nothing else moves. The `specify` and `analyze` fixtures went with their phases
// in #455; `plan`'s was re-captured in the same change, since #456 rewrote it.
// If a future edit legitimately changes the local content, re-capture the fixture
// in the same commit; an accidental drift fails here. cli#683 moved the four
// docs to `/task` and re-captured implement's and review's goldens for the
// address text alone (`/specnaut merge` → `/task merge`) — nothing else moved.
// cli#685 re-captured all four for the constitution reference each now opens
// with, and plan's step-3 wording — nothing else moved. Spec 041 rewrote plan and
// implement (the brief by default; tasks folded in) and retired tasks' golden with its phase.
// cli#678 re-captured review's: seats fan out from the main session; Phase 4 wraps the roll-up.
// cli#709 re-captured plan's and implement's: their stop restatements became pointers to
// auto-chain.md, and implement's secrets list gained `*.env` and `*.secret.yaml`.
// cli#727 re-captured implement's: it starts from what the branch already holds.
// cli#729 re-captured plan's (its Re-entry paragraph, step 2's non-zero exit) and implement's
// (a commit subject is a claim).
// Review's golden re-captured when its Phase 0 moved into review-seats.md, leaving a pointer.
// And again when its step 1 began running the scope script that Phase 0 and Seat selection read.
// And again when step 1 became the verify-scripts gate block, and its epic and missing-seat
// sections moved to epic-loop.md and review-seats.md behind a pointer.
// cli#744 re-captured plan's: step 7 points at the product owner's "What you decide" calls.
// cli#774 re-captured plan's: its Re-entry section moved to plan-reentry.md behind a pointer.
// Review's golden re-captured when its Phase 2 gate table moved to review-gates.md behind a
// pointer, and its step 0 began sending a PR or a remote branch to review-untrusted.md.
// Re-captured when step 0 wrote the PR's commit out (`<sha>`, no shell variable) and stopped a
// PR review short of the fix loop and the merge.
// Re-captured when step 1 began resolving the verifier first and calling it as "$sn".
// cli#844 re-captured plan's and review's: the gate docs folded into review's Phase 2.
// cli#839 and cli#841 re-captured review's: step 1 fixes the range with no verifier, no PR mode.
// cli#846 re-captured plan's: the caller names the epic (`--epic`) and moves the card itself.
// Review's re-captured when Phase 2 named the test command under a declared `fast_gate`.
// cli#865 re-captured review's: a seat that did not report is reviewed by the session.

// cli#867 re-captured plan's and implement's: a spec-folder script's refusal takes its `Repair:`.
// cli#869 re-captured plan's: step 7 is the plan report, deciding every open question.
// And again when step 7 set aside a question both its lists match, and said why a breaking change is not one.
// cli#868 re-captured all three: every stop left in them carries its repair, or goes on without it.
// cli#873 re-captured implement's and review's: a finding is routed by the cost of its fix, never by
// its severity word, and the four reasons to file one live in review.md alone.
// cli#879 re-captured plan's: the security audit's brief opens with the defensive context.

function abs(rel: string): string {
  return fromFileUrl(new URL(`../../${rel}`, import.meta.url));
}

/** A pipeline phase doc — `/task`'s since cli#683. */
function phaseEntry(name: string): CoreEntry {
  const e = CORE_BUNDLE.find((x) =>
    x.category === "phase" && x.name === "task" && skillDocName(x) === name
  );
  if (!e) throw new Error(`missing phase entry: ${name}`);
  return e;
}

for (const name of ["plan", "implement", "review"]) {
  Deno.test(`${name}.md rendered for spec-backend=local is byte-identical to the pre-feature bundle`, async () => {
    // EOL-agnostic: a released binary always embeds LF (the bundle is compiled
    // from committed LF source), but Windows CI regenerates the bundle from a
    // CRLF checkout. Content parity — not the OS line-ending — is the FR-003
    // guarantee, so compare line-ending-agnostically.
    const lf = (s: string) => s.replaceAll("\r\n", "\n");
    const golden = lf(await Deno.readTextFile(abs(`fixtures/${name}_local_golden.md`)));
    const rendered = lf(renderSpecBackend(phaseEntry(name).content, "local"));
    assertEquals(
      rendered,
      golden,
      `local-rendered ${name}.md drifted from the pre-feature golden — FR-003 local parity broken.`,
    );
  });

  Deno.test(`${name}.md leaves no stray spec-backend markers in either render`, () => {
    const entry = phaseEntry(name);
    for (const backend of ["local", "project"] as const) {
      const out = renderSpecBackend(entry.content, backend);
      assertEquals(out.includes("spec-backend="), false);
      assertEquals(out.includes("BEGIN:"), false);
    }
  });
}

Deno.test("project render diverges from local for every marked phase doc (markers are consumed)", () => {
  for (const name of ["plan", "implement", "review"]) {
    const entry = phaseEntry(name);
    assertNotEquals(
      renderSpecBackend(entry.content, "project"),
      renderSpecBackend(entry.content, "local"),
    );
  }
  // The project plan block instructs pushing steps instead of writing files.
  assertEquals(
    renderSpecBackend(phaseEntry("plan").content, "project").includes("spec push"),
    true,
  );
  // The project implement block runs the branch-only decoupling point.
  assertEquals(
    renderSpecBackend(phaseEntry("implement").content, "project").includes("--branch-only"),
    true,
  );
});

Deno.test("applySpecBackend only transforms `phase` entries; other categories pass through", () => {
  const opts = {
    backlogBackend: "local" as const,
    versionScheme: "semver" as const,
    specBackend: "project" as const,
  };
  // A non-phase entry is returned unchanged (same object identity is not
  // required, but content must be untouched).
  const skill: CoreEntry = {
    category: "skill",
    name: "specnaut",
    suffix: null,
    content: "<!-- BEGIN: spec-backend=local -->kept<!-- END: spec-backend=local -->",
    executable: false,
  };
  assertEquals(applySpecBackend(skill, opts).content, skill.content);
});
