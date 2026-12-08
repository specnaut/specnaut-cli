import * as posix from "@std/path/posix";
import * as windows from "@std/path/windows";
import { attempt } from "./fs_attempt.ts";

/**
 * The checkouts of one repository as the PATH rule finds them, without git, which is the program
 * being looked up: `linked_tops` in the scripts' `_clean-path.sh`, which this reads alike. One
 * table holds the two equal: `tests/scripts/tree_tops_test.ts`.
 */

type Os = typeof Deno.build.os;

/** `<folder>/.git`, the folder named: how git spells a checkout's git folder or file. */
const DOT_GIT = { posix: /^(.+)\/\.git$/s, windows: /^(.+)[\\/]\.git$/s };

/**
 * Whether `git` is laid out as git's own folder: `HEAD` a file, `objects/` and `refs/` folders.
 * Git opens no other as a repository, so a folder named `.git` that lacks one ends no tree.
 */
export function isGitFolder(git: string, path: Pick<typeof posix, "join">): boolean {
  const at = (name: string) => attempt(() => Deno.statSync(path.join(git, name)));
  return at("HEAD")?.isFile === true && at("objects")?.isDirectory === true &&
    at("refs")?.isDirectory === true;
}

/**
 * The checkouts of the repository whose `.git` file is in `dir` (`commonCheckouts`): `linked_tops`.
 * `gitdir:` is relative to `dir`, `commondir` to that git folder; with no `commondir`, the git
 * folder is the common one. Each is joined as spelled and resolved by the file system, never folded
 * by hand. A file missing, unreadable or malformed adds none.
 */
export function linkedCheckouts(dir: string, os: Os): string[] {
  const path = os === "windows" ? windows : posix;
  const gitdir = gitdirOf(path.join(dir, ".git"));
  if (gitdir === undefined) return [];
  const common = commonFolder(relativeTo(dir, gitdir, os), os);
  return common === undefined ? [] : commonCheckouts(common, os);
}

/**
 * The checkouts of common git folder `common`, `common_tops`: its main checkout and each linked
 * work tree its `worktrees/` lists (`workTree`). `common` must be laid out as git's own; a
 * submodule's git folder, in its superproject's `.git/modules/`, names no main checkout.
 */
export function commonCheckouts(common: string, os: Os): string[] {
  const path = os === "windows" ? windows : posix;
  if (!isGitFolder(common, path)) return [];
  // The scripts' glob passes over a name led by a dot; git names no work tree so.
  const listed = attempt(() => [...Deno.readDirSync(path.join(common, "worktrees"))]) ?? [];
  const trees = listed.filter((w) => !w.name.startsWith("."))
    .map((w) => workTree(path.join(common, "worktrees", w.name), os));
  return [checkoutOf(common, os), ...trees].filter((c): c is string =>
    c !== undefined && !isRoot(c, os)
  );
}

/**
 * `work_tree`: the real path of the work tree git folder `admin` lists, when its `gitdir` names it
 * as git spells it, `<folder>/.git` relative to `admin`, and that folder's `.git` file names
 * `admin` back, as git checks it. A stale entry, naming a folder that is no longer that work tree,
 * is none; nor is a path holding a newline, which the scripts would read as two.
 */
function workTree(admin: string, os: Os): string | undefined {
  const line = gitLine(`${admin}/gitdir`);
  const folder = line === undefined ? undefined : checkoutOf(relativeTo(admin, line, os), os);
  const real = folder === undefined ? undefined : attempt(() => Deno.realPathSync(folder));
  if (real === undefined || real.includes("\n")) return undefined;
  const back = gitdirOf(`${real}/.git`);
  const named = back === undefined ? undefined : realPath(relativeTo(real, back, os));
  return named !== undefined && named === realPath(admin) ? real : undefined;
}

/**
 * The real path of the common folder of git folder `git`: the one its `commondir` names, else
 * itself; undefined when that file is there and cannot be read.
 */
function commonFolder(git: string, os: Os): string | undefined {
  const file = `${git}/commondir`;
  const named = attempt(() => Deno.statSync(file)) === undefined ? git : gitLine(file);
  return named === undefined
    ? undefined
    : attempt(() => Deno.realPathSync(relativeTo(git, named, os)));
}

/** The checkout `<folder>/.git` names, as git spells it. */
function checkoutOf(git: string, os: Os): string | undefined {
  return DOT_GIT[os === "windows" ? "windows" : "posix"].exec(git)?.[1];
}

/** Whether `folder` is the root: every folder would be in the tree. */
function isRoot(folder: string, os: Os): boolean {
  const real = realPath(folder);
  return real !== undefined && real === (os === "windows" ? windows : posix).parse(real).root;
}

const realPath = (p: string) => attempt(() => Deno.realPathSync(p));

/** The folder a `.git` file names on its `gitdir:` line, as spelled. */
const gitdirOf = (file: string) => /^gitdir: (.+)$/s.exec(gitLine(file) ?? "")?.[1];

/** `p` relative to folder `base` unless it is absolute, joined as spelled. */
function relativeTo(base: string, p: string, os: Os): string {
  return (os === "windows" ? windows : posix).isAbsolute(p) ? p : `${base}/${p}`;
}

/**
 * The first line of `file`, the CR of a CRLF end (any one control character, as the scripts cut
 * it) and every trailing `/` cut; undefined when it is not a file this process can read, or the
 * line is empty.
 */
function gitLine(file: string): string | undefined {
  if (attempt(() => Deno.statSync(file))?.isFile !== true) return undefined;
  const text = attempt(() => Deno.readTextFileSync(file));
  const line = text?.split("\n")[0].replace(/\p{Cc}$/u, "").replace(/\/+$/, "");
  return line === "" ? undefined : line;
}
