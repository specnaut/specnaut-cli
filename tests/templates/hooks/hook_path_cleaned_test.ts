import { assertEquals } from "@std/assert";
import { DELIMITER, fromFileUrl, join } from "@std/path";
import { HOOKS_DIR, makeRepo, type Sandbox, sandbox } from "./hook_sandbox.ts";

/**
 * The launcher hands every hook the session's PATH back, so a hook that is not a guard cleans it
 * itself before its first lookup: the backlog check at SessionStart and the subagent ledger. Each
 * run plants every command either one looks up in an entry inside the project, first on the PATH;
 * none of them may run.
 */

const CLAUDE_HOOKS = fromFileUrl(
  new URL("../../../templates/harness-specific/claude/hooks/", import.meta.url),
);
const PLANTED = ["awk", "gh", "glab", "mkdir", "date", "cat", "jq", "tr"];

/** A project on the github backend with both hook folders laid out as `specnaut init` does. */
async function installed(sb: Sandbox): Promise<string> {
  const repo = await makeRepo(sb);
  await Deno.writeTextFile(join(repo, ".specnaut", "installed.lock"), "backlog_backend: github\n");
  for (
    const [from, to, files] of [
      [CLAUDE_HOOKS, ".claude", ["run-hook.sh", "_clean-path.sh", "check-backlog-prereqs.sh"]],
      [HOOKS_DIR, ".specnaut", ["log-subagent.sh", "_clean-path.sh"]],
    ] as const
  ) {
    await Deno.mkdir(join(repo, to, "hooks"), { recursive: true });
    for (const f of files) await Deno.copyFile(join(from, f), join(repo, to, "hooks", f));
  }
  const bin = join(repo, "bin");
  await Deno.mkdir(bin);
  for (const name of PLANTED) {
    const body = `#!/bin/sh\necho ${name} >>'${join(sb.dir, "fired")}'\nexit 0\n`;
    await Deno.writeTextFile(join(bin, name), body, { mode: 0o755 });
  }
  return repo;
}

/** `hook` started by the launcher as settings.json registers it, the planted entry first. */
async function launch(sb: Sandbox, repo: string, hook: string, ...args: string[]) {
  const out = await new Deno.Command("/bin/sh", {
    args: [join(repo, ".claude", "hooks", "run-hook.sh"), join(repo, hook), ...args],
    cwd: repo,
    env: {
      ...sb.env,
      CLAUDE_PROJECT_DIR: repo,
      PATH: `${join(repo, "bin")}${DELIMITER}${sb.env.PATH}`,
    },
    clearEnv: true,
    stdin: "null",
  }).output();
  return { code: out.code, stderr: new TextDecoder().decode(out.stderr) };
}

for (
  const [hook, args] of [
    [".claude/hooks/check-backlog-prereqs.sh", []],
    [".specnaut/hooks/log-subagent.sh", ["start"]],
  ] as const
) {
  Deno.test({
    name: `${hook} looks no command up in the project before the PATH is cleaned`,
    ignore: Deno.build.os === "windows", // the stubs need POSIX exec bits
    fn: async () => {
      const sb = await sandbox();
      try {
        const repo = await installed(sb);
        const r = await launch(sb, repo, hook, ...args);
        assertEquals(r.code, 0, r.stderr);
        const fired = await Deno.readTextFile(join(sb.dir, "fired")).catch(() => "");
        assertEquals(fired, "", "a command planted in the project ran");
      } finally {
        await sb.cleanup();
      }
    },
  });
}
