import * as posix from "@std/path/posix";
import * as windows from "@std/path/windows";
import { attempt, type Dropped, entryInTree } from "./git_path.ts";

type Os = typeof Deno.build.os;
type PathApi = Pick<typeof posix, "dirname" | "join" | "isAbsolute">;

/** What the file system says of a PATH hit: the file it resolves to, or why it is refused. */
export type Resolved = { readonly file: string } | { readonly refused: Dropped };

/** The links a hit may be reached through, as the kernel's own limit on a path's resolution. */
export const MAX_LINKS = 40;

const LINK_IN_TREE = "is a link inside the repository";
const IN_TREE = "is inside the repository";
const TOO_MANY = `is reached through more than ${MAX_LINKS} links`;

/**
 * `file`, a PATH hit, resolved on the real file system against the tree whose top is `top`;
 * undefined when it is no program this process could start. Its links are followed one at a time,
 * and one whose own folder is inside the tree refuses it: that link points wherever a branch says,
 * whatever the link before it. The file itself is then resolved once, every test made on that one
 * string, and refused when it lies inside the tree. A file that does not resolve is not taken:
 * its spelling is never used in its place.
 */
export function resolvedProgram(file: string, top: string, os: Os): Resolved | undefined {
  const api: PathApi = os === "windows" ? windows : posix;
  const refused = linkRefused(file, top, os, api);
  if (refused !== undefined) return { refused };
  const real = attempt(() => Deno.realPathSync(file));
  if (real === undefined || !isProgramFile(real, os === "windows")) return undefined;
  if (entryInTree(api.dirname(real), top, os) !== undefined) {
    return { refused: { entry: real, why: IN_TREE } };
  }
  return { file: real };
}

/** The first link on `file`'s way whose folder is inside the tree, or a chain past the limit. */
function linkRefused(file: string, top: string, os: Os, api: PathApi): Dropped | undefined {
  let at = file;
  for (let links = 0;; links++) {
    if (attempt(() => Deno.lstatSync(at))?.isSymlink !== true) return undefined;
    if (links === MAX_LINKS) return { entry: file, why: TOO_MANY };
    const folder = attempt(() => Deno.realPathSync(api.dirname(at)));
    if (folder === undefined || entryInTree(folder, top, os) !== undefined) {
      return { entry: at, why: LINK_IN_TREE };
    }
    const target = Deno.readLinkSync(at);
    at = api.isAbsolute(target) ? target : api.join(api.dirname(at), target);
  }
}

/** A file, followed through its links, that this process could execute (any x bit on POSIX). */
function isProgramFile(file: string, win: boolean): boolean {
  const info = attempt(() => Deno.statSync(file));
  return info?.isFile === true && (win || ((info.mode ?? 0) & 0o111) !== 0);
}
