import * as posix from "@std/path/posix";
import * as windows from "@std/path/windows";
import { attempt } from "./fs_attempt.ts";
import { type Dropped, entryInTree } from "./git_path.ts";

type Os = typeof Deno.build.os;

/** What the file system says of a PATH hit: the file it resolves to, or why it is refused. */
export type Resolved = { readonly file: string } | { readonly refused: Dropped };

/** The links a hit may be reached through, as the kernel's own limit on a path's resolution. */
export const MAX_LINKS = 40;

const TOO_MANY = `is reached through more than ${MAX_LINKS} links`;

/** Where a resolution stands: the real folder reached, and the components still to follow. */
type Walk = { at: string; rest: string[]; links: number };

/**
 * `file`, a PATH hit, resolved on the real file system against the tree whose tops are `tops`;
 * undefined when it is no program this process could start. It is resolved as the kernel resolves
 * it, one component at a time from its folder's real path, each link's target spliced in where
 * the link was, and each `..` taken from the real folder reached, never from a spelling: a path
 * string is normalised before the runtime acts on it, which would read `link/..` as the link's own
 * folder. Every folder the resolution passes through must be outside the tree (`entryInTree`): a
 * folder in the tree, or a link in one, points wherever a branch says. A chain past the limit is
 * refused; a hit that does not resolve is not taken, its spelling never used in its place.
 */
export function resolvedProgram(
  file: string,
  tops: readonly string[],
  os: Os,
): Resolved | undefined {
  const api = os === "windows" ? windows : posix;
  const folder = attempt(() => Deno.realPathSync(api.dirname(file)));
  if (folder === undefined) return undefined;
  const walk: Walk = { at: folder, rest: [api.basename(file)], links: 0 };
  while (walk.rest.length > 0) {
    const refused = stepRefused(walk, tops, os);
    if (refused === null) return undefined;
    if (refused !== undefined) return { refused: { entry: file, why: refused } };
  }
  return isProgramFile(walk.at, os === "windows") ? { file: walk.at } : undefined;
}

/**
 * Takes `walk` one component on. Why it stops there, as a refusal; `null` when the component is
 * not there (or a link vanished as it was read); undefined to go on.
 */
function stepRefused(walk: Walk, tops: readonly string[], os: Os): string | null | undefined {
  const api = os === "windows" ? windows : posix;
  const part = walk.rest.shift()!;
  if (part === "" || part === ".") return undefined;
  const why = entryInTree(walk.at, tops, os);
  if (why !== undefined) return `leads to "${walk.at}", whose folder ${why}`;
  if (part === "..") return void (walk.at = api.dirname(walk.at));
  const next = api.join(walk.at, part);
  const info = attempt(() => Deno.lstatSync(next));
  if (info === undefined) return null;
  if (!info.isSymlink) return void (walk.at = next);
  if (++walk.links > MAX_LINKS) return TOO_MANY;
  const target = attempt(() => Deno.readLinkSync(next));
  if (target === undefined) return null;
  const root = api.parse(target).root;
  if (root !== "") walk.at = root;
  walk.rest.unshift(...target.slice(root.length).split(os === "windows" ? /[\\/]/ : "/"));
  return undefined;
}

/** A file, followed through its links, that this process could execute (any x bit on POSIX). */
function isProgramFile(file: string, win: boolean): boolean {
  const info = attempt(() => Deno.statSync(file));
  return info?.isFile === true && (win || ((info.mode ?? 0) & 0o111) !== 0);
}
