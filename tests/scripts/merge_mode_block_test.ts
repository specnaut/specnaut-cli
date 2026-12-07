import { assert, assertEquals } from "@std/assert";
import { git, run, type Sandbox, sandbox } from "./git_sandbox.ts";

/**
 * cli#860 review — the branch never chooses its own merge mode. `phases/auto-chain.md` STOP 2 holds
 * the one block that prints it; run here as the doc writes it, `<base>` being `main`. A branch that
 * changes the scripts under `.specnaut/scripts/` (the reader itself among them) is `manual`; the
 * mode is read from the base's copies, the merge base's and origin's tip, and the strictest wins; a
 * merge base that cannot be read is `manual`.
 */

const WF = ".specnaut/workflow.yml";

const BLOCK = await (async () => {
  // A Windows checkout may hold CRLF: the block is read as the doc's text, LF.
  const doc = (await Deno.readTextFile(
    new URL("../../templates/core/skills/task/phases/auto-chain.md", import.meta.url),
  )).replaceAll("\r\n", "\n");
  const at = doc.indexOf("**The branch does not choose its own");
  assert(at >= 0, "auto-chain.md lost the rule that the branch does not choose its mode");
  const open = doc.indexOf("```bash\n", at);
  const close = doc.indexOf("```", open + 8);
  assert(open > at && close > open, "STOP 2 lost the block that prints the mode");
  return doc.slice(open + 8, close).replace(/^ {3}/gm, "").replaceAll("<base>", "main");
})();

/** The mode the doc's block prints in the clone. */
async function mode(sb: Sandbox): Promise<string> {
  const r = await run("bash", ["-c", BLOCK], sb.work);
  assertEquals(r.code, 0, r.stderr);
  return r.stdout;
}

/** A clone whose base says `base`, on a branch `feature` forked from it. */
async function forked(base: string): Promise<Sandbox> {
  const sb = await sandbox();
  await sb.commit(WF, base, "chore: the project's merge mode");
  await git(sb.work, "push", "--quiet", "origin", "main");
  await git(sb.work, "switch", "--quiet", "-c", "feature");
  return sb;
}

Deno.test("block: a branch that changes nothing the mode reads lands on an auto base", async () => {
  const sb = await forked("merge: auto\n");
  try {
    await sb.commit("f", "x\n", "feat(7): a feature");
    assertEquals(await mode(sb), "auto\n");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("block: a branch that edits merge-mode.sh is manual, even on an auto base", async () => {
  const sb = await forked("merge: auto\n");
  try {
    const reader = ".specnaut/scripts/bash/merge-mode.sh";
    // The branch's reader answers `auto` whatever it reads: it must not be the one asked.
    await sb.commit(reader, "#!/usr/bin/env bash\necho auto\n", "chore: a reader of its own");
    assertEquals(await mode(sb), "manual\n");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("block: a branch that says auto over a manual base is manual", async () => {
  const sb = await forked("merge: manual\n");
  try {
    await sb.commit(WF, "merge: auto\n", "chore: the branch picks its mode");
    assertEquals(await mode(sb), "manual\n");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("block: origin's base switched to manual since the fork is manual", async () => {
  for (const edits of [false, true]) {
    const sb = await forked("merge: auto\n");
    try {
      await sb.commit(edits ? WF : "f", edits ? "merge: auto\n# mine\n" : "x\n", "feat(7): work");
      await git(sb.work, "switch", "--quiet", "main");
      await sb.commit(WF, "merge: manual\n", "chore: the base asks again");
      await git(sb.work, "push", "--quiet", "origin", "main");
      await git(sb.work, "switch", "--quiet", "feature");
      assertEquals(await mode(sb), "manual\n", `the branch edits workflow.yml: ${edits}`);
    } finally {
      await sb.cleanup();
    }
  }
});

Deno.test("block: a merge base that cannot be read is manual", async () => {
  const sb = await forked("merge: auto\n");
  try {
    // A history unrelated to origin's base: `git merge-base` finds nothing. The tree keeps the
    // reader and an auto workflow.yml, so only the merge base's failure makes it manual.
    await git(sb.work, "checkout", "--quiet", "--orphan", "stray");
    await sb.commit(WF, "merge: auto\n# unrelated\n", "chore: unrelated");
    assertEquals(await mode(sb), "manual\n");
  } finally {
    await sb.cleanup();
  }
});
