import { assertEquals } from "@std/assert";
import {
  KEYCHAIN_SERVICE,
  type KeychainBackend,
  KeychainCredentialStore,
  type KeychainOutcome,
  LEGACY_KEYCHAIN_SERVICES,
} from "../../src/infrastructure/keychain/keychain_backend.ts";
import { keyFor } from "../../src/infrastructure/credential_store.ts";

const CREDS = { accessToken: "a", refreshToken: "r", accessExpiresAt: 123 };
const CREDS_JSON = JSON.stringify(CREDS);
const API = "https://api.specnaut.com";

/** In-memory keychain keyed by `service\x00account`, recording removes. */
function memBackend(seed: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(seed));
  const removed: string[] = [];
  const k = (s: string, a: string) => `${s}\x00${a}`;
  const backend: KeychainBackend = {
    platform: "macos",
    get(service, account): KeychainOutcome<string> {
      const v = store.get(k(service, account));
      return v === undefined ? { kind: "miss" } : { kind: "ok", value: v };
    },
    set(service, account, secret): KeychainOutcome<void> {
      store.set(k(service, account), secret);
      return { kind: "ok", value: undefined };
    },
    remove(service, account): KeychainOutcome<void> {
      removed.push(k(service, account));
      store.delete(k(service, account));
      return { kind: "ok", value: undefined };
    },
    reachable: () => true,
  };
  return { backend, store, removed, k };
}

Deno.test("the current service is specnaut-project; both earlier names are read through", () => {
  assertEquals(KEYCHAIN_SERVICE, "specnaut-project");
  assertEquals(LEGACY_KEYCHAIN_SERVICES, ["specnaut-cloud", "specflow-cloud"]);
});

for (const legacy of LEGACY_KEYCHAIN_SERVICES) {
  Deno.test(`load migrates a ${legacy} item forward to ${KEYCHAIN_SERVICE}`, async () => {
    const acct = keyFor(API);
    const { backend, store, removed, k } = memBackend({
      [`${legacy}\x00${acct}`]: CREDS_JSON,
    });
    const store2 = new KeychainCredentialStore(backend);

    const loaded = await store2.load(API);
    assertEquals(loaded, CREDS);
    // Copied forward under the current name: a login from before is not asked again …
    assertEquals(store.get(k(KEYCHAIN_SERVICE, acct)), CREDS_JSON);
    // … and the legacy item was dropped.
    assertEquals(removed.includes(k(legacy, acct)), true);
    assertEquals(store.has(k(legacy, acct)), false);
  });
}

Deno.test("load prefers the current-brand item and never touches legacy when present", async () => {
  const acct = keyFor(API);
  const { backend, removed, k } = memBackend({
    [`${KEYCHAIN_SERVICE}\x00${acct}`]: CREDS_JSON,
  });
  const loaded = await new KeychainCredentialStore(backend).load(API);
  assertEquals(loaded, CREDS);
  // No migration read/remove of a legacy service happened.
  for (const legacy of LEGACY_KEYCHAIN_SERVICES) {
    assertEquals(removed.includes(k(legacy, acct)), false);
  }
});

Deno.test("load returns null when neither brand has an item", async () => {
  const { backend } = memBackend();
  assertEquals(await new KeychainCredentialStore(backend).load(API), null);
});

Deno.test("delete removes the current and every legacy item", async () => {
  const acct = keyFor(API);
  const { backend, removed, k } = memBackend({
    [`${KEYCHAIN_SERVICE}\x00${acct}`]: CREDS_JSON,
    ...Object.fromEntries(LEGACY_KEYCHAIN_SERVICES.map((s) => [`${s}\x00${acct}`, CREDS_JSON])),
  });
  await new KeychainCredentialStore(backend).delete(API);
  assertEquals(removed.includes(k(KEYCHAIN_SERVICE, acct)), true);
  for (const legacy of LEGACY_KEYCHAIN_SERVICES) {
    assertEquals(removed.includes(k(legacy, acct)), true);
  }
});

Deno.test("a legacy item survives when the copy forward could not be written", async () => {
  const acct = keyFor(API);
  const legacy = LEGACY_KEYCHAIN_SERVICES[0];
  const { backend, store, k } = memBackend({ [`${legacy}\x00${acct}`]: CREDS_JSON });
  // The keyring went away between the read and the write.
  backend.set = () => ({ kind: "unavailable" });

  // The login still works this time …
  assertEquals(await new KeychainCredentialStore(backend).load(API), CREDS);
  // … and is not lost: the only copy stays where it was, to be moved next time.
  assertEquals(store.get(k(legacy, acct)), CREDS_JSON);
});
