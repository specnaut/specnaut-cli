import type { ConfigFile } from "./config_trust.ts";
import {
  COMMITTED_INSTRUCTIONS,
  exactlyInScope,
  foldedInScope,
  FOLDERS,
  isNested,
  NOT_A_FOLDER,
  OVERRIDES,
  shortNameJudged,
  unwalked,
} from "./instruction_scope.ts";
import { headSideReason } from "./instruction_head.ts";
import { asciiSkeleton, holdsNonAscii, NON_ASCII_REASON } from "./non_ascii_path.ts";
import { type BaseEntry, type CommitEntry, REASON, type Untrusted } from "./script_trust.ts";
import {
  type FolderNames,
  foldersHeld,
  SHORT_NAME_REASON,
  win32Fold,
  win32Reason,
} from "./win32_path.ts";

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

/**
 * What HEAD's listing is judged against: the base's tip and the merge base, each by path, and the
 * names HEAD and the tip hold in each folder holding a short name (`foldersHeld`).
 */
export type Against = {
  readonly tip: ReadonlyMap<string, BaseEntry>;
  readonly mergeBase: ReadonlyMap<string, BaseEntry>;
  readonly folderNames: FolderNames;
};

/** Splits HEAD's kept listing (`keptAtHead`) against the instruction roots at the tip. */
export function splitHead(listing: readonly CommitEntry[], against: Against): HeadSplit {
  const split: Split = { entries: [], overrides: new Map(), reasons: [] };
  for (const e of listing) place(e, against, split);
  split.reasons.push(...lostAtHead(listing, against));
  return split;
}

/**
 * Each path no root walks that the tip holds and HEAD does not: the branch's deletion (`missing`),
 * or, when the merge base lacked it too, the base's addition since the branch left it (`behind`).
 */
function lostAtHead(listing: readonly CommitEntry[], against: Against): Untrusted[] {
  const atHead = new Set(listing.map((e) => e.path));
  return [...against.tip.keys()].flatMap((path) => {
    if (atHead.has(path) || !unwalked(path)) return [];
    return [why(path, against.mergeBase.has(path) ? REASON.missing : REASON.behind)];
  });
}

type Split = { entries: BaseEntry[]; overrides: Map<string, ConfigFile>; reasons: Untrusted[] };

/**
 * Where one listed entry goes: a path no root walks, judged at HEAD alone, before any other
 * reading; a folder that is not one, an override, an instruction path.
 */
function place(e: CommitEntry, against: Against, split: Split): void {
  if (unwalked(e.path)) return void split.reasons.push(...headAloneReasons(e, against));
  const tip = against.tip;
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
    if (!asWritten && !heldByTip(e.path, against)) split.reasons.push(why(e.path, spelled(e.path)));
  }
}

/**
 * Whether the tip holds `path` as written, and, for a nested file below a short name, holds it in
 * folders with the same entries as HEAD's (`foldersHeld`): no root walks those folders' siblings.
 */
function heldByTip(path: string, against: Against): boolean {
  if (!against.tip.has(path)) return false;
  return !isNested(path) || foldersHeld(path, against.folderNames);
}

/**
 * A path no root walks (`unwalked`), judged at HEAD alone: named for its spelling unless the tip
 * holds it as written and each folder holding a short name of it holds the same entries at both
 * (`foldersHeld`), then by what it is. A file by its verdict against the tip and the merge base
 * (`headSideReason`), so invisible characters keep their reason; a link by its target, its end
 * judged by the walk of the class's targets; a submodule by the commit it holds.
 */
export function headAloneReasons(e: CommitEntry, against: Against): Untrusted[] {
  if (e.kind === "tree") return [];
  const atTip = against.tip.get(e.path);
  if (atTip === undefined || !foldersHeld(e.path, against.folderNames)) {
    return [why(e.path, win32Reason(e.path) ?? SHORT_NAME_REASON)];
  }
  const reason = e.kind === "submodule"
    ? e.commit !== undefined && atTip.kind === "submodule" && atTip.commit === e.commit
      ? null
      : REASON.differs
    : headSideReason(e, atTip, against.mergeBase.get(e.path));
  return reason === null ? [] : [why(e.path, reason)];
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
