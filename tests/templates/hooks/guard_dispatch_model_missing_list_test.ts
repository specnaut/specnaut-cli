import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { HOOKS_DIR, makeRepo, payload, runHook, type Sandbox, sandbox } from "./hook_sandbox.ts";
import { assertSkipped } from "./skipped.ts";

/**
 * guard-dispatch-model.sh without `_agents.txt` (cli#768) cannot tell a
 * Specnaut agent from the user's own. That is the hook unable to run, not a
 * violation, so the dispatch goes through with one warning naming the list
 * and its repair (cli#859): refusing it left an unattended agent unable to
 * dispatch at all. The hook runs from a copy of the hooks directory with the
 * list removed; the control run, with the list put back, is silent, so the
 * warning is the missing list's and nothing else's.
 */

/** A copy of the hooks directory holding the hook and its library, and no `_agents.txt`. */
async function hooksWithoutList(sb: Sandbox): Promise<string> {
  const hooksDir = join(sb.dir, "hooks");
  await Deno.mkdir(hooksDir);
  for (const f of ["guard-dispatch-model.sh", "_guard.sh", "_clean-path.sh"]) {
    await Deno.copyFile(join(HOOKS_DIR, f), join(hooksDir, f));
  }
  return hooksDir;
}

/** The hook, run from `hooksDir`, on a dispatch of the user's `my-helper` with a model override. */
async function dispatchMyHelper(sb: Sandbox, repo: string, hooksDir: string) {
  const input = await payload("claude", "pre_tool_use_agent", {
    cwd: repo,
    tool_input: { subagent_type: "my-helper", model: "haiku" },
  });
  return runHook(sb, "guard-dispatch-model.sh", "claude", input, { hooksDir });
}

Deno.test("guard-dispatch-model lets an override through, warning, when _agents.txt is missing", async () => {
  const sb = await sandbox();
  try {
    const repo = await makeRepo(sb, { mode: "auto" });
    const hooksDir = await hooksWithoutList(sb);
    const r = await dispatchMyHelper(sb, repo, hooksDir);
    assertSkipped(
      r,
      "guard-dispatch-model",
      /_agents\.txt is missing, so 'my-helper' was not checked - run specnaut upgrade to restore it$/m,
    );
    // The control: the same copy with the list back allows a non-Specnaut override.
    await Deno.copyFile(join(HOOKS_DIR, "_agents.txt"), join(hooksDir, "_agents.txt"));
    const control = await dispatchMyHelper(sb, repo, hooksDir);
    assertEquals(control.code, 0, `with the list, the override is allowed: ${control.stderr}`);
    assert(control.stderr === "", control.stderr);
  } finally {
    await sb.cleanup();
  }
});
