/**
 * Does an upgrade from `from` to `to` cross a major-version boundary?
 *
 * `UPGRADING.md` is the only document that explains a breaking release, and
 * nothing put it in front of the person living through one: the CLI never
 * named it, and the two places that link it — the README and one published
 * release body — are not where somebody mid-upgrade is looking (#481).
 *
 * Pure, and deliberately conservative: an unparseable version on either side
 * returns `false`. A pointer that fails to print is a missed opportunity; a
 * pointer printed on every routine patch bump is noise that trains people to
 * skip the line, which costs more than it saves.
 */
const SEMVER_MAJOR = /^v?(\d+)\./;

function majorOf(version: string): number | null {
  const m = version.trim().match(SEMVER_MAJOR);
  if (m === null) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) ? n : null;
}

export function crossesMajorBoundary(from: string, to: string): boolean {
  const a = majorOf(from);
  const b = majorOf(to);
  if (a === null || b === null) return false;
  return b > a;
}

/** Where the migration guide lives, for both the repo copy and the published one. */
export const MIGRATION_GUIDE_PATH = "UPGRADING.md";
export const MIGRATION_GUIDE_URL =
  "https://github.com/specnaut/specnaut-cli/blob/main/UPGRADING.md";

/**
 * The oldest major `upgrade` migrates from: the previous one (cli#845). Each
 * release used to carry every migration since the first, so the upgrade engine
 * grew with every layout it had ever left behind. A project older than this
 * runs the previous major's `upgrade` first, which knows its layout.
 */
export const OLDEST_SUPPORTED_MAJOR = 9;

/**
 * Why `upgrade` refuses a project whose lock records `templatesVersion`, or
 * `null` when it may upgrade it. A version that cannot be read is refused:
 * migrating a layout of unknown age is how files go missing with nothing said.
 */
export function unsupportedUpgradeFrom(templatesVersion: string): string | null {
  const major = majorOf(templatesVersion);
  if (major !== null && major >= OLDEST_SUPPORTED_MAJOR) return null;
  return `this project's Specnaut files are from templates ${templatesVersion}, and this release ` +
    `upgrades from ${OLDEST_SUPPORTED_MAJOR}.0.0 or later — install specnaut ` +
    `${OLDEST_SUPPORTED_MAJOR}.x, run \`specnaut upgrade\`, then run it again with this release`;
}
