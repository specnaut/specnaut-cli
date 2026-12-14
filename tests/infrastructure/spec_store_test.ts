import { assertEquals, assertRejects } from "@std/assert";
import { PATTERNS } from "../domain/project_patterns_fixture.ts";
import { ProjectSpecStore } from "../../src/infrastructure/spec/project_spec_store.ts";
import { LocalSpecStore } from "../../src/infrastructure/spec/local_spec_store.ts";
import { makeSpecSession } from "../../src/domain/project/spec_session.ts";
import type { FetchFn } from "../../src/domain/project/project_client.ts";
import type { CredentialStore } from "../../src/domain/project/credentials.ts";

// Spec 020 / FR-002 — the SpecStore adapters. ProjectSpecStore.pull delegates to a
// (fake-fetch) session; LocalSpecStore's project-only verbs reject with one clear
// message so a misdirected call never silently succeeds.

const API = "https://api.example.com";

const stubStore: CredentialStore = {
  kind: "file",
  load: () => Promise.resolve(null),
  save: () => Promise.resolve(),
  delete: () => Promise.resolve(),
};

function projectStore(fetchFn: FetchFn) {
  const session = makeSpecSession({
    patterns: PATTERNS,
    config: { apiUrl: API, projectKey: "PROJECT" },
    store: stubStore,
    fetchFn,
    // The test deployment is named by the environment, so the headless token may go there.
    env: (k) => ({ SPECNAUT_PROJECT_TOKEN: "headless-token", SPECNAUT_PROJECT_API_URL: API })[k],
  })!;
  return new ProjectSpecStore(session);
}

function jsonFetch(status: number, body: unknown): FetchFn {
  return (() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    )) as FetchFn;
}

Deno.test("ProjectSpecStore.pull returns the task's steps (sorted)", async () => {
  const store = projectStore(jsonFetch(200, {
    spec: {
      taskNumber: 154,
      title: "t",
      steps: [
        { key: "plan", name: "Plan", order: 2, body: "b2" },
        { key: "specify", name: "Specify", order: 1, body: "b1" },
      ],
    },
  }));
  const steps = await store.pull(154);
  assertEquals(steps?.map((s) => s.key), ["specify", "plan"]);
});

Deno.test("ProjectSpecStore.pull returns null when the task has no project spec", async () => {
  const store = projectStore(jsonFetch(200, { spec: null }));
  assertEquals(await store.pull(154), null);
});

Deno.test("ProjectSpecStore.push upserts without throwing on 200", async () => {
  const store = projectStore(jsonFetch(200, {}));
  await store.push(154, [{ key: "specify", name: "Specify", order: 1, body: "b" }]);
});

Deno.test("LocalSpecStore.pull rejects with a clear project-only message", async () => {
  const err = await assertRejects(() => new LocalSpecStore().pull(1), Error);
  assertEquals(err.message.includes("commands of the `project` spec backend"), true);
  assertEquals(err.message.includes("local spec backend"), true);
});

Deno.test("LocalSpecStore.push rejects with a clear project-only message", async () => {
  const err = await assertRejects(
    () => new LocalSpecStore().push(1, [{ key: "specify", name: "Specify", order: 1, body: "b" }]),
    Error,
  );
  assertEquals(err.message.includes("commands of the `project` spec backend"), true);
});

Deno.test("LocalSpecStore advertises the local key", () => {
  assertEquals(new LocalSpecStore().key, "local");
});
