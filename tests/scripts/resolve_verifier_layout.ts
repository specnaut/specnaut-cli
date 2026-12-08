import { join } from "@std/path";
import { toolsIn } from "../integration/hook_tools.ts";
import { git, run } from "./git_sandbox.ts";

/**
 * The folders the PATH check's table runs in (resolve_verifier_test.ts): a repository whose folders
 * hold a marker for every command the spellings run, `specnaut` stubs outside and beside it,
 * links across its edge both ways, a submodule holding a clone, two linked work trees outside it,
 * `.git` folders git would not open inside it and outside any repository, and a folder holding only
 * the real tools.
 */

/** Every name a script of the table runs, planted where a PATH entry it must not trust points. */
const EXTERNALS = "cat env git rm dirname readlink sed grep awk bash specnaut".split(" ");

/** The folders and files the cases name, all under one physical temp folder. */
export type Layout = {
  tmp: string;
  repo: string;
  /** The folder of the tree that holds a marker for every external, `specnaut` included. */
  bin: string;
  /** A submodule's work tree in the repository: its `.git` is a file, its git folder the top's. */
  submodule: string;
  /** A linked work tree of the repository, outside it: its `.git` is a file, `bin` holds markers. */
  worktree: string;
  /** A second linked work tree beside the first, `bin` holding markers too. */
  sibling: string;
  /** A repository inside the submodule: its `.git` is a folder. */
  clone: string;
  tools: string;
  /** The `specnaut` stub outside the repository, the one the launcher's probe hook runs. */
  outside: string;
  state: string;
  caseBlind: boolean;
};

/** Writes an executable `name` in `dir`, made first; returns its path. */
async function script(dir: string, name: string, body: string): Promise<string> {
  await Deno.mkdir(dir, { recursive: true });
  const file = join(dir, name);
  await Deno.writeTextFile(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

/** A `specnaut` that records the file it ran as and the PATH it was given. */
const stub = (l: { tmp: string }, dir: string) =>
  script(dir, "specnaut", `printf '%s\\n%s\\n' "$0" "$PATH" >'${join(l.tmp, "seen")}'`);

/** A marker for every external in `dir`: running one records its name. */
async function markers(tmp: string, dir: string) {
  for (const name of EXTERNALS) await script(dir, name, `echo ${name} >>'${join(tmp, "fired")}'`);
}

/** A repository with markers inside, stubs outside and beside it, and the tools. */
async function layout(tmp: string): Promise<Layout> {
  const repo = join(tmp, "repo");
  await Deno.mkdir(repo);
  await git(repo, "init", "--quiet");
  const bin = join(repo, "bin");
  await markers(tmp, bin);
  await markers(tmp, join(repo, "~", "bin"));
  // Stubs beside the repository (`<repo>-x`) and beside `lone/.git`, in no repository: real folders
  // holding a command, for the cases that keep them.
  await stub({ tmp }, join(tmp, "repo-x", "bin"));
  await stub({ tmp }, join(tmp, "lone", "bin"));
  const l: Layout = {
    tmp,
    repo,
    bin,
    ...await trees(tmp, repo),
    tools: await toolsIn(tmp, ["git", "readlink", "cat", "env", "rm", "dirname", "bash"]),
    outside: await stub({ tmp }, join(tmp, "outside", "real")),
    state: await stateFolder(tmp),
    caseBlind: await Deno.stat(join(tmp, "REPO", "bin")).then(() => true, ifMissing(false)),
  };
  await links(l);
  await unopened(l);
  return l;
}

/**
 * `.git` folders git would not open, each with a folder `deep` beside it: `stale/.git` and
 * `lone/.git` empty, `half/.git` holding a `HEAD` alone. `stale` and `half` are in the repository;
 * `lone` is in none.
 */
async function unopened(l: Layout) {
  for (const dir of [join(l.repo, "stale"), join(l.repo, "half"), join(l.tmp, "lone")]) {
    await Deno.mkdir(join(dir, ".git"), { recursive: true });
    await Deno.mkdir(join(dir, "deep"));
  }
  await Deno.writeTextFile(join(l.repo, "half", ".git", "HEAD"), "ref: refs/heads/main\n");
}

/**
 * The trees beside the repository's own: a submodule, two linked work trees outside the repository,
 * the first holding a folder `sub`, a repository inside the submodule, and a stub above that one.
 */
async function trees(tmp: string, repo: string) {
  const submodule = join(repo, "mod");
  const modules = join(repo, ".git", "modules");
  await Deno.mkdir(modules);
  await git(repo, "init", "--quiet", `--separate-git-dir=${join(modules, "mod")}`, submodule);
  await git(repo, "commit", "--quiet", "--allow-empty", "-m", "base");
  const worktree = join(tmp, "worktree");
  await git(repo, "worktree", "add", "--quiet", "--detach", worktree);
  await markers(tmp, join(worktree, "bin"));
  await Deno.mkdir(join(worktree, "sub"));
  const sibling = join(tmp, "sibling");
  await git(repo, "worktree", "add", "--quiet", "--detach", sibling);
  await markers(tmp, join(sibling, "bin"));
  const clone = join(submodule, "clone");
  await git(submodule, "init", "--quiet", clone);
  await stub({ tmp }, join(submodule, "bin"));
  return { submodule, worktree, sibling, clone };
}

/** An empty per-user state folder, the hooks' `XDG_STATE_HOME`. */
async function stateFolder(tmp: string): Promise<string> {
  const state = join(tmp, "state");
  await Deno.mkdir(state);
  return state;
}

/** The shell the spellings run in. */
export type Shells = { bash: string };

/** `fn` given a fresh layout under a physical temp folder, and the shell; then it is removed. */
export async function inLayout(fn: (l: Layout, shells: Shells) => Promise<void>) {
  const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "resolve-verifier-" }));
  try {
    const bash = (await run("bash", ["-c", "command -v bash"], tmp)).stdout.trim();
    await fn(await layout(tmp), { bash });
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
}

/**
 * Linked parents and folders, links across the repository's edge both ways (a folder of the tree
 * that is a link to one outside included, and a `git` outside that is a link to the tree's marker),
 * a chain, a dangler.
 */
async function links(l: Layout) {
  await Deno.symlink(l.repo, join(l.tmp, "alias"));
  await Deno.symlink(l.bin, join(l.tmp, "binlink"));
  await Deno.symlink(join(l.tmp, "nowhere"), join(l.tmp, "dangling"));
  await Deno.mkdir(join(l.tmp, "outside", "links"));
  await Deno.symlink(join(l.bin, "specnaut"), join(l.tmp, "outside", "links", "specnaut"));
  await Deno.mkdir(join(l.repo, "linkbin"));
  await Deno.symlink(l.outside, join(l.repo, "linkbin", "specnaut"));
  await Deno.symlink(join(l.tmp, "outside", "real"), join(l.repo, "outlink"));
  await Deno.mkdir(join(l.tmp, "outside", "gitlink"));
  await Deno.symlink(join(l.bin, "git"), join(l.tmp, "outside", "gitlink", "git"));
  const chain = join(l.tmp, "outside", "chain");
  await Deno.mkdir(chain);
  await Deno.symlink(l.outside, join(chain, "c2"));
  await Deno.symlink("c2", join(chain, "c1"));
  await Deno.symlink("../chain/c1", join(chain, "specnaut"));
}

/** The markers that ran, removed so the next run starts with none. */
export async function fired(l: Layout): Promise<string> {
  const file = join(l.tmp, "fired");
  const text = await Deno.readTextFile(file).catch(ifMissing(""));
  await Deno.remove(file).catch(ifMissing(undefined));
  return text;
}

/** A rejection handler: `value` when the file is not there; any other failure is the test's. */
export const ifMissing = <T>(value: T) => (e: unknown): T => {
  if (e instanceof Deno.errors.NotFound) return value;
  throw e;
};
