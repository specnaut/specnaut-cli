import { sha256Hex } from "./sha256.ts";
import type { LockEntry } from "./installed_lock.ts";
import { CODEX_CONFIG_MERGE } from "./codex_config.ts";
import { mergeIntoFile, mergeRefusal, soleBlock } from "./merge_block.ts";

export type ReconcileInputs = {
  readonly path: string;
  readonly onDiskContent: string;
  readonly stagingContent: string;
  readonly templatesVersion: string;
  readonly now: Date;
};

export type ReconcileOutput = {
  /**
   * Content to write to the project path, or `null` to leave it alone.
   * `acceptUpstream` returns the upstream text, merged into the on-disk file when
   * Specnaut only owns a block of it; `acceptCurrent` returns `null`.
   */
  readonly projectWrite: string | null;
  /**
   * Content of the on-disk file to back up to `<path>.specnaut.bak` before
   * overwriting, or `null` for no backup. Only `acceptUpstream` triggers a
   * backup (the file is being replaced).
   */
  readonly backupFromContent: string | null;
  /**
   * New lock entry value (caller writes it via `lockStore.write`).
   */
  readonly newLockEntry: LockEntry;
};

/** The entry both resolutions record: the upstream text on offer, hashed as the lock hashes it. */
async function reviewedEntry(inputs: ReconcileInputs): Promise<LockEntry> {
  const { stagingContent, now, templatesVersion } = inputs;
  return {
    sha256: await sha256Hex(soleBlock(stagingContent)?.body ?? stagingContent),
    installedAt: now.toISOString(),
    templatesVersion,
  };
}

/**
 * Why the staged block must not be merged into this file, or `null` when it may.
 *
 * `init` and `upgrade` read the guard off the bundle. A staged copy is text alone,
 * so a guarded block is recognised by its label, among the ones listed here.
 */
export function upstreamRefusal(
  inputs: Pick<ReconcileInputs, "onDiskContent" | "stagingContent">,
): string | null {
  const label = soleBlock(inputs.stagingContent)?.label;
  const guarded = [CODEX_CONFIG_MERGE].find((merge) => merge.mergeBlock === label);
  return guarded === undefined ? null : mergeRefusal(inputs.onDiskContent, guarded);
}

/** Take the upstream (bundled-template) content for this path. */
export async function computeAcceptUpstream(
  inputs: ReconcileInputs,
): Promise<ReconcileOutput> {
  const { onDiskContent, stagingContent } = inputs;
  const block = soleBlock(stagingContent);
  return {
    projectWrite: block === null
      ? stagingContent
      : mergeIntoFile(onDiskContent, block.body, block.label),
    backupFromContent: onDiskContent,
    newLockEntry: await reviewedEntry(inputs),
  };
}

/**
 * Keep the on-disk (user-customized) content, and record the upstream text it
 * was reviewed against as the new baseline.
 *
 * The lock's sha answers "what did Specnaut last offer here", never "what is on
 * disk". Recording the local text's sha made the next `upgrade` read the kept
 * file as untouched and overwrite it with no backup (cli#885). With the staged
 * text's, the file still differs from its entry, so it stays preserved, and it
 * is reported as behind only once upstream moves past what was reviewed.
 */
export async function computeAcceptCurrent(
  inputs: ReconcileInputs,
): Promise<ReconcileOutput> {
  return {
    projectWrite: null,
    backupFromContent: null,
    newLockEntry: await reviewedEntry(inputs),
  };
}
