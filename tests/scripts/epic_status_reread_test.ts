import { assert, assertEquals } from "@std/assert";
import { git, sandbox } from "./git_sandbox.ts";

/**
 * cli#863 — `epic-status.sh` exit 3 (the base unknown) is repaired by re-reading the base from
 * origin, with the two commands merge.md step 1 writes, then running it once more.
 */

Deno.test("epic-status exit 3: merge.md's re-read of the base makes the next run read the branch", async () => {
  const sb = await sandbox();
  try {
    await git(sb.work, "switch", "--quiet", "-c", "epic");
    await sb.commit("a", "a\n", "feat(T01): a (#51)", "Epic: #50");
    // No origin/HEAD and, isolated from the user's config, no init.defaultBranch.
    await git(sb.work, "remote", "set-head", "origin", "--delete");
    assertEquals((await sb.script("epic-status.sh")).code, 3);
    const doc = (await Deno.readTextFile(
      new URL("../../templates/core/skills/task/phases/merge.md", import.meta.url),
    )).replace(/\s+/g, " ");
    const step = doc.slice(doc.indexOf("**15** — the history could not be read"));
    const cmds = [...step.matchAll(/`git -c core\.hooksPath=\/dev\/null ([^`]+)`/g)]
      .slice(0, 2).map((m) => m[1].replaceAll("<base>", "main").split(" "));
    assertEquals(cmds.map((c) => c.slice(0, 2).join(" ")), ["fetch origin", "remote set-head"]);
    for (const c of cmds) await git(sb.work, ...c);
    const again = await sb.script("epic-status.sh");
    assertEquals(again.code, 0, again.stderr);
    assert(/^EPIC #50$/m.test(again.stdout), again.stdout);
  } finally {
    await sb.cleanup();
  }
});
