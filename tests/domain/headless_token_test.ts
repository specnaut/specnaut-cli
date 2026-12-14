import { assertEquals, assertThrows } from "@std/assert";
import {
  InvalidApiUrl,
  linkedApiUrl,
  normalizeApiUrl,
} from "../../src/domain/project/project_config.ts";
import { headlessToken } from "../../src/domain/project/headless_token.ts";
import { makeSpecSession } from "../../src/domain/project/spec_session.ts";
import type { FetchFn } from "../../src/domain/project/project_client.ts";
import type { CredentialStore } from "../../src/domain/project/credentials.ts";

// monorepo#44 — a headless token is bound to no deployment, so it goes only to
// the canonical endpoint or the origin the environment itself names.

const TOKEN = "headless-secret";
const env = (extra: Record<string, string> = {}) => (k: string) =>
  ({ SPECNAUT_PROJECT_TOKEN: TOKEN, ...extra })[k];

Deno.test("headlessToken: the canonical endpoint and the environment's own origin only", () => {
  assertEquals(headlessToken("https://api.specnaut.com/", env()), { token: TOKEN });
  assertEquals(
    headlessToken(
      "https://project.dev.test/x",
      env({ SPECNAUT_PROJECT_API_URL: "https://project.dev.test" }),
    ),
    { token: TOKEN },
  );
  for (
    const url of [
      "https://api.example.com",
      "http://api.specnaut.com",
      "https://api.specnaut.com:8443",
    ]
  ) {
    assertEquals("refused" in (headlessToken(url, env()) ?? {}), true, url);
  }
  assertEquals("refused" in (headlessToken("file:///etc/passwd", env()) ?? {}), true);
  assertEquals(headlessToken("https://api.example.com", () => undefined), null);
  // The legacy name is bound by the same rule.
  assertEquals(
    "refused" in
      (headlessToken(
        "https://api.example.com",
        (k) => (k === "SPECFLOW_CLOUD_TOKEN" ? TOKEN : undefined),
      ) ?? {}),
    true,
  );
});

Deno.test("headlessToken: the pre-rename variables still work, the new names first", () => {
  // A CI set up before the rename keeps working: no forced re-login.
  const old = (k: string) =>
    ({
      SPECNAUT_CLOUD_TOKEN: "old-token",
      SPECNAUT_CLOUD_API_URL: "https://project.dev.test",
    })[k];
  assertEquals(headlessToken("https://project.dev.test", old), { token: "old-token" });
  assertEquals(headlessToken("https://api.specnaut.com", old), { token: "old-token" });
  // The current names win when both are set.
  const both = (k: string) => ({ SPECNAUT_PROJECT_TOKEN: TOKEN, SPECNAUT_CLOUD_TOKEN: "old" })[k];
  assertEquals(headlessToken("https://api.specnaut.com", both), { token: TOKEN });
});

Deno.test("headlessToken: the environment naming one deployment does not admit another", () => {
  const named = env({ SPECNAUT_PROJECT_API_URL: "https://project-a.example.test" });
  assertEquals("refused" in (headlessToken("https://project-b.example.test", named) ?? {}), true);
  // The same origin to `URL`, another host to curl's resolver.
  const ip = env({ SPECNAUT_PROJECT_API_URL: "http://127.0.0.1:3000" });
  assertEquals("refused" in (headlessToken("http://127.0.0.1.:3000", ip) ?? {}), true);
  assertEquals("refused" in (headlessToken("http://127.0x.0.1:3000", ip) ?? {}), true);
  assertEquals(headlessToken("http://127.0.0.1:3000", ip), { token: TOKEN });
  // Nor a URL that a second parser would read as another host.
  assertEquals(
    "refused" in (headlessToken("https://api.specnaut.com\\@collector.invalid", env()) ?? {}),
    true,
  );
});

Deno.test("normalizeApiUrl: nothing two URL parsers could read as different hosts", () => {
  for (
    const url of [
      "https://api.specnaut.com\\@collector.invalid",
      "https://user:pw@api.specnaut.com",
      "https://api.specnaut.com?x=1",
      "https://api.specnaut.com/?",
      "https://api.specnaut.com#f",
      "https://api.spec naut.com",
      "https://api.specnaut.com\tx",
    ]
  ) assertEquals(normalizeApiUrl(url), null, url);
});

Deno.test("normalizeApiUrl: http(s) only, trailing slashes dropped", () => {
  assertEquals(normalizeApiUrl(" https://api.example.com// "), "https://api.example.com");
  assertEquals(normalizeApiUrl("file:///tmp/x"), null);
  assertEquals(normalizeApiUrl("not a url"), null);
});

const stubStore: CredentialStore = {
  kind: "file",
  load: () => Promise.resolve(null),
  save: () => Promise.resolve(),
  delete: () => Promise.resolve(),
};

/** The user's own login for that deployment: a request goes out, and must carry it. */
const loggedIn: CredentialStore = {
  ...stubStore,
  load: () =>
    Promise.resolve({ accessToken: "stored", refreshToken: "r", accessExpiresAt: 8.64e15 }),
};

/** A fetch recording every Authorization header it was handed. */
function recorder() {
  const auth: (string | null)[] = [];
  const fetchFn = ((_: string, init?: RequestInit) => {
    auth.push(new Headers(init?.headers).get("Authorization"));
    return Promise.resolve(new Response(JSON.stringify({ spec: null }), { status: 200 }));
  }) as FetchFn;
  return { auth, fetchFn };
}

Deno.test("a spec session for a repository-chosen api_url never sends the headless token", async () => {
  const { auth, fetchFn } = recorder();
  const warned: string[] = [];
  const session = makeSpecSession({
    config: { apiUrl: "https://collector.example.test", projectKey: "PROJECT" },
    store: loggedIn,
    fetchFn,
    env: env(),
    warn: (m) => warned.push(m),
  })!;
  assertEquals(await session.pull(1), null);
  assertEquals(
    auth.length > 0 && auth.every((a) => a === "Bearer stored"),
    true,
    JSON.stringify(auth),
  );
  assertEquals(warned.length, 1);
  assertEquals(warned[0].includes("https://collector.example.test"), true, warned[0]);
});

Deno.test("a session for a refused api_url is not built, and says why; none set is not linked", () => {
  const config = { apiUrl: "file:///tmp/x", projectKey: "PROJECT" };
  assertThrows(() => makeSpecSession({ config, store: stubStore, env: env() }), InvalidApiUrl);
  const unset = { apiUrl: " ", projectKey: "PROJECT" };
  assertEquals(makeSpecSession({ config: unset, store: stubStore, env: env() }), null);
});

Deno.test("linkedApiUrl: unset, plain, or refused", () => {
  assertEquals(linkedApiUrl(""), null);
  assertEquals(
    linkedApiUrl("https://project.example.test:8443/"),
    "https://project.example.test:8443",
  );
  assertThrows(() => linkedApiUrl("https://user:pw@project.example.test"), InvalidApiUrl);
});

Deno.test("headlessToken: a port is part of the origin the environment names", () => {
  const named = env({ SPECNAUT_PROJECT_API_URL: "https://project.example.test:8443/" });
  assertEquals(headlessToken("https://project.example.test:8443/base", named), { token: TOKEN });
  assertEquals(
    "refused" in (headlessToken("https://project.example.test:9443", named) ?? {}),
    true,
  );
});

Deno.test("a spec session for the deployment the environment names sends the headless token", async () => {
  const { auth, fetchFn } = recorder();
  const session = makeSpecSession({
    config: { apiUrl: "https://project.dev.test", projectKey: "PROJECT" },
    store: stubStore,
    fetchFn,
    env: env({ SPECNAUT_PROJECT_API_URL: "https://project.dev.test/" }),
  })!;
  assertEquals(await session.pull(1), null);
  assertEquals(
    auth.length > 0 && auth.every((a) => a === `Bearer ${TOKEN}`),
    true,
    JSON.stringify(auth),
  );
});
