import type { CoreBundle, CoreCategory, CoreEntry } from "./core_bundle.ts";

/**
 * The two sub-document categories a rename can move. Both ends of a row are the
 * same kind: the kind decides the subdirectory (`phases/` or none), so a
 * backlog doc resolved as a phase would land under `phases/`, the rename would
 * find nothing there, and the file would orphan (plan 037 § 9).
 */
export type SkillDocKind = Extract<CoreCategory, "phase" | "backlog-doc">;

/**
 * A skill sub-document that changed address between template versions.
 *
 * Declared as **(owner, document)** rather than as a path, deliberately. A path
 * is harness-specific — the same document is
 * `.claude/skills/release/phases/tag.md` on Claude and
 * `.github/instructions/specnaut-release-tag.instructions.md` on Copilot — and spelling either
 * here would be a second statement of the adapter's rule, which spec 033 §5
 * forbids. The harness resolves both ends itself.
 */
export interface SkillDocRename {
  readonly from: { readonly owner: string; readonly doc: string };
  readonly to: { readonly owner: string; readonly doc: string };
  /** Why it moved — surfaced to the user when a customised file travels. */
  readonly reason: string;
  /** Which sub-document both ends are; `phase` when absent. */
  readonly kind?: SkillDocKind;
}

/**
 * **Why this exists at all.**
 *
 * Without it, a document that changes address is two unrelated events to
 * `upgrade`: an orphan at the old path and a new file at the new one. The
 * user's bytes are not lost — a customised orphan is deleted only under
 * `--force`, and then with a backup — but they stop being *read*. The agent
 * loads the vanilla document at the new address while the edit sits at the old
 * one, and the upgrade reports success.
 *
 * That is worse than losing them. If the edit was a guardrail — "never publish
 * without a signed tag" — the guardrail is now inert and nothing said so.
 *
 * Carrying the lock identity across the move makes the rename ONE event: the
 * bytes arrive at the new address and land in the ordinary `customized` bucket,
 * where the upgrade summary names them like any other divergence.
 */
export const SKILL_DOC_RENAMES: ReadonlyArray<SkillDocRename> = [
  // Empty since cli#845: every move it held predates 9.0.0, which `upgrade`
  // no longer migrates from. The next document that changes address is a row.
];

/** A whole skill that changed name: its router and every document it owns move together. */
export interface SkillRename {
  readonly from: string;
  readonly to: string;
  /** Why it moved — surfaced to the user when a customised file travels. */
  readonly reason: string;
}

/**
 * Skills renamed between template versions. Declared by skill rather than by
 * document so a phase added to the skill later moves with it unlisted: every
 * bundle entry the new name owns is expanded by {@link skillRenameMoves}.
 */
export const SKILL_RENAMES: ReadonlyArray<SkillRename> = [
  {
    from: "ship",
    to: "release",
    reason: "Claude Code's built-in /ship shadows the skill, so it is /release now",
  },
];

/** The categories whose `name` is the owning skill — the entries a skill rename moves. */
const SKILL_OWNED: ReadonlyArray<CoreCategory> = ["skill", "phase", "backlog-doc"];

/** One bundle entry's move, both ends as stand-in entries a harness can place. */
export interface EntryRename {
  readonly from: CoreEntry;
  readonly to: CoreEntry;
  readonly reason: string;
}

/**
 * Every entry move the upgrade considers: the {@link SKILL_DOC_RENAMES} rows,
 * then each document of a renamed skill that `core` ships under its new name.
 * A phase-script lands under `.specnaut/scripts/` whatever skill owns it, so
 * it never moves.
 */
export function entryRenames(core: CoreBundle): EntryRename[] {
  const docs = SKILL_DOC_RENAMES.map((r) => ({
    from: renameEndpointEntry(r.from.owner, r.from.doc, r.kind),
    to: renameEndpointEntry(r.to.owner, r.to.doc, r.kind),
    reason: r.reason,
  }));
  return [...docs, ...skillRenameMoves(core)];
}

/** The entry moves {@link SKILL_RENAMES} implies against the bundle `core`. */
export function skillRenameMoves(core: CoreBundle): EntryRename[] {
  return SKILL_RENAMES.flatMap((r) =>
    core.filter((e) => e.name === r.to && SKILL_OWNED.includes(e.category)).map((e) => ({
      from: renameEndpointEntry(r.from, e.suffix, e.category),
      to: renameEndpointEntry(r.to, e.suffix, e.category),
      reason: r.reason,
    }))
  );
}

/**
 * A synthetic bundle entry standing for one end of a rename, so a harness can
 * be asked where it *would* have put it. The content is irrelevant — only the
 * destination is read — but it must be a well-formed entry or `mapBundle`
 * refuses it.
 */
export function renameEndpointEntry(
  owner: string,
  suffix: string | null,
  category: CoreCategory = "phase",
): CoreEntry {
  return { category, name: owner, suffix, content: "", executable: false };
}
