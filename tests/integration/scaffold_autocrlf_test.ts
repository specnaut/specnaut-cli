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

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { exists } from "@std/fs/exists";
import { fromFileUrl, join } from "@std/path";

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));
const WINDOWS = Deno.build.os === "windows";

/** The nested rule files cli#878 ships; a project scaffolded before it has neither. */
const RULES = [".claude/hooks/.gitattributes", ".claude/scripts/.gitattributes"];

/**
 * The user's own root file, with an `eol=crlf` rule for every `.sh` the nested files must win over,
 * a CR of its own and no final newline: any rewrite, merge or normalisation would show.
 */
const USER_ATTRIBUTES = "# my-app\r\n*.png binary\r\n*.sh text eol=crlf";

/** Git Bash reads `C:/x`; a `\` there is an escape. Elsewhere unchanged. */
const shellPath = (p: string) => WINDOWS ? p.replaceAll("\\", "/") : p;

async function exec(cmd: string, args: string[], cwd: string, opts: {
  env?: Record<string, string>;
  stdin?: string;
} = {}) {
  const child = new Deno.Command(cmd, {
    args,
    cwd,
    env: opts.env,
    stdin: opts.stdin === undefined ? "null" : "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  if (opts.stdin !== undefined) {
    const writer = child.stdin.getWriter();
    await writer.write(new TextEncoder().encode(opts.stdin));
    await writer.close();
  }
  const { code, stdout, stderr } = await child.output();
  const dec = new TextDecoder();
  return { code, stdout: dec.decode(stdout), stderr: dec.decode(stderr) };
}

const specnaut = (args: string[], cwd: string) =>
  exec("deno", [
    "run",
    "--allow-read",
    "--allow-write",
    "--allow-run",
    "--allow-env",
    MAIN,
    ...args,
  ], cwd);

/** git with no system or global config: the runner's own `core.autocrlf` must not decide a case. */
async function git(home: string, cwd: string, ...args: string[]): Promise<string> {
  const r = await exec(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    cwd,
    {
      env: { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(home, "gitconfig") },
    },
  );
  assertEquals(r.code, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

/** Drop `rel`'s entry (its key line and the indented lines under it) from the lock, if it has one. */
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
    await Deno.remove(join(project, rel)).catch((e) => {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    });
    lock = dropLockEntry(lock, rel);
  }
  await Deno.writeTextFile(lockPath, lock);
  await Deno.writeTextFile(join(project, ".gitattributes"), USER_ATTRIBUTES);
  return project;
}

/** Every script directly in `dir`: the files the rule names, and the shell would stop on a CR in. */
async function scriptsIn(dir: string): Promise<string[]> {
  const out: string[] = [];
  for await (const e of Deno.readDir(dir)) {
    if (e.isFile && e.name.endsWith(".sh")) out.push(join(dir, e.name));
  }
  return out;
}

Deno.test("a scaffolded project cloned under core.autocrlf=true keeps its hooks LF and runs them", async () => {
  const parent = await Deno.realPath(await Deno.makeTempDir({ prefix: "specnaut-autocrlf-" }));
  try {
    const project = await projectBeforeTheRule(parent);

    const first = await specnaut(["upgrade"], project);
    assertEquals(first.code, 0, first.stderr);
    for (const rel of RULES) {
      assert(await exists(join(project, rel)), `upgrade did not install ${rel}`);
    }
    const second = await specnaut(["upgrade"], project);
    assertEquals(second.code, 0, second.stderr);
    assertStringIncludes(second.stdout, "already up to date");
    assertEquals(await Deno.readTextFile(join(project, ".gitattributes")), USER_ATTRIBUTES);

    await git(parent, project, "init", "-q");
    await git(parent, project, "-c", "core.autocrlf=false", "add", "-A");
    await git(parent, project, "commit", "-q", "-m", "init");
    await git(parent, parent, "clone", "-q", "-c", "core.autocrlf=true", project, "clone");
    const clone = join(parent, "clone");

    // The checkout did convert: a file no rule covers came out CRLF.
    assertStringIncludes(await Deno.readTextFile(join(clone, "AGENTS.md")), "\r\n");
    const crlf: string[] = [];
    for (const dir of [".claude/hooks", ".claude/scripts"]) {
      for (const file of await scriptsIn(join(clone, dir))) {
        if ((await Deno.readTextFile(file)).includes("\r")) crlf.push(file);
      }
    }
    assertEquals(crlf, [], "checked out with CRLF");

    // SubagentStart, exactly as settings.json registers it, through the shell the harness uses.
    const settings = JSON.parse(await Deno.readTextFile(join(clone, ".claude/settings.json")));
    const command: string = settings.hooks.SubagentStart[0].hooks[0].command;
    assert(command.startsWith("/bin/sh "), command);
    const run = await exec("bash", ["-c", command], clone, {
      env: { CLAUDE_PROJECT_DIR: shellPath(clone) },
      stdin: JSON.stringify({ session_id: "s-878", agent_type: "lf-probe" }),
    });
    assertEquals(run.code, 0, run.stderr);
    const log = join(clone, ".specnaut/logs/agents.jsonl");
    assert(await exists(log), `the hook did not run: ${run.stderr}`);
    assertStringIncludes(await Deno.readTextFile(log), "start");
  } finally {
    await Deno.remove(parent, { recursive: true });
  }
});
