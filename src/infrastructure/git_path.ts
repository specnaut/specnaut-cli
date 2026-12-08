import * as posix from "@std/path/posix";
import * as windows from "@std/path/windows";
import { attempt } from "./fs_attempt.ts";
import { commonCheckouts, isGitFolder, linkedCheckouts } from "./git_checkouts.ts";
import { type FolderProbe, sameAs, SYSTEM_FOLDERS } from "./same_folder.ts";

/**
 * The PATH the binary starts git with: only the entries no checkout can supply a program from. git
 * is started by its bare name, so it is looked up on that PATH; an empty or a relative entry is
 * searched from the working folder, and an entry in the tree finds what a branch put there, so
 * either one could supply the `git` that reads an unvetted repository. The rule is the scripts'
 * (`entry_unsafe` in `_clean-path.sh`); where the landing refuses such a PATH, the binary drops the
 * entries, as the hooks' launcher does, and git is looked up on what is left. One table holds the two equal:
 * `tests/scripts/resolve_verifier_test.ts`.
 */

type Os = typeof Deno.build.os;
type PathApi = Pick<typeof posix, "dirname" | "join">;

const INSIDE = "is inside the repository";
const UNENTERABLE = "names a folder that cannot be entered";
/**
 * Absolute on Windows: a drive and its root (`C:\`), or a share (`\\host\share`). `\bin` hangs off
 * the current drive and `C:bin` off that drive's current folder, so neither is.
 */
const WINDOWS_ABSOLUTE = /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/;

/** A PATH entry left out of git's, and why. */
export type Dropped = { readonly entry: string; readonly why: string };

/**
 * git's PATH, the first entry left out of it (a git not found names it, `gitMissing`), the top of
 * the tree it was kept outside of, and every top of that tree (`treeTops`), which a program found
 * on it is judged against too.
 */
export type FilteredPath = {
  readonly kept: string;
  readonly dropped: Dropped | undefined;
  readonly top: string;
  readonly tops: readonly string[];
};

/**
 * `path`'s entries that cannot supply a program from the tree `cwd` is in, in their order, split
 * and joined on `os`'s separator, and the first entry left out.
 */
export function filterGitPath(path: string, cwd: string, os: Os = Deno.build.os): FilteredPath {
  const tops = treeTops(cwd, os);
  return { ...sortEntries(path, os, (entry) => entryUnsafe(entry, tops, os)), top: tops[0], tops };
}

function sortEntries(
  path: string,
  os: Os,
  unsafe: (entry: string) => string | undefined,
): Omit<FilteredPath, "top" | "tops"> {
  const separator = os === "windows" ? ";" : ":";
  const kept: string[] = [];
  let dropped: Dropped | undefined;
  for (const entry of path.split(separator)) {
    const why = unsafe(entry);
    if (why === undefined) kept.push(entry);
    else dropped ??= { entry, why };
  }
  return { kept: kept.join(separator), dropped };
}

/**
 * What a program that cannot be started is refused with: `missing`, then the first entry left out
 * and why, then the first file found on the PATH and refused (`programOnPath`), and why. The
 * program the user expects may sit on that entry, or be that file, and "not on the PATH" alone
 * would send them looking for it where it is.
 */
export function gitMissing(
  missing: string,
  dropped: Dropped | undefined,
  refused?: Dropped,
): string {
  const left = dropped === undefined
    ? ""
    : `; the entry "${dropped.entry}" was left out because it ${dropped.why}`;
  const not = refused === undefined
    ? ""
    : `; "${refused.entry}" was not started because it ${refused.why}`;
  return `${missing}${left}${not}`;
}

/** Why `entry` can supply a program from the tree whose tops are `tops`; undefined when it cannot. */
export function entryUnsafe(
  entry: string,
  tops: readonly string[],
  os: Os = Deno.build.os,
): string | undefined {
  return spellingUnsafe(entry, os) ?? entryInTree(entry, tops, os);
}

/** What the spelling alone says: empty, not absolute, or with a `.` or `..` component. */
export function spellingUnsafe(entry: string, os: Os = Deno.build.os): string | undefined {
  if (entry === "") return "is empty";
  const win = os === "windows";
  if (!(win ? WINDOWS_ABSOLUTE.test(entry) : entry.startsWith("/"))) {
    return "is not an absolute path";
  }
  const parts = entry.split(win ? /[\\/]/ : "/");
  return parts.some((p) => p === "." || p === "..") ? "has a . or .. component" : undefined;
}

/**
 * The top of the tree `cwd` is in, `tree_top` in the scripts: the nearest folder at or above it,
 * resolved, that holds a `.git` folder laid out as git's own (`isGitFolder`), found without git,
 * which is the program being looked up; any other `.git` folder is walked past, never a top. A
 * `.git` file (a submodule's, a linked work tree's) is walked through: the superproject's own
 * folders are the same checkout's, so its PATH entries are in too. With no `.git` folder above
 * one, the outermost folder holding a `.git` file. A bare repository holds none, so one nested
 * in a work tree has that tree's top, the wider of the two. With neither at or above (a bare
 * repository outside any work tree, or no repository) `cwd` itself, so its own folders count in.
 */
export function treeTop(cwd: string, os: Os = Deno.build.os): string {
  return treeTops(cwd, os)[0];
}

/**
 * The top of the tree `cwd` is in (`treeTop`), then the other checkouts of the repository each
 * `.git` file walked through belongs to (`linkedCheckouts`), and those the `.git` folder found
 * lists (`commonCheckouts`): a main checkout and its linked work trees are the same tree, wherever
 * they are. `tree_top` and its `tops` in the scripts.
 */
export function treeTops(cwd: string, os: Os = Deno.build.os): readonly string[] {
  const path = pathApi(os);
  const real = attempt(() => Deno.realPathSync(cwd)) ?? cwd;
  let top: string | undefined;
  const linked: string[] = [];
  for (const dir of upFrom(real, path)) {
    const git = path.join(dir, ".git");
    // The main checkout the `.git` folder names is `dir` itself: listed once.
    if (isGitFolder(git, path)) return [...new Set([dir, ...linked, ...commonCheckouts(git, os)])];
    if (attempt(() => Deno.statSync(path.join(dir, ".git")))?.isFile) {
      top = dir;
      linked.push(...linkedCheckouts(dir, os));
    }
  }
  return [...new Set([top ?? real, ...linked])];
}

/**
 * `entry_in_tree`: spelled in the tree, under any of `tops`, an entry is in it, since a link there points where the
 * branch says. Else the longest part of it that is there is resolved, every link followed, and
 * walked up the same way. A part that is there and is not a folder this process can enter (a file,
 * a dangling link) could be made one: it counts in.
 */
export function entryInTree(
  entry: string,
  tops: readonly string[],
  os: Os = Deno.build.os,
  fs: FolderProbe = SYSTEM_FOLDERS,
): string | undefined {
  const path = pathApi(os);
  const each = tops.map((top) => sameAs(top, fs));
  const isTop = (p: string) => each.some((is) => is(p));
  if (upFrom(entry, path).some(isTop)) return INSIDE;
  const there = upFrom(entry, path).find((p) => attempt(() => Deno.lstatSync(p)) !== undefined);
  const real = there === undefined ? undefined : attempt(() => fs.realPath(there));
  if (real === undefined || !attempt(() => fs.stat(real))?.isDirectory) return UNENTERABLE;
  return upFrom(real, path).some(isTop) ? INSIDE : undefined;
}

/** `p`, then every folder above it as it is spelled, up to its root. */
function upFrom(p: string, path: PathApi): string[] {
  const all = [p];
  for (let up = path.dirname(p); up !== all.at(-1); up = path.dirname(up)) all.push(up);
  return all;
}

const pathApi = (os: Os): PathApi => os === "windows" ? windows : posix;
