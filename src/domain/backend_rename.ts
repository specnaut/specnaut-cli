// The backend value `project` (Specnaut Project) was called `cloud` until the
// rename, and `specnaut project …` was `specnaut cloud …`. This module is the one
// place the old spelling is recognised:
//
//   - a lock that still names it reads as `project` (`parseLock`), so a project
//     not yet upgraded keeps its backend (other unknown values are not this
//     module's: they keep `parseLock`'s `local` fallback);
//   - `specnaut upgrade` rewrites it in the lock and in `backlog-config.yml`;
//   - the old command and flag values are refused with the new name.
//
// Reading the old value as `project`, rather than stopping, is deliberate: the
// binary then keeps working on an un-upgraded project, and the one thing that
// cannot — the scaffolded scripts calling `specnaut cloud token` — is refused in
// one line naming both `specnaut project token` and `specnaut upgrade`.

/** The pre-rename spelling of the `project` backend and command. */
export const OLD_BACKEND = "cloud";

/** The backend value that replaced {@link OLD_BACKEND}. */
export const NEW_BACKEND = "project";

/** The lock keys whose value names a backend. */
export const LOCK_BACKEND_KEYS: ReadonlyArray<string> = ["backlog_backend", "spec_backend"];

/** The `backlog-config.yml` key whose value names the backend. */
export const CONFIG_BACKEND_KEYS: ReadonlyArray<string> = ["backend"];

/** `raw`, with the pre-rename backend value read as `project`. */
export function currentBackendValue(raw: unknown): unknown {
  return raw === OLD_BACKEND ? NEW_BACKEND : raw;
}

/** A file's text after {@link rewriteBackendValues}, and the keys it rewrote. */
export type BackendRewrite = { readonly text: string; readonly keys: ReadonlyArray<string> };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Rewrites each top-level `<key>: cloud` to `<key>: project`, quoting, spacing,
 * a trailing comment (a `#` after a blank, as YAML reads one) and the line
 * ending kept: every other byte of the file is
 * left as it was, so a second run finds nothing to do. Pure: reading and
 * writing the file is the caller's.
 */
export function rewriteBackendValues(text: string, keys: ReadonlyArray<string>): BackendRewrite {
  const rewrote: string[] = [];
  let out = text;
  for (const key of keys) {
    const line = new RegExp(
      `^(${escape(key)}:[ \\t]*)(["']?)${OLD_BACKEND}\\2(?=(?:[ \\t]+#[^\\r\\n]*|[ \\t]*)\\r?$)`,
      "m",
    );
    const next = out.replace(line, `$1$2${NEW_BACKEND}$2`);
    if (next !== out) rewrote.push(key);
    out = next;
  }
  return { text: out, keys: rewrote };
}

const UPGRADE_HINT = "in a project scaffolded before the rename, run `specnaut upgrade`";

/** The one line `specnaut cloud [<sub>]` answers with. */
export function renamedCommandRefusal(sub: string | undefined): string {
  const tail = sub ? ` ${sub}` : "";
  return `\`specnaut ${OLD_BACKEND}${tail}\` is now \`specnaut ${NEW_BACKEND}${tail}\`; ` +
    `${UPGRADE_HINT}.`;
}

/** The one line `--backlog cloud` or `--spec-backend cloud` answers with. */
export function renamedFlagRefusal(flag: "--backlog" | "--spec-backend"): string {
  return `\`${flag} ${OLD_BACKEND}\` is now \`${flag} ${NEW_BACKEND}\`.`;
}
