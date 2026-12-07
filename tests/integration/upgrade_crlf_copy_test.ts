// cli#878: a project checked out under `core.autocrlf=true` before its folders carried a
// line-ending rule holds CRLF copies of the files Specnaut wrote. Each differs from the lock's hash
// by its CRs alone; read as the user's own edit, `upgrade` skipped it as customised and the hooks
// stayed broken however often it ran. A copy that differs only by CRLF is the file Specnaut wrote:
// upgrade rewrites it LF. A real edit, in the same CRLF checkout, is still kept.

import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { HARNESS_STATIC } from "../../src/templates_bundle.ts";
import { specnaut } from "./specnaut_cli.ts";

const crlf = (text: string) => text.replaceAll("\n", "\r\n");

/** A Claude Code project: one hook as an autocrlf checkout left it, one edited there too. */
async function bitten(parent: string): Promise<{ project: string; edited: string }> {
  const init = await specnaut(["init", "demo", "--no-git", "--backlog", "local"], parent);
  assertEquals(init.code, 0, init.stderr);
  const project = join(parent, "demo");
  const hooks = join(project, ".claude/hooks");
  await Deno.writeTextFile(
    join(hooks, "run-hook.sh"),
    crlf(await Deno.readTextFile(join(hooks, "run-hook.sh"))),
  );
  const prereqs = join(hooks, "check-backlog-prereqs.sh");
  const edited = crlf(`${await Deno.readTextFile(prereqs)}# my-app: our own note\n`);
  await Deno.writeTextFile(prereqs, edited);
  return { project, edited };
}

Deno.test("upgrade rewrites a CRLF copy of a file it wrote, and keeps a real edit", async () => {
  const parent = await Deno.makeTempDir({ prefix: "specnaut-crlf-copy-" });
  try {
    const { project, edited } = await bitten(parent);
    const run = await specnaut(["upgrade"], project);
    assertEquals(run.code, 0, run.stderr);
    const launcher = await Deno.readTextFile(join(project, ".claude/hooks/run-hook.sh"));
    assertEquals(launcher, HARNESS_STATIC.claude[".claude/hooks/run-hook.sh"].content);
    const prereqs = join(project, ".claude/hooks/check-backlog-prereqs.sh");
    assertEquals(await Deno.readTextFile(prereqs), edited);
  } finally {
    await Deno.remove(parent, { recursive: true });
  }
});
