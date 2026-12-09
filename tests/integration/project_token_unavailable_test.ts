import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { requireProjectToken } from "../../src/cli/handlers/project_token.ts";
import { ProjectClient } from "../../src/domain/project/project_client.ts";
import type { CredentialStore } from "../../src/domain/project/credentials.ts";

// cli#735 — a logged-in user whose Specnaut Project is down is not told to log in.

const API = "https://project.example.com";

function storeWith(login: boolean): CredentialStore {
  return {
    kind: "file",
    load: () =>
      Promise.resolve(login ? { accessToken: "A", refreshToken: "R", accessExpiresAt: 0 } : null),
    save: () => Promise.resolve(),
    delete: () => Promise.reject(new Error("the login must be kept")),
  };
}

async function errorsOf(fetchFn: typeof fetch, store: CredentialStore) {
  const { error, log } = console;
  const lines: string[] = [];
  const out: string[] = [];
  console.error = (...a: unknown[]) => void lines.push(a.join(" "));
  console.log = (...a: unknown[]) => void out.push(a.join(" "));
  try {
    const token = await requireProjectToken(API, new ProjectClient(API, fetchFn), store);
    return { token, err: lines.join("\n"), out: out.join("\n") };
  } finally {
    console.error = error;
    console.log = log;
  }
}

const unused = (() => Promise.reject(new Error("no request expected"))) as typeof fetch;

Deno.test("requireProjectToken: Specnaut Project unreachable, or failing, is said so — no login prompt", async () => {
  for (
    const fetchFn of [
      () => Promise.reject(new TypeError("offline")),
      () => Promise.resolve(new Response("{}", { status: 503 })),
    ] as (typeof fetch)[]
  ) {
    const { token, err } = await errorsOf(fetchFn, storeWith(true));
    assertEquals(token, null);
    assertStringIncludes(err, "cannot be reached");
    assertEquals(err.includes("login` "), false, err);
    assertEquals(err.includes("not authenticated"), false, err);
  }
});

Deno.test("requireProjectToken: an answer that is no verdict is said so — no login prompt", async () => {
  const proxy = (() => Promise.resolve(new Response("<html>", { status: 200 }))) as typeof fetch;
  const { token, err } = await errorsOf(proxy, storeWith(true));
  assertEquals(token, null);
  assertStringIncludes(err, "answered unexpectedly");
  assertEquals(err.includes("not authenticated"), false, err);
});

Deno.test("requireProjectToken: with no login, it says to log in", async () => {
  const { token, err } = await errorsOf(unused, storeWith(false));
  assertEquals(token, null);
  assertStringIncludes(err, "not authenticated");
  assertStringIncludes(err, "specnaut project login");
  // orgs, board and login never read SPECNAUT_PROJECT_TOKEN: setting it would not help them.
  assertEquals(err.includes("SPECNAUT_PROJECT_TOKEN"), false, err);
});

Deno.test("requireProjectToken: a redirect is not an outage: nothing says to retry", async () => {
  const moved = (() => Promise.resolve(new Response("{}", { status: 307 }))) as typeof fetch;
  const { token, err } = await errorsOf(moved, storeWith(true));
  assertEquals(token, null);
  assertStringIncludes(err, "redirected the request");
  assertEquals(/cannot be reached|retry/.test(err), false, err);
  assertEquals(err.includes("not authenticated"), false, err);
});

Deno.test("requireProjectToken: a valid login returns its token and prints nothing", async () => {
  const store: CredentialStore = {
    ...storeWith(true),
    load: () => Promise.resolve({ accessToken: "A", refreshToken: "R", accessExpiresAt: 8.64e15 }),
  };
  assertEquals(await errorsOf(unused, store), { token: "A", err: "", out: "" });
});

Deno.test("requireProjectToken: an error that is not Specnaut Project's is not dressed up as an outage", async () => {
  const bug = (() => Promise.reject(new RangeError("bug"))) as typeof fetch;
  await assertRejects(() => errorsOf(bug, storeWith(true)), RangeError);
});
