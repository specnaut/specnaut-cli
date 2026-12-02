import type { NamedKind } from "./path_index.ts";
import { win32Name } from "./tree_names.ts";

/**
 * A path as the instruction class reads it on Windows. Win32 opens `.claude./settings.json`,
 * `.claude /settings.json` and `.claude/settings.json::$DATA` as `.claude/settings.json`, so
 * scope is decided on {@link win32Fold}. A volume that keeps 8.3 short names also opens
 * `CLAUDE~1/` as `.claude/`, and which long name a short one stands for is the volume's choice
 * (past `~4` it is a hash), so a name of that shape ({@link holdsShortName}) is never matched to
 * one: it is asked about unless the base holds it as written.
 */

/** The reason a path holding a name shaped like a Windows short name gets. */
export const SHORT_NAME_REASON = "name shaped like a Windows short name";

/** The reason a path Win32 opens under another name, trimmed or read as a stream, gets. */
export const WIN32_ALIAS_REASON = "name Windows opens as another";

/** An 8.3 short name: up to six characters, `~` and a number, an extension of up to three. */
const SHORT_NAME = /^[^~.]{1,6}~\d+(\.[^.]{0,3})?$/i;

/** `path` with each name as Win32 opens it (`win32Name` in `tree_names.ts`), in lower case. */
export const win32Fold = (path: string): string => path.split("/").map(win32Name).join("/");

/** One name of a path shaped like an 8.3 short name, read as Win32 opens it (`win32Name`). */
export type ShortSegment = {
  /** The folder holding it, as written: `""` for the project's own. */
  readonly folder: string;
  /** That folder as Win32 opens it ({@link win32Fold}). */
  readonly prefix: string;
  /** Its extension, in lower case: `""` for none. */
  readonly ext: string;
  /** Whether it is the path's last name, not a folder on the way to it. */
  readonly leaf: boolean;
};

/**
 * Each name of `path` shaped like an 8.3 short name, every name read as Win32 opens it first, so
 * `CLAUDE~1 /` and `AGENTS~1.MD:x` count: the one reading of that shape every check goes through.
 */
export function shortSegments(path: string): ShortSegment[] {
  const names = path.split("/");
  return names.flatMap((name, i) => {
    const read = win32Name(name);
    if (!SHORT_NAME.test(read)) return [];
    const folder = names.slice(0, i).join("/");
    const dot = read.indexOf(".");
    const ext = dot < 0 ? "" : read.slice(dot + 1);
    return [{ folder, prefix: win32Fold(folder), ext, leaf: i === names.length - 1 }];
  });
}

/**
 * The extensions, in lower case, an 8.3 short name of the long `name` may carry: the first three
 * characters of its last extension, its leading dots dropped; for a name whose only dot leads
 * (`.claude`), none (`""`) and its first three characters, as a volume may write either.
 */
export function shortExtensions(name: string): string[] {
  const bare = name.replace(/^\.+/, "");
  const dot = bare.lastIndexOf(".");
  if (dot >= 0) return [bare.slice(dot + 1, dot + 4).toLowerCase()];
  return bare === name ? [""] : ["", bare.slice(0, 3).toLowerCase()];
}

/**
 * Whether a name of `path`, as Win32 opens it, is shaped like an 8.3 short name. Shape alone, on
 * purpose: it says which reason such a path gets (`win32Reason`), never whether it is judged.
 */
export const holdsShortName = (path: string): boolean => shortSegments(path).length > 0;

/** The reason a path Win32 may open as another gets, a short name's first; `null` for neither. */
export function win32Reason(path: string): string | null {
  if (holdsShortName(path)) return SHORT_NAME_REASON;
  return win32Fold(path) === path.toLowerCase() ? null : WIN32_ALIAS_REASON;
}

/** The folders holding a short name of `path`, as written (`""`: the project's own). */
export const shortNameFolders = (path: string): string[] =>
  shortSegments(path).map((s) => s.folder);

/** The names, with their kinds, HEAD and the base's tip hold in some folders, by folder. */
export type FolderNames = {
  readonly head: ReadonlyMap<string, readonly NamedKind[]>;
  readonly tip: ReadonlyMap<string, readonly NamedKind[]>;
};

/**
 * Whether every folder holding a short name of `path` holds the same names, of the same kinds, at
 * HEAD and at the tip (`names`). Which long name a short one stands for is decided by its folder's
 * other names, so a short name the base holds is trusted only while its folder holds the same
 * entries. A folder either side does not list is not held: a missing fact never trusts.
 */
export function foldersHeld(path: string, names: FolderNames): boolean {
  return shortNameFolders(path).every((f) => sameNames(names.head.get(f), names.tip.get(f)));
}

function sameNames(a?: readonly NamedKind[], b?: readonly NamedKind[]): boolean {
  if (a === undefined || b === undefined || a.length !== b.length) return false;
  const keys = (l: readonly NamedKind[]) => l.map((n) => `${n.kind}\0${n.name}`).sort();
  const [x, y] = [keys(a), keys(b)];
  return x.every((k, i) => k === y[i]);
}
