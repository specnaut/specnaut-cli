import { canonical, climb } from "./project_path.ts";
import type { CommitEntry } from "./script_trust.ts";
import { shortExtensions, shortSegments } from "./win32_path.ts";

/**
 * A commit's whole listing (`listPaths`) as the instruction walk looks a path up in it. A disk
 * that ignores letter case, and one that ignores Unicode normalisation (macOS), gives a session any
 * file whose name folds to the one it asked for; so every lookup is folded, and a link on the way
 * is followed to the file a session reads through it.
 */

/** One path of a commit, relative to the project's folder, with its kind and a link's target. */
export type IndexedPath = {
  readonly path: string;
  readonly kind: CommitEntry["kind"];
  readonly target?: string;
  /** A submodule's commit. */
  readonly commit?: string;
};

/** A commit's paths by their folded name. */
export type PathIndex = ReadonlyMap<string, readonly IndexedPath[]>;

/**
 * A name as a case-blind, normalisation-blind disk compares it. Upper case first, then lower: a
 * letter whose lower case has two forms folds to one (`ſ` and `s`, `ς` and `σ`, `ß` and `ss`).
 */
export const fold = (path: string): string => path.normalize("NFC").toUpperCase().toLowerCase();

export function pathIndex(paths: readonly IndexedPath[]): PathIndex {
  const index = new Map<string, IndexedPath[]>();
  for (const p of paths) {
    const key = fold(p.path);
    index.set(key, [...index.get(key) ?? [], p]);
  }
  return index;
}

/** The other names HEAD holds that a session asking for a target may be given instead. */
export type Twins = {
  /** Under its folded name, or through a link under another spelling of one of its folders. */
  readonly folded: readonly string[];
  /** Shaped like an 8.3 short name of it, in its folder: named whatever both sides hold. */
  readonly short: readonly string[];
};

/**
 * Every other spelling of `target` HEAD holds that a disk folding names may open instead: a path
 * under its folded name whatever its kind (a folder aside), and the target read through a link
 * under another spelling of one of its folders (`docs/rules.md` through a `Docs` link beside the
 * `docs/` folder). Whether or not HEAD also holds `target` as written. And each name in its folder
 * shaped like a short name of it, which a volume that keeps them may open as it (`CHECK-~1.SH` for
 * `check-all.sh`): its extension none, or one a short name of the target's carries.
 */
export function twinsAtHead(target: string, head: PathIndex): Twins {
  const parts = target.split("/");
  const folded: string[] = [];
  for (let i = 1; i <= parts.length; i++) {
    const step = parts.slice(0, i).join("/");
    const last = i === parts.length;
    for (const p of head.get(fold(step)) ?? []) {
      if (p.path === step || (last ? p.kind === "tree" : p.kind !== "link")) continue;
      folded.push([p.path, ...parts.slice(i)].join("/"));
    }
  }
  return { folded, short: shortTwins(parts, head) };
}

function shortTwins(parts: readonly string[], head: PathIndex): string[] {
  const exts = ["", ...shortExtensions(parts[parts.length - 1])];
  const out: string[] = [];
  for (const [folder, names] of spellingsOf(head, parts.slice(0, -1).join("/"))) {
    for (const { name, kind } of names) {
      const [s] = shortSegments(name);
      if (kind === "tree" || s === undefined || !exts.includes(s.ext)) continue;
      const path = folder === "" ? name : `${folder}/${name}`;
      if (path !== parts.join("/")) out.push(path);
    }
  }
  return out;
}

/** One name in a folder, with the kind of what the commit holds under it. */
export type NamedKind = { readonly name: string; readonly kind: IndexedPath["kind"] };

/**
 * The names `index` holds directly in `folder` (`""`: the project's own) and in every other
 * spelling of it a case-blind disk opens as one folder (`DATA/` beside `data/`), each with its
 * kind, or `undefined` when it holds nothing there: git keeps no empty folder.
 */
export function namesIn(index: PathIndex, folder: string): readonly NamedKind[] | undefined {
  const names = [...spellingsOf(index, folder).values()].flat();
  return names.length === 0 ? undefined : names;
}

/** Each spelling of `folder` that holds names in `index`, folded as one, with its names. */
function spellingsOf(index: PathIndex, folder: string): ReadonlyMap<string, NamedKind[]> {
  let folders = BY_FOLDER.get(index);
  if (folders === undefined) BY_FOLDER.set(index, folders = byFolder(index));
  return folders.get(fold(folder)) ?? new Map();
}

/** Each listing's names by folder, grouped by the folder's folded name: built at first lookup. */
const BY_FOLDER = new WeakMap<PathIndex, Map<string, Map<string, NamedKind[]>>>();

function byFolder(index: PathIndex): Map<string, Map<string, NamedKind[]>> {
  const out = new Map<string, Map<string, NamedKind[]>>();
  for (const p of [...index.values()].flat()) {
    const at = p.path.lastIndexOf("/");
    const name = p.path.slice(at + 1);
    if (name === "." || name === "..") continue; // the project's folder, and those above it
    const holder = at < 0 ? "" : p.path.slice(0, at);
    const spellings = out.get(fold(holder)) ?? new Map<string, NamedKind[]>();
    const names = spellings.get(holder) ?? [];
    out.set(fold(holder), spellings.set(holder, names));
    names.push({ name, kind: p.kind });
  }
  return out;
}

/**
 * The first link on `path`'s way, `path` itself included: at each folder, the entry spelled as
 * written when the commit holds one, else one under another spelling (the one a disk folding
 * names opens). A link beside an entry spelled as written is not on the way: `twinsAtHead` names
 * the path through it as another file to judge.
 */
export const linkOnTheWay = (path: string, index: PathIndex) => onTheWay(path, index, "link");

/** The first submodule on `path`'s way, taken as {@link linkOnTheWay} takes a link. */
export const submoduleOnTheWay = (path: string, index: PathIndex) =>
  onTheWay(path, index, "submodule");

function onTheWay(path: string, index: PathIndex, kind: IndexedPath["kind"]) {
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const step = parts.slice(0, i).join("/");
    const at = index.get(fold(step)) ?? [];
    const taken = at.find((p) => p.path === step) ?? at.find((p) => p.kind === kind);
    if (taken?.kind === kind) return taken;
  }
  return undefined;
}

/**
 * The submodule on `path`'s way at HEAD or the tip, when the two do not hold it at the same
 * commit: what a session reads inside it changes with no file of the repository changing.
 */
export function submoduleMoved(path: string, head: PathIndex, tip: PathIndex): string | undefined {
  const [atHead, atTip] = [submoduleOnTheWay(path, head), submoduleOnTheWay(path, tip)];
  if (atHead?.path === atTip?.path && atHead?.commit === atTip?.commit) return undefined;
  return (atHead ?? atTip)!.path;
}

/** Where a path leads through the links on its way: a path in the repository, or the link that leaves it. */
export type Through = { readonly end: string } | { readonly outside: string };

/** More links than this on one path is a loop: it leads nowhere a session can read. */
const MAX_LINKS = 16;

/**
 * Where `path` leads in the commit `index` lists, each link on its way replaced by its end: the
 * file a session reads there. A link whose end is absolute, empty, or above the repository's top
 * (the project's folder is `prefix`) is the `outside` it leads to.
 */
export function throughLinks(prefix: string, path: string, index: PathIndex): Through {
  let at = path;
  for (let hop = 0; hop < MAX_LINKS; hop++) {
    const link = linkOnTheWay(at, index);
    if (link === undefined) return { end: at };
    const end = linkEnd(prefix, link);
    if (end === null) return { outside: link.path };
    const rest = at.split("/").slice(link.path.split("/").length);
    at = canonical(prefix, [end, ...rest].join("/")) ?? end;
  }
  return { outside: path };
}

function linkEnd(prefix: string, link: IndexedPath): string | null {
  const target = link.target ?? "";
  if (target === "" || target.startsWith("/") || /^[A-Za-z]:/.test(target)) return null;
  return canonical(prefix, climb(link.path.split("/").slice(0, -1), target).join("/"));
}
