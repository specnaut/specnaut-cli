import { parse as parseYaml, stringify as stringifyYaml } from "@std/yaml";
import { assertSafeDestination } from "./destination.ts";
import { terminalText } from "./terminal_text.ts";
import { currentBackendValue } from "./backend_rename.ts";

/**
 * Every harness the CLI can install *and* read back.
 *
 * This list is the single source of truth: `HarnessKey` in the CLI layer is an
 * alias of it, and a test ties the harness registry to it. It used to be
 * duplicated — the CLI list carried `antigravity` and this one did not, so
 * `init --ai antigravity` wrote a lock that `upgrade` then refused to parse,
 * crashing with an unhandled `Unsupported harness` error. Install worked;
 * upgrade was a dead end. Add a harness in one place or the test fails.
 */
export type KnownHarness =
  | "claude"
  | "cursor"
  | "codex"
  | "copilot"
  | "opencode"
  | "antigravity";
export const KNOWN_HARNESSES: ReadonlyArray<KnownHarness> = [
  "claude",
  "cursor",
  "codex",
  "copilot",
  "opencode",
  "antigravity",
];

export type BacklogBackend = "local" | "github" | "gitlab" | "project";
export const KNOWN_BACKLOG_BACKENDS: ReadonlyArray<BacklogBackend> = [
  "local",
  "github",
  "gitlab",
  "project",
];

export type VersionScheme = "semver" | "date";
export const KNOWN_VERSION_SCHEMES: ReadonlyArray<VersionScheme> = [
  "semver",
  "date",
];

/**
 * Where a project's specifications are stored (spec 020 / cli#424).
 * `local` = `.specnaut/specs/` markdown files (the pre-feature behaviour, first-
 * class default); `project` = hosted on Specnaut Project via the versioned
 * `/api/v1/specs*` contract. Sibling of {@link BacklogBackend}.
 */
export type SpecBackend = "local" | "project";
export const KNOWN_SPEC_BACKENDS: ReadonlyArray<SpecBackend> = [
  "local",
  "project",
];

export type LockEntry = {
  readonly sha256: string;
  readonly installedAt: string;
  readonly templatesVersion: string;
};

export type InstalledLock = {
  readonly version: 2;
  readonly harness: KnownHarness;
  readonly backlogBackend: BacklogBackend;
  readonly versionScheme: VersionScheme;
  /**
   * Where this project's specs live (spec 020). Absent in a pre-feature lock →
   * `"local"` (FR-010, backward compatible). Sibling of `backlogBackend`.
   */
  readonly specBackend: SpecBackend;
  /**
   * Opt-in toggle (spec 021 / cli#425). When `true`, project-mode task creation
   * ALSO auto-generates the new task's spec via the branch-free project `specify`
   * path, so the spec is ready before implementation starts (FR-005). Absent in
   * a pre-feature lock ⇒ `false` (default off — task creation is never surprised
   * by heavy spec-gen). Mirrors `specBackend`'s default-on-absent; serialised
   * only when enabled so existing locks stay byte-identical (cf. `parentManaged`).
   * Read by the rendered task-creation guidance, which gates on
   * `specAutogen && specBackend === "project"`.
   */
  readonly specAutogen?: boolean;
  readonly templatesVersion: string;
  readonly entries: ReadonlyMap<string, LockEntry>;
  /**
   * Caches the parent-managed decision (009-parent-managed-init). When `true`,
   * the target is a member of a providing Specnaut workspace and agentic files
   * (`.claude/skills|agents|commands`) were intentionally suppressed — `entries`
   * therefore contains no agentic keys (FR-012). Serialized as `parent_managed:
   * true` and emitted only when set; a legacy lock without the key parses to
   * `undefined`, prompting upgrade to re-derive it once via the reader.
   */
  readonly parentManaged?: true;
};

function asObject(v: unknown, name: string): Record<string, unknown> {
  if (v === null || typeof v !== "object") {
    throw new Error(`${name} must be an object`);
  }
  return v as Record<string, unknown>;
}

/**
 * Harnesses Specnaut used to install and no longer supports, with the last
 * release that still did. A lock naming one is not corrupt — it is a project
 * the CLI left behind — so it gets a message that says what happened and what
 * to do, instead of the generic "unsupported" one that reads as a typo.
 * Nothing in the project is touched: the files the old adapter wrote stay
 * where they are.
 */
export const REMOVED_HARNESSES: Readonly<Record<string, string>> = {
  windsurf: "5.5.0",
};

export function isRemovedHarness(key: string): boolean {
  return Object.hasOwn(REMOVED_HARNESSES, key);
}

/**
 * The way off a removed harness, as one line. `init --force` is the command
 * that works on such a project: without `--force`, init stops on the files the
 * old install left and points at `upgrade`, which is exactly what cannot run.
 * `--force` backs every file it replaces up to `*.specnaut.bak` first.
 */
export function removedHarnessMigration(key: string): string {
  return `To switch harness, run \`specnaut init --here --force --ai <harness>\` with one of: ` +
    `${KNOWN_HARNESSES.join(", ")}. Files it replaces are backed up to *.specnaut.bak; ` +
    `.${key}/ is left in place for you to delete.`;
}

/** What `init --ai <removed>` prints: there is no project yet, so no migration. */
export function removedHarnessInitNotice(key: string): string {
  return `${key} is no longer supported — ${REMOVED_HARNESSES[key]} was the last ` +
    `Specnaut release to install it. Supported harnesses: ${KNOWN_HARNESSES.join(", ")}.`;
}

/** A lock naming a {@link REMOVED_HARNESSES} entry — left behind, not corrupt. */
export class RemovedHarnessError extends Error {
  override name = "RemovedHarnessError";
  constructor(readonly harness: string) {
    super(
      `this project was installed for ${harness}, which Specnaut no longer supports ` +
        `(${REMOVED_HARNESSES[harness]} was the last release to install it). ` +
        `Nothing was changed.\n${removedHarnessMigration(harness)}`,
    );
  }
}

function assertKnownHarness(v: unknown): asserts v is KnownHarness {
  if (typeof v === "string" && isRemovedHarness(v)) {
    throw new RemovedHarnessError(v);
  }
  if (typeof v !== "string" || !KNOWN_HARNESSES.includes(v as KnownHarness)) {
    throw new Error(
      `Unsupported harness '${terminalText(String(v))}' — known: ${KNOWN_HARNESSES.join(", ")}`,
    );
  }
}

export function parseLock(yaml: string): InstalledLock {
  const root = asObject(parseYaml(yaml), "lock root");
  const rawVersion = root.version;
  if (rawVersion !== 1 && rawVersion !== 2) {
    throw new Error(
      `Unsupported lock version (expected 1 or 2): ${terminalText(String(rawVersion))}`,
    );
  }

  let harness: KnownHarness;
  if (rawVersion === 2) {
    assertKnownHarness(root.harness);
    harness = root.harness;
  } else {
    harness = "claude";
  }

  // Default to "local" when absent: existing locks pre-date the backend
  // selection feature, and the local-md flow is what was implicitly active.
  // The pre-rename `cloud` alone is mapped, to `project`; any other unknown
  // value still takes the `local` fallback below, as it always has.
  const rawBackend = currentBackendValue(root.backlog_backend);
  const backlogBackend: BacklogBackend = typeof rawBackend === "string" &&
      KNOWN_BACKLOG_BACKENDS.includes(rawBackend as BacklogBackend)
    ? (rawBackend as BacklogBackend)
    : "local";

  // Default to "semver" when absent: existing locks pre-date the
  // tag-release pack. SemVer is the safer default for unknown projects
  // (a library mis-classified as date-based is more disruptive than the
  // reverse — consumers downstream reason about version numbers).
  const rawScheme = root.version_scheme;
  const versionScheme: VersionScheme = typeof rawScheme === "string" &&
      KNOWN_VERSION_SCHEMES.includes(rawScheme as VersionScheme)
    ? (rawScheme as VersionScheme)
    : "semver";

  // Default to "local" when absent: existing locks pre-date the spec-backend
  // selection feature, and the local-md flow is what was implicitly active
  // (FR-010 — backward-compatible upgrade path). Mirrors `backlog_backend`.
  const rawSpecBackend = currentBackendValue(root.spec_backend);
  const specBackend: SpecBackend = typeof rawSpecBackend === "string" &&
      KNOWN_SPEC_BACKENDS.includes(rawSpecBackend as SpecBackend)
    ? (rawSpecBackend as SpecBackend)
    : "local";

  // Opt-in auto-generation toggle (spec 021 / FR-005). Absent ⇒ false (default
  // off, mirroring the `spec_backend` default-on-absent). Only the literal
  // `true` enables it; any other value (absent, false, garbage) ⇒ false.
  const specAutogen = root.spec_autogen === true;

  const templatesVersion = root.templates_version;
  if (typeof templatesVersion !== "string") {
    throw new Error("missing top-level templates_version");
  }
  const rawEntries = asObject(root.entries ?? {}, "entries");
  const entries = new Map<string, LockEntry>();
  for (const [path, value] of Object.entries(rawEntries)) {
    // The KEY is validated, not just the values (cli#574). Every value in an
    // entry was type-checked and the path it names was not — and the path is
    // the part that reaches the filesystem: `upgrade` reads every lock key off
    // disk, and `.specnaut/installed.lock` is committed and absent from the
    // scaffolded `.gitignore`, so a cloned repository supplies the key set.
    // A key of `../../../../etc/passwd` was read.
    //
    // In the domain, beside the rule it uses, because "which destination
    // strings are legal" already lives there and a lock key IS a destination.
    // Shown through `terminalText`: the key reaches the terminal (cli#776).
    const at = `entries[${terminalText(path)}]`;
    try {
      assertSafeDestination(path);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      throw new Error(`${at} is not a legal destination: ${why}`);
    }
    const entry = asObject(value, at);
    const sha256 = entry.sha256;
    const installedAt = entry.installed_at;
    const ver = entry.templates_version;
    if (typeof sha256 !== "string") throw new Error(`${at}.sha256 must be string`);
    if (typeof installedAt !== "string") throw new Error(`${at}.installed_at must be string`);
    if (typeof ver !== "string") throw new Error(`${at}.templates_version must be string`);
    entries.set(path, { sha256, installedAt, templatesVersion: ver });
  }
  // `parent_managed` only ever stores the truthy decision; any other value
  // (absent, false, garbage) means "not parent-managed" ⇒ undefined.
  const parentManaged = root.parent_managed === true ? true : undefined;

  return {
    version: 2,
    harness,
    backlogBackend,
    versionScheme,
    specBackend,
    specAutogen,
    templatesVersion,
    entries,
    ...(parentManaged ? { parentManaged } : {}),
  };
}

export function serializeLock(lock: InstalledLock): string {
  const entriesObj: Record<string, Record<string, string>> = {};
  const keys = [...lock.entries.keys()].sort();
  for (const k of keys) {
    const e = lock.entries.get(k)!;
    entriesObj[k] = {
      sha256: e.sha256,
      installed_at: e.installedAt,
      templates_version: e.templatesVersion,
    };
  }
  return stringifyYaml({
    version: 2,
    harness: lock.harness,
    backlog_backend: lock.backlogBackend,
    version_scheme: lock.versionScheme,
    spec_backend: lock.specBackend,
    // Emit `spec_autogen` only when enabled (opt-in, spec 021), so a project
    // that never turned it on keeps a byte-identical lock. Absent ⇒ false on
    // read (mirrors `parent_managed`'s emit-when-set).
    ...(lock.specAutogen ? { spec_autogen: true } : {}),
    // Emit `parent_managed` only when set so legacy/standalone locks stay
    // byte-for-byte identical to before this feature.
    ...(lock.parentManaged ? { parent_managed: true } : {}),
    templates_version: lock.templatesVersion,
    entries: entriesObj,
  });
}
