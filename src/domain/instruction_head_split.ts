import type { ConfigFile } from "./config_trust.ts";
import {
  COMMITTED_INSTRUCTIONS,
  exactlyInScope,
  foldedInScope,
  FOLDERS,
  NOT_A_FOLDER,
  OVERRIDES,
  shortNameJudged,
} from "./instruction_scope.ts";
import { asciiSkeleton, holdsNonAscii, NON_ASCII_REASON } from "./non_ascii_path.ts";
import { type BaseEntry, type CommitEntry, REASON, type Untrusted } from "./script_trust.ts";
import { shortNameReasons, win32Fold, win32Reason } from "./win32_path.ts";

/**
 * HEAD's kept listing (`keptAtHead` in `instruction_scope.ts`) split as the instruction class
 * reads it: the paths judged against the tree and the tip, the overrides, and the names judged
 * for their spelling alone.
 */

/** HEAD's listing as the class reads it. */
export type HeadSplit = {
  /** The instruction paths, letter case aside: judged against the tree and the tip. */
  readonly entries: readonly BaseEntry[];
  /** Each override HEAD holds under its own name. */
  readonly overrides: ReadonlyMap<string, ConfigFile>;
  /**
   * A name in another case, or holding a code point outside ASCII, that the tip does not hold as
   * written, or a folder that is not one.
   */
  readonly reasons: readonly Untrusted[];
};

/** Splits HEAD's kept listing (`keptAtHead`); `tip` holds the instruction roots at the tip. */
export function splitHead(
  listing: readonly CommitEntry[],
  tip: ReadonlyMap<string, BaseEntry>,
): HeadSplit {
  const split: Split = { entries: [], overrides: new Map(), reasons: [] };
  for (const e of listing) place(e, tip, split);
  return split;
}

type Split = { entries: BaseEntry[]; overrides: Map<string, ConfigFile>; reasons: Untrusted[] };

/** Where one listed entry goes: a folder that is not one, an override, an instruction path. */
function place(e: CommitEntry, tip: ReadonlyMap<string, BaseEntry>, split: Split): void {
  if (holdsNonAscii(e.path)) return placeNonAscii(e, tip, split);
  const folded = win32Fold(e.path);
  if (FOLDERS.includes(folded) && e.kind !== "tree") split.reasons.push(why(e.path, NOT_A_FOLDER));
  if (e.kind === "tree") return;
  if (OVERRIDES.includes(folded)) {
    if (isOverride(e.path)) split.overrides.set(e.path, atHead(e));
    else split.reasons.push(why(e.path, spelled(e.path)));
  } else if (foldedInScope(folded)) {
    split.entries.push(e);
    const asWritten = exactlyInScope(e.path) && !shortNameJudged(e.path);
    if (!asWritten && !tip.has(e.path)) split.reasons.push(why(e.path, spelled(e.path)));
  } else if (shortNameJudged(e.path)) split.reasons.push(...shortNameReasons(e, tip.get(e.path)));
}

/** Why a name in scope only once folded is named: Win32's spelling first, else its letter case. */
const spelled = (path: string) => win32Reason(path) ?? REASON.caseDiffers;

/**
 * A name holding a code point outside ASCII is judged as written, never as the name it may be. One
 * that may stand for a root's folder and is not a folder is named so whatever the tip holds, as
 * its ASCII twin in another letter case is.
 */
function placeNonAscii(e: CommitEntry, tip: ReadonlyMap<string, BaseEntry>, split: Split): void {
  if (e.kind === "tree") return;
  if (FOLDERS.includes(asciiSkeleton(e.path))) {
    split.reasons.push(why(e.path, NOT_A_FOLDER));
  } else {
    split.entries.push(e);
    if (!tip.has(e.path)) split.reasons.push(why(e.path, NON_ASCII_REASON));
  }
}

const isOverride = (path: string) => COMMITTED_INSTRUCTIONS.some((p) => p === path);

const why = (path: string, reason: string): Untrusted => ({ path, reason });

/** An override as HEAD commits it: a blob's bytes, anything else refused. */
function atHead(e: BaseEntry): ConfigFile {
  return e.kind === "blob"
    ? { kind: "file", bytes: e.bytes }
    : { kind: "refused", why: REASON.notRegular };
}
