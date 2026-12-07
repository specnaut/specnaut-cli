// cli#878: a project Specnaut scaffolded, cloned with `core.autocrlf=true` (Git for Windows'
// default), still runs its hooks. Claude Code starts every hook with
// `/bin/sh .claude/hooks/run-hook.sh <hook>`, and /bin/sh stops on the first `\r`: with no rule for
// `.claude/hooks/`, the clone checks the launcher out as CRLF and no hook runs.
//
// The case runs the INSTALLED project end to end: a project from before the fix upgraded over the
// user's own root `.gitattributes`, upgraded again, committed, cloned under autocrlf, and its
// SubagentStart hook run as settings.json registers it. git converts on any platform when told to,
// so the case is red on macOS and Linux too without the rule; on windows-latest (ci.yml
// cross-smoke) it runs under Git Bash's /bin/sh, the shell Claude Code uses there.

import { assert, assertEquals, assertNotEquals, assertStringIncludes } from "@std/assert";
import { exists } from "@std/fs/exists";
import { join } from "@std/path";
import { exec, specnaut } from "./specnaut_cli.ts";

const WINDOWS = Deno.build.os === "windows";

/** The nested rule files cli#878 ships; a project scaffolded before it has neither. */
const RULES = [".claude/hooks/.gitattributes", ".claude/scripts/.gitattributes"];

/**
 * The user's own root file, with an `eol=crlf` rule for every `.sh` the nested files must win over,
 * a CR of its own and no final newline: any rewrite, merge or normalisation would show.
 */
const USER_ATTRIBUTES = "# my-app\r\n*.png binary\r\n*.sh text eol=crlf";

/** What the hook is handed: only a run that reached log-subagent.sh can write these to its log. */
const PROBE = { session_id: "s-878", agent_type: "lf-probe" };

/** Git Bash reads `C:/x`; a `\` there is an escape. Elsewhere unchanged. */
const shellPath = (p: string) => WINDOWS ? p.replaceAll("\\", "/") : p;

/**
 * The environment git and the hook get: this process's, minus every `GIT_*` (a run from inside a
 * git hook would otherwise reach the enclosing repository through GIT_DIR or GIT_INDEX_FILE), and
 * no system or global config, so the runner's own `core.autocrlf` decides nothing.
 */
function isolated(home: string): Record<string, string> {
  const env = Object.fromEntries(
    Object.entries(Deno.env.toObject()).filter(([k]) => !k.toUpperCase().startsWith("GIT_")),
  );
  return { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(home, "gitconfig") };
}

async function git(home: string, cwd: string, ...args: string[]): Promise<string> {
  const id = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
  const r = await exec("git", [...id, ...args], cwd, { env: isolated(home), clearEnv: true });
  assertEquals(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

/** `rel`'s entry (its key line and the indented lines under it) dropped from the lock. */
function dropLockEntry(lock: string, rel: string): string {
  const lines = lock.split("\n");
  const start = lines.indexOf(`  ${rel}:`);
  if (start < 0) return lock;
  let end = start + 1;
  while (end < lines.length && lines[end].startsWith("    ")) end++;
  return [...lines.slice(0, start), ...lines.slice(end)].join("\n");
}

/** A Claude Code project as a release before cli#878 left it, beside the user's root file. */
async function projectBeforeTheRule(parent: string): Promise<string> {
  const init = await specnaut(["init", "demo", "--no-git", "--backlog", "local"], parent);
  assertEquals(init.code, 0, init.stderr);
  const project = join(parent, "demo");
  const lockPath = join(project, ".specnaut/installed.lock");
  let lock = await Deno.readTextFile(lockPath);
  for (const rel of RULES) {
    await Deno.remove(join(project, rel));
    const dropped = dropLockEntry(lock, rel);
    assertNotEquals(dropped, lock, `the lock has no entry for ${rel}`);
    lock = dropped;
  }
  await Deno.writeTextFile(lockPath, lock);
  await Deno.writeTextFile(join(project, ".gitattributes"), USER_ATTRIBUTES);
  return project;
}

/** Upgrade installs both rules and leaves the root file alone; a second upgrade changes nothing. */
async function upgradeTwice(project: string): Promise<void> {
  const first = await specnaut(["upgrade"], project);
  assertEquals(first.code, 0, first.stderr);
  for (const rel of RULES) {
    assert(await exists(join(project, rel)), `upgrade did not install ${rel}`);
  }
  const second = await specnaut(["upgrade"], project);
  assertEquals(second.code, 0, second.stderr);
  assertStringIncludes(second.stdout, "already up to date");
  assertEquals(await Deno.readTextFile(join(project, ".gitattributes")), USER_ATTRIBUTES);
}

/** `project` committed as written, then cloned beside it under autocrlf: the clone's path. */
async function cloneUnderAutocrlf(parent: string, project: string): Promise<string> {
  await git(parent, project, "init", "-q");
  await git(parent, project, "-c", "core.autocrlf=false", "add", "-A");
  await git(parent, project, "commit", "-q", "-m", "init");
  await git(parent, parent, "clone", "-q", "-c", "core.autocrlf=true", project, "clone");
  return join(parent, "clone");
}

/** The checkout converted (a file no rule covers is CRLF), and no script in the two folders. */
async function assertScriptsLf(clone: string): Promise<void> {
  assertStringIncludes(await Deno.readTextFile(join(clone, "AGENTS.md")), "\r\n");
  const crlf: string[] = [];
  for (const dir of [".claude/hooks", ".claude/scripts"]) {
    for await (const e of Deno.readDir(join(clone, dir))) {
      if (!e.isFile || !e.name.endsWith(".sh")) continue;
      if ((await Deno.readTextFile(join(clone, dir, e.name))).includes("\r")) crlf.push(e.name);
    }
  }
  assertEquals(crlf, [], "checked out with CRLF");
}

/** SubagentStart, exactly as settings.json registers it, through the shell the harness uses. */
async function runSubagentStart(parent: string, clone: string): Promise<void> {
  const settings = JSON.parse(await Deno.readTextFile(join(clone, ".claude/settings.json")));
  const command: string = settings.hooks.SubagentStart[0].hooks[0].command;
  assert(command.startsWith("/bin/sh "), command);
  const env = { ...isolated(parent), CLAUDE_PROJECT_DIR: shellPath(clone) };
  const stdin = JSON.stringify(PROBE);
  const run = await exec("bash", ["-c", command], clone, { env, clearEnv: true, stdin });
  assertEquals(run.code, 0, run.stderr);
  const log = await Deno.readTextFile(join(clone, ".specnaut/logs/agents.jsonl")).catch((e) => {
    if (e instanceof Deno.errors.NotFound) return "";
    throw e;
  });
  for (const mark of Object.values(PROBE)) {
    assertStringIncludes(
      log,
      mark,
      `the hook did not log this run (is jq on the PATH?) ${run.stderr}`,
    );
  }
}

Deno.test("a scaffolded project cloned under core.autocrlf=true keeps its hooks LF and runs them", async () => {
  const parent = await Deno.realPath(await Deno.makeTempDir({ prefix: "specnaut-autocrlf-" }));
  try {
    const project = await projectBeforeTheRule(parent);
    await upgradeTwice(project);
    const clone = await cloneUnderAutocrlf(parent, project);
    await assertScriptsLf(clone);
    await runSubagentStart(parent, clone);
  } finally {
    await Deno.remove(parent, { recursive: true });
  }
});
