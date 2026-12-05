// `.specnaut/feature.json` is committed on the feature branch — on purpose:
// `create-new-feature.sh` reads it from other branches with `git show` to reuse
// an epic's branch. So whatever `plan` writes into it is published with the
// project's history.
//
// The plan phase used to say "the resolved path, not the literal string". The
// resolved path is ABSOLUTE — `create-new-feature.sh` builds it on the repo
// root — so every project that ran `/specnaut plan` committed its author's home
// directory, username included. On a public repository that is a leak, and it
// also points every other checkout at a directory that exists on one machine.
//
// The reader has always accepted a relative value and joined it onto the repo
// root (feature_paths_absolute_test.ts pins it). Only the instruction produced
// the absolute one, so the fix is the instruction.

import { assert, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";

const PLAN = fromFileUrl(
  new URL("../../templates/core/skills/task/phases/plan.md", import.meta.url),
);

/** The paragraph that tells the agent what to write into feature.json. */
function persistInstruction(): string {
  const doc = Deno.readTextFileSync(PLAN);
  const start = doc.indexOf('`{ "feature_directory"');
  assert(start >= 0, "plan.md no longer carries the feature.json persist instruction");
  const end = doc.indexOf("\n\n", start);
  return doc.slice(start, end);
}

Deno.test("plan: feature_directory is persisted repo-relative, never as a resolved path", () => {
  const text = persistInstruction();
  assert(
    !/resolved (path|dir)/.test(text),
    `plan.md still asks for the resolved (absolute) path in a committed file:\n${text}`,
  );
  assertStringIncludes(text, ".specnaut/specs/");
  assertStringIncludes(text, "repo-relative");
});
