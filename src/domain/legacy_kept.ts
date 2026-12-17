import type { InstalledLock, LockEntry } from "./installed_lock.ts";

/**
 * The last release whose `reconcile --accept-current` recorded the user's sha (cli#885).
 * Raise it if another release is cut from a commit without the fix.
 */
const LAST_AFFECTED = [11, 0, 0] as const;

/** A version that cannot be read counts as affected: the cost is one spare backup. */
function writtenByAffectedRelease(version: string): boolean {
  const m = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (m === null) return true;
  for (const [i, last] of LAST_AFFECTED.entries()) {
    const n = Number(m[i + 1]);
    if (n !== last) return n < last;
  }
  return true;
}

/**
 * The dests whose lock entry may hold the sha of a text the USER kept (cli#885).
 *
 * Up to `LAST_AFFECTED`, `reconcile --accept-current` recorded the local text's
 * sha, so the file reads as untouched and the next write over it, or delete,
 * would lose that text. Such an entry cannot be told from a vanilla one by its
 * sha, but it can by its date: `reconcile` stamps one entry at its own instant,
 * where `init` and `upgrade` stamp every file they write with a shared one.
 *
 * So an entry alone at its instant MAY be a kept file. It may also be one
 * `--accept-upstream` took, or the only file an upgrade wrote, which is why the
 * answer buys a backup and never a refusal to update. An entry written by a
 * later release is never listed: there a kept file differs from its lock sha.
 * The version read is the lock's at the time, so an affected binary run on a lock
 * a later one had already upgraded is the one case this misses.
 */
export function maybeKeptDests(lock: Pick<InstalledLock, "entries">): ReadonlySet<string> {
  const sharing = new Map<string, number>();
  for (const { installedAt } of lock.entries.values()) {
    sharing.set(installedAt, (sharing.get(installedAt) ?? 0) + 1);
  }
  const alone = (e: LockEntry) => sharing.get(e.installedAt) === 1;
  return new Set(
    [...lock.entries]
      .filter(([, e]) => alone(e) && writtenByAffectedRelease(e.templatesVersion))
      .map(([dest]) => dest),
  );
}

/** What a run says of each listed dest it backed up: where the text is, and how to have it back. */
export function keptBackupNotes(
  lock: Pick<InstalledLock, "entries">,
  backedUp: ReadonlyArray<string>,
): string[] {
  const listed = maybeKeptDests(lock);
  return backedUp.filter((dest) => listed.has(dest)).map((dest) =>
    `${dest}: its previous text is in ${dest}.specnaut.bak. If you had kept that text with ` +
    `\`reconcile --accept-current\`, copy it back: later upgrades leave it alone`
  );
}
