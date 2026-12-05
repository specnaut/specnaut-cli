import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { HARNESSES } from "../../src/cli/harnesses.ts";
import { flat, phase } from "./task_docs.ts";
import { IDENTITY, run } from "./child_fixture.ts";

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

/** Step 0's `bash` block, verbatim: the commands an agent runs. */
function step0Script(): string {
  const m = /0\. \*\*Show what changes[\s\S]*?```bash\n([\s\S]*?)```/.exec(phase("merge").content);
  assert(m, "merge.md step 0 lost its bash block");
  return m[1].replaceAll("<base>", "main");
}

/** The paths step 0's own commands list when a branch adds `files` over an empty base. */
async function listed(files: string[]): Promise<string[]> {
  const dir = await Deno.makeTempDir({ prefix: "merge-step0-" });
  try {
    const g = (...args: string[]) => run("git", args, dir, IDENTITY);
    await g("init", "-q", "-b", "main");
    await Deno.writeTextFile(`${dir}/README.md`, "base\n");
    await g("add", "README.md");
    await g("commit", "-qm", "base");
    await g("update-ref", "refs/remotes/origin/main", "HEAD");
    await g("checkout", "-qb", "feature");
    for (const f of files) {
      await Deno.mkdir(`${dir}/${f.slice(0, f.lastIndexOf("/") + 1) || "."}`, { recursive: true });
      await Deno.writeTextFile(`${dir}/${f}`, "x\n");
    }
    await g("add", "-A");
    await g("commit", "-qm", "work");
    const r = await run("bash", ["-c", step0Script()], dir, IDENTITY);
    assertEquals(r.code, 0, r.stderr);
    return r.stdout.split("\n").filter(Boolean).sort();
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("merge step 0: the files every /task branch commits are not instructions — it does not ask for them", async () => {
  assertEquals(
    await listed([
      ".specnaut/feature.json",
      ".specnaut/specs/001-demo/plan.md",
      ".specnaut/backlog.md",
      ".specnaut/backlog/001-demo.md",
      "src/app.ts",
    ]),
    [],
  );
});

Deno.test("merge step 0: what the next session runs under .specnaut/ is still shown", async () => {
  const judged = [
    ".specnaut/addenda/task/plan.md",
    ".specnaut/gates.yml",
    ".specnaut/memory/size-limits.md",
    ".specnaut/scripts/bash/land-feature.sh",
    ".specnaut/workflow.yml",
  ];
  assertEquals(await listed([...judged, ".specnaut/specs/001-demo/plan.md"]), judged);
});

Deno.test("auto-chain reads a workflow.yml change against origin's base, with no external diff", () => {
  assertStringIncludes(
    flat(phase("auto-chain").content),
    'base=$(git merge-base HEAD refs/remotes/origin/<base>) && git -c core.hooksPath=/dev/null diff --quiet --no-ext-diff --no-textconv "$base" HEAD -- .specnaut/workflow.yml',
  );
});
