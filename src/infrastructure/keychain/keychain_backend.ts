// The keychain port (#360): a minimal native secret-store surface that the
// per-platform FFI backends (macos.ts / linux.ts / windows.ts) implement, plus
// `KeychainCredentialStore`, which adapts that port to the `CredentialStore`
// interface used everywhere else.
//
// The backend methods are SYNCHRONOUS: `Deno.dlopen` and non-`nonblocking` FFI
// symbol calls are synchronous, so keeping the port sync lets selection
// (`select.ts`) and `defaultCredentialStore()` stay synchronous — no call-site
// churn from #353. `CredentialStore` stays async (the file store does real I/O);
// `KeychainCredentialStore` simply resolves the sync result.

import type { CredentialStore, ProjectCredentials } from "../../domain/project/credentials.ts";
import { keyFor } from "../credential_store.ts";

/** All keychain items are filed under this service name; the account is the
 *  normalised Specnaut Project API URL, so one machine holds tokens for several deployments.
 *  The service name IS user-visible — the macOS Keychain access dialog shows it
 *  ("… gardées dans « specnaut-project »"), so it must carry the current brand.
 *  Logins stored under a `LEGACY_KEYCHAIN_SERVICES` name are migrated forward
 *  on the next `load()` (see `KeychainCredentialStore`). */
export const KEYCHAIN_SERVICE = "specnaut-project";

/** The service's earlier names, newest first: `specnaut-cloud` until the backend
 *  became Specnaut Project, `specflow-cloud` before the Specnaut rebrand.
 *  Read-through only: `load()` copies the first hit into `KEYCHAIN_SERVICE` and
 *  removes it, so a user who logged in before a rename is not asked again. */
export const LEGACY_KEYCHAIN_SERVICES: ReadonlyArray<string> = ["specnaut-cloud", "specflow-cloud"];

/** Result of a single native keychain operation. `unavailable` is a value, not
 *  an exception — the normal "no reachable keyring" case must never throw. */
export type KeychainOutcome<T> =
  | { kind: "ok"; value: T }
  | { kind: "miss" } // get only: no such item
  | { kind: "unavailable" }; // keyring not reachable this invocation

export interface KeychainBackend {
  readonly platform: "macos" | "linux" | "windows";
  /** Read the secret for (service, account). `miss` if absent. */
  get(service: string, account: string): KeychainOutcome<string>;
  /** Create or replace the secret for (service, account). */
  set(service: string, account: string, secret: string): KeychainOutcome<void>;
  /** Delete the item for (service, account); ok even if it was absent. */
  remove(service: string, account: string): KeychainOutcome<void>;
  /** Cheap, side-effect-free probe; never throws. Used by the selector. */
  reachable(): boolean;
}

/** Raised when a backend that selection deemed reachable later reports
 *  `unavailable` mid-operation (e.g. the keyring was locked between the probe
 *  and the write). Surfaced rather than silently dropping the credential. */
export class KeychainUnavailableError extends Error {
  constructor(op: string) {
    super(`OS keychain became unavailable during ${op}`);
    this.name = "KeychainUnavailableError";
  }
}

function parseCredentials(secret: string): ProjectCredentials | null {
  try {
    const v = JSON.parse(secret) as Partial<ProjectCredentials>;
    if (
      v && typeof v.accessToken === "string" &&
      typeof v.refreshToken === "string" &&
      typeof v.accessExpiresAt === "number"
    ) {
      return {
        accessToken: v.accessToken,
        refreshToken: v.refreshToken,
        accessExpiresAt: v.accessExpiresAt,
      };
    }
  } catch { /* fall through */ }
  return null; // corrupt item must not wedge auth (mirrors the file store)
}

/**
 * `CredentialStore` backed by a native keychain. Serialises `ProjectCredentials`
 * as the JSON secret of a generic-password / credential item keyed by API URL.
 */
export class KeychainCredentialStore implements CredentialStore {
  readonly kind = "keychain" as const;

  constructor(private readonly backend: KeychainBackend) {}

  // A backend `unavailable` surfaces as a rejected promise (not a synchronous
  // throw), honouring the `CredentialStore` contract — the sync FFI result is
  // wrapped in Promise.resolve/reject.
  load(apiUrl: string): Promise<ProjectCredentials | null> {
    const account = keyFor(apiUrl);
    const out = this.backend.get(KEYCHAIN_SERVICE, account);
    if (out.kind === "unavailable") return Promise.reject(new KeychainUnavailableError("load"));
    if (out.kind === "ok") return Promise.resolve(parseCredentials(out.value));

    // miss under the current name → one-time migration from an earlier name,
    // if an item exists there: copy it forward, drop the old one only once the
    // copy is written (else it is the only copy, moved next time), and return
    // it. `unavailable`/`miss` there → try the next, then null.
    for (const service of LEGACY_KEYCHAIN_SERVICES) {
      const legacy = this.backend.get(service, account);
      if (legacy.kind !== "ok") continue;
      const creds = parseCredentials(legacy.value);
      if (creds && this.backend.set(KEYCHAIN_SERVICE, account, legacy.value).kind === "ok") {
        this.backend.remove(service, account);
      }
      return Promise.resolve(creds);
    }
    return Promise.resolve(null);
  }

  save(apiUrl: string, creds: ProjectCredentials): Promise<void> {
    const out = this.backend.set(KEYCHAIN_SERVICE, keyFor(apiUrl), JSON.stringify(creds));
    if (out.kind === "unavailable") return Promise.reject(new KeychainUnavailableError("save"));
    return Promise.resolve();
  }

  delete(apiUrl: string): Promise<void> {
    const account = keyFor(apiUrl);
    const out = this.backend.remove(KEYCHAIN_SERVICE, account);
    // Clear any lingering item under an earlier name too, so logout leaves nothing
    // behind (best-effort — a legacy miss/unavailable must not fail the logout).
    for (const service of LEGACY_KEYCHAIN_SERVICES) this.backend.remove(service, account);
    if (out.kind === "unavailable") return Promise.reject(new KeychainUnavailableError("delete"));
    return Promise.resolve();
  }
}
