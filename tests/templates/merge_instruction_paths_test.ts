import { assert, assertEquals } from "@std/assert";
import { HARNESSES } from "../../src/cli/harnesses.ts";
import { flat, phase } from "./task_docs.ts";

/**
 * cli#839 — merge.md step 0 shows the user every change to what agents and the harness read,
 * through one named list of pathspecs. A harness root missing from that list is a folder of
 * instructions a branch could change without the question being asked, so every root and file
 * a harness adapter manages must fall under one of the list's entries.
 */

const STEP0 = flat(phase("merge").content);

/** The pathspecs of step 0's `paths=( … )` array, in order. */
function pathspecs(): string[] {
  // The list ends at the `)` before the git call: `:(glob)` holds parentheses of its own.
  const m = /paths=\((.*?)\) git /.exec(STEP0);
  assert(m, "merge.md step 0 lost its paths=( … ) list");
  return m[1].trim().split(/\s+/).map((p) => p.replace(/^'(.*)'$/, "$1"));
}

const covers = (spec: string, path: string) =>
  spec.endsWith("/") ? path.startsWith(spec) : path === spec;

Deno.test("merge step 0: every root and file a harness manages is in the instruction list", () => {
  const specs = pathspecs();
  const missing: string[] = [];
  for (const h of HARNESSES) {
    const managed = h as { managedRoots?: readonly string[]; managedFiles?: readonly string[] };
    for (const path of [...(managed.managedRoots ?? []), ...(managed.managedFiles ?? [])]) {
      if (!specs.some((s) => covers(s, path))) missing.push(`${h.key}: ${path}`);
    }
  }
  assertEquals(missing, []);
});

Deno.test("merge step 0: the always-on files at any depth, the settings and the bundled scripts", () => {
  const specs = pathspecs();
  for (
    const s of [
      ":(glob)**/AGENTS.md",
      ":(glob)**/CLAUDE.md",
      ".claude/",
      ".specnaut/",
      ".mcp.json",
      "docs/constitution.md",
    ]
  ) assert(specs.includes(s), `missing ${s}`);
});

Deno.test("merge step 0: the diff shown runs no external diff and no textconv, and asks once", () => {
  assert(STEP0.includes('diff --no-ext-diff --no-textconv "$base"...HEAD'), "the diff call");
  assert(STEP0.includes('--name-only "$base"...HEAD'), "the list call");
  assert(STEP0.includes("in `auto` and in `manual`"), "both modes");
  assert(STEP0.includes("a no stops on the branch, nothing landed"), "a no stops");
});
