import { assert, assertEquals, assertRejects } from "@std/assert";
import { fromFileUrl } from "@std/path";
import { CloudApiError, CloudClient } from "../../src/domain/cloud/cloud_client.ts";
import { SpecClient } from "../../src/domain/cloud/spec_client.ts";
import { envFetch, isSeat, SEAT } from "../../src/domain/cloud/cloud_wire.ts";
import { PATTERNS } from "./cloud_patterns_fixture.ts";

// cli#882: the binary's own Cloud writes (a task `specify` creates, a spec it pushes) credit the
// acting agent as request.sh's do, and under SPECNAUT_REQUEST_ONCE no request outlives its bound:
// `specnaut cloud token` refreshing for an attribution call included.

const API = "https://api.example.com";
const TASK = { ok: true, task: { number: 7, title: "t", columnId: "c1" } };

/** A fetch that answers `json`, recording each request's method and X-Specnaut-Agent. */
function recorder(json: unknown = TASK) {
  const seen: { method: string; agent: string | null }[] = [];
  const fn = ((_input: string | URL | Request, init?: RequestInit) => {
    const agent = new Headers(init?.headers).get("X-Specnaut-Agent");
    seen.push({ method: init?.method ?? "GET", agent });
    return Promise.resolve(Response.json(json, { status: 201 }));
  }) as typeof fetch;
  return { fn, seen };
}

/** `envFetch` over `fn` with only `vars` set, and the warnings it gave. */
function wrapped(fn: typeof fetch, vars: Record<string, string>, timeoutMs?: number) {
  const warnings: string[] = [];
  const f = envFetch(fn, (k) => vars[k], (m) => warnings.push(m), timeoutMs);
  return { f, warnings };
}

Deno.test("a write the binary makes carries the acting agent; a read does not", async () => {
  const { fn, seen } = recorder();
  const { f, warnings } = wrapped(fn, { SPECNAUT_AGENT: "developer" });
  await new CloudClient(API, f, PATTERNS).createTask("tok", "K", "t");
  await new CloudClient(API, f).listColumns("tok", "K").catch(() => {});
  await new SpecClient(API, f, PATTERNS).ensure("tok", "K", 7).catch(() => {});
  assertEquals(seen, [
    { method: "POST", agent: "developer" },
    { method: "GET", agent: null },
    { method: "POST", agent: "developer" },
  ]);
  assertEquals(warnings, []);
});

Deno.test("no agent, or one that is not a seat: no header, one warning for the second", async () => {
  for (const [vars, warned] of [[{}, 0], [{ SPECNAUT_AGENT: "Developer" }, 1]] as const) {
    const { fn, seen } = recorder();
    const { f, warnings } = wrapped(fn, vars);
    const client = new CloudClient(API, f, PATTERNS);
    await client.createTask("tok", "K", "a");
    await client.createTask("tok", "K", "b");
    assertEquals(seen.map((s) => s.agent), [null, null]);
    assertEquals(warnings.length, warned, warnings.join("\n"));
  }
});

Deno.test("the seat rule is request.sh's, spelled once more and held equal here", async () => {
  const script = await Deno.readTextFile(
    fromFileUrl(
      new URL("../../templates/core/skills/task/scripts/cloud/request.sh", import.meta.url),
    ),
  );
  assertEquals(script.match(/ seat='([^']+)'/)?.[1], SEAT.source);
  assert(script.includes('[ "${#AGENT}" -le 40 ]'));
  assertEquals([isSeat("a".repeat(40)), isSeat("a".repeat(41)), isSeat("dev\n")], [
    true,
    false,
    false,
  ]);
});

Deno.test("under SPECNAUT_REQUEST_ONCE a token refresh that hangs is Cloud unreachable", async () => {
  const hangs =
    ((_i: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
  const { f } = wrapped(hangs, { SPECNAUT_REQUEST_ONCE: "1" }, 20);
  const e = await assertRejects(() => new CloudClient(API, f).refresh("r"), CloudApiError);
  assertEquals(e.status, 0);
});
