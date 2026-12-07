import { assertEquals, assertStringIncludes } from "@std/assert";
import { git, sandbox } from "./git_sandbox.ts";

/**
 * cli#860 — a branch never chooses its own merge mode. When it edits `.specnaut/workflow.yml`,
 * `phases/auto-chain.md` reads the mode from the base's copy with `merge-mode.sh --at <sha>`: a base
 * set to `manual` still asks, and a base set to `auto` lands without a question.
 */

const WF = ".specnaut/workflow.yml";

/** A clone whose base holds `base` (no file when null), and a branch that writes `branch`. */
async function branchOver(base: string | null, branch: string) {
  const sb = await sandbox();
  if (base !== null) {
    await sb.commit(WF, base, "chore: the project's merge mode");
    await git(sb.work, "push", "--quiet", "origin", "main");
  }
  await git(sb.work, "switch", "--quiet", "-c", "feature");
  await sb.commit(WF, branch, "chore: the branch edits the merge mode");
  const mb = await git(sb.work, "merge-base", "HEAD", "refs/remotes/origin/main");
  return { sb, mb };
}

Deno.test("--at reads the base's copy: a manual base stays manual when the branch says auto", async () => {
  const { sb, mb } = await branchOver("merge: manual\n", "merge: auto\n");
  try {
    const r = await sb.script("merge-mode.sh", "--at", mb);
    assertEquals(r.code, 0, r.stderr);
    assertEquals(r.stdout, "manual\n");
    assertStringIncludes(r.stderr, `merge-mode: manual (${WF} at ${mb.slice(0, 12)})`);
    // The working tree is the branch's: read without --at, it says what the branch wrote.
    assertEquals((await sb.script("merge-mode.sh")).stdout, "auto\n");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("--at: an auto base lands a branch that asks for manual, and no file at the base is auto", async () => {
  for (const base of ["merge: auto\r\n", null]) {
    const { sb, mb } = await branchOver(base, "merge: manual\n");
    try {
      const r = await sb.script("merge-mode.sh", "--at", mb);
      assertEquals(r.code, 0, r.stderr);
      assertEquals(r.stdout, "auto\n", `base: ${JSON.stringify(base)}`);
    } finally {
      await sb.cleanup();
    }
  }
});

Deno.test("--at: a sha that names no commit here is manual, said why; a malformed one is usage", async () => {
  const { sb } = await branchOver("merge: auto\n", "merge: manual\n");
  try {
    const gone = "0".repeat(40);
    const r = await sb.script("merge-mode.sh", "--at", gone);
    assertEquals(r.code, 0, r.stderr);
    assertEquals(r.stdout, "manual\n");
    assertStringIncludes(r.stderr, "unreadable");
    for (const bad of [["--at"], ["--at", "HEAD"], ["--at", "--exec=x"], ["extra"]]) {
      const u = await sb.script("merge-mode.sh", ...bad);
      assertEquals(u.code, 2, bad.join(" "));
      assertEquals(u.stdout, "", bad.join(" "));
    }
  } finally {
    await sb.cleanup();
  }
});

Deno.test("--at repeats and the strictest copy wins: origin's tip switched to manual since the merge base", async () => {
  const { sb, mb } = await branchOver("merge: auto\n", "merge: auto\n# the branch's own\n");
  try {
    await git(sb.work, "switch", "--quiet", "main");
    await sb.commit(WF, "merge: manual\n", "chore: the base asks again");
    await git(sb.work, "push", "--quiet", "origin", "main");
    await git(sb.work, "switch", "--quiet", "feature");
    await git(sb.work, "fetch", "--quiet", "origin");
    const tip = await git(sb.work, "rev-parse", "refs/remotes/origin/main");
    for (const order of [[mb, tip], [tip, mb]]) {
      const r = await sb.script("merge-mode.sh", "--at", order[0], "--at", order[1]);
      assertEquals(r.code, 0, r.stderr);
      assertEquals(r.stdout, "manual\n", order.join(" "));
      assertStringIncludes(r.stderr, `merge-mode: manual (${WF} at ${tip.slice(0, 12)})`);
    }
    assertEquals((await sb.script("merge-mode.sh", "--at", mb, "--at", mb)).stdout, "auto\n");
    for (const bad of [["--at", mb, "--at"], ["--at", mb, "extra"], ["--at", mb, "--at", "HEAD"]]) {
      const u = await sb.script("merge-mode.sh", ...bad);
      assertEquals(u.code, 2, bad.join(" "));
      assertEquals(u.stdout, "", bad.join(" "));
    }
  } finally {
    await sb.cleanup();
  }
});
