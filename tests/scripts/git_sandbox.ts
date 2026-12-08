import { DELIMITER, fromFileUrl, join } from "@std/path";
import { bashPath } from "../templates/hooks/hook_sandbox.ts";
import { git, type Run, run } from "./git_hermetic.ts";
import { withSpecnaut } from "./specnaut_shim.ts";

export { git, hermetic, type Run, run } from "./git_hermetic.ts";

/**
 * A throwaway clone with a bare `origin` whose HEAD is `main`, the merge scripts and the lock
 * installed under `.specnaut/` — the layout `base-branch.sh` and the scripts resolve against
 * (spec 042). Every command runs through argv, never a shell string.
 */

/** The smallest lock the scripts read: the local backend, the claude harness, no entries. */
const LOCK = "version: 2\nharness: claude\nbacklog_backend: local\nversion_scheme: semver\n" +
  "spec_backend: local\ntemplates_version: 0.0.1\nentries: {}\n";

const BASH_DIR = fromFileUrl(
  new URL("../../templates/core/specnaut/scripts/bash/", import.meta.url),
);
export const SCRIPTS = `_base_refs.sh _clean-path.sh _hooks_off.sh base-branch.sh
  epic-status.sh fold-fixups.sh land-feature.sh lfs-push.sh merge-mode.sh park-base.sh
  remove-spec.sh wip-audit.sh`.split(/\s+/);

/**
 * Each merge script run on main with no feature stops at a refusal of its own, past the sibling
 * lookup (a sibling unfound is 3, base-branch.sh, or 13, merge-hold.sh): its arguments, its exit,
 * and the stderr line of that refusal (fold-fixups.sh passes epic-status.sh's through). Exit 2 is
 * bash's own too, so the line is what tells the refusal apart (cli#728).
 */
export const REFUSALS_ON_BASE: Readonly<
  Record<string, { args: string[]; code: number; line: string }>
> = {
  "epic-status.sh": { args: [], code: 14, line: "not an epic branch" },
  "fold-fixups.sh": { args: [], code: 14, line: "not an epic branch" },
  "land-feature.sh": { args: [], code: 2, line: "land-feature: already on main" },
  "remove-spec.sh": {
    args: ["007-x"],
    code: 22,
    line: "remove-spec: skipped - no .specnaut/feature.json",
  },
};

/**
 * A shim's first bash line: `sub` is git's subcommand, past the `-c <key>=<value>` pairs a script
 * passes before it (fold-fixups.sh, remove-spec.sh and land-feature.sh run git with no hook).
 */
export const SKIP_C =
  'a=("$@"); i=0; while [ "${a[i]}" = -c ]; do i=$((i + 2)); done; sub="${a[i]}"\n';

export interface Sandbox {
  root: string;
  work: string;
  remote: string;
  /** Runs an installed script, as `bash .specnaut/scripts/bash/<name>` from the clone. */
  script(name: string, ...args: string[]): Promise<Run>;
  /** The same, with `git` on PATH replaced by a bash shim (not on Windows). */
  scriptWithGit(shim: string, name: string, ...args: string[]): Promise<Run>;
  /** `scriptWithGit`, `env` added to the script's environment (a user's exported variables). */
  scriptWithGitEnv(
    env: Record<string, string>,
    shim: string,
    name: string,
    ...args: string[]
  ): Promise<Run>;
  commit(file: string, content: string, ...message: string[]): Promise<string>;
  /** origin refuses every push until `<root>/allow` exists — a transient rejection. */
  refusePushes(): Promise<void>;
  cleanup(): Promise<void>;
}

/** A clone of an `origin` holding one commit on `main`, with origin/HEAD set. */
export async function sandbox(): Promise<Sandbox> {
  const root = await Deno.makeTempDir({ prefix: "specnaut-merge-scripts-" });
  const remote = join(root, "origin.git");
  const work = join(root, "work");
  await cloneOrigin(root, remote, work);
  await installScripts(work);
  return {
    root,
    work,
    remote,
    script: (name, ...args) => run("bash", [installed(name), ...args], work),
    scriptWithGit: (shim, name, ...args) => withGit(root, work, {}, shim, name, args),
    scriptWithGitEnv: (env, shim, name, ...args) => withGit(root, work, env, shim, name, args),
    commit: (file, content, ...message) => commit(work, file, content, message),
    refusePushes: () => refusePushes(root, remote),
    cleanup: () => Deno.remove(root, { recursive: true }),
  };
}

/** An installed script, as bash reads its path from the clone. */
function installed(name: string): string {
  return bashPath(join(".specnaut/scripts/bash", name));
}

/** A bare `origin` whose HEAD is `main`, and its clone at `work` holding one commit. */
async function cloneOrigin(root: string, remote: string, work: string): Promise<void> {
  await git(root, "init", "--quiet", "--bare", "-b", "main", remote);
  await git(root, "clone", "--quiet", remote, work);
  await git(work, "config", "user.name", "t");
  await git(work, "config", "user.email", "t@example.test");
  await git(work, "config", "commit.gpgsign", "false");
  await Deno.writeTextFile(join(work, "README.md"), "base\n");
  await git(work, "add", "README.md");
  await git(work, "commit", "--quiet", "-m", "base");
  await git(work, "push", "--quiet", "origin", "main");
  await git(work, "remote", "set-head", "origin", "main");
}

/** The merge scripts and the lock, committed and pushed. */
async function installScripts(work: string): Promise<void> {
  const dest = join(work, ".specnaut/scripts/bash");
  await Deno.mkdir(dest, { recursive: true });
  for (const s of SCRIPTS) await Deno.copyFile(join(BASH_DIR, s), join(dest, s));
  await Deno.writeTextFile(join(work, ".specnaut/installed.lock"), LOCK);
  // The installed scripts are the project's tooling, committed like any other file.
  await git(work, "add", ".specnaut");
  await git(work, "commit", "--quiet", "-m", "chore: install the scripts");
  await git(work, "push", "--quiet", "origin", "main");
}

async function commit(
  work: string,
  file: string,
  content: string,
  message: string[],
): Promise<string> {
  await Deno.mkdir(join(work, file, ".."), { recursive: true });
  await Deno.writeTextFile(join(work, file), content);
  await git(work, "add", file);
  await git(work, "commit", "--quiet", ...message.flatMap((m) => ["-m", m]));
  return await git(work, "rev-parse", "HEAD");
}

async function refusePushes(root: string, remote: string): Promise<void> {
  const hook = join(remote, "hooks/pre-receive");
  await Deno.writeTextFile(
    hook,
    `#!/bin/sh\n[ -f "${bashPath(root)}/allow" ] && exit 0\necho refused >&2\nexit 1\n`,
  );
  // Windows has no mode bits: Git for Windows runs a hook by its `#!` line.
  if (Deno.build.os !== "windows") await Deno.chmod(hook, 0o755);
}

/** `name` run from `work` with `git` on PATH a shim kept under `root`, and `env` added. */
async function withGit(
  root: string,
  work: string,
  env: Record<string, string>,
  shim: string,
  name: string,
  args: string[],
): Promise<Run> {
  // The shim stands in for git; `$REAL_GIT` is the one it wraps.
  const real = (await run("bash", ["-c", "command -v git"], work)).stdout.trim();
  const bin = join(root, "bin");
  await Deno.mkdir(bin, { recursive: true });
  await Deno.writeTextFile(join(bin, "git"), `#!/usr/bin/env bash\nREAL_GIT='${real}'\n${shim}\n`);
  await Deno.chmod(join(bin, "git"), 0o755);
  return run("bash", [installed(name), ...args], work, {
    ...env,
    PATH: `${bin}${DELIMITER}${withSpecnaut(Deno.env.get("PATH"))}`,
  });
}
