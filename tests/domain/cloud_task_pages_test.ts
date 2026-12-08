import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { CloudApiError, CloudClient } from "../../src/domain/cloud/cloud_client.ts";

/**
 * `GET /api/v1/tasks` answers one page of at most 200 tasks: `{ ok, tasks, truncated, cursor,
 * hasMore }`, the next read with `&cursor=<cursor>` while `hasMore` is true. `specnaut cloud board`
 * reads `listTasks`, which reads every page, so a board past 200 tasks is shown whole. A deployment
 * that predates paging sends no `hasMore`: its one answer is the list. Anything that would leave a
 * page unread rejects, and no partial list is returned.
 */

const API = "https://api.example.com";
const LIST = `${API}/api/v1/tasks?projectKey=K`;
/** Mirrors the bound in `cloud_tasks.ts`: the read that would need one more page rejects. */
const MAX_PAGES = 100;

/** A fetch answering each URL from `pages` (a 404 for any other), recording the URLs and tokens. */
function pagedFetch(pages: Record<string, unknown>, status = 200) {
  const urls: string[] = [];
  const auth: (string | null)[] = [];
  const fn = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    auth.push(new Headers(init?.headers).get("Authorization"));
    const body = pages[url];
    return Promise.resolve(
      // A string is sent as the body itself: "" is a 200 with no body.
      new Response(
        typeof body === "string" ? body : JSON.stringify(body ?? { error: "no such page" }),
        {
          status: body === undefined ? 404 : status,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
  }) as typeof fetch;
  return { fn, urls, auth };
}

const task = (number: number) => ({ number, title: `T${number}`, columnId: "c1" });
const numbers = (ts: { number: number }[]) => ts.map((t) => t.number);

Deno.test("listTasks: every page is read, in order, the cursor percent-encoded", async () => {
  const { fn, urls, auth } = pagedFetch({
    [LIST]: {
      ok: true,
      tasks: [task(5), task(6)],
      truncated: true,
      hasMore: true,
      cursor: "a+b/c=",
    },
    [`${LIST}&cursor=a%2Bb%2Fc%3D`]: { ok: true, tasks: [task(7)], hasMore: true, cursor: "z2" },
    [`${LIST}&cursor=z2`]: { ok: true, tasks: [task(8)], hasMore: false, cursor: null },
  });
  assertEquals(numbers(await new CloudClient(API, fn).listTasks("AT", "K")), [5, 6, 7, 8]);
  assertEquals(urls, [LIST, `${LIST}&cursor=a%2Bb%2Fc%3D`, `${LIST}&cursor=z2`]);
  assertEquals(auth, ["Bearer AT", "Bearer AT", "Bearer AT"]);
});

Deno.test("listTasks: a cursor's !*'() are percent-encoded too, as tasks.sh sends them", async () => {
  const next = `${LIST}&cursor=a%28b%29%21%2A%27c`;
  const { fn, urls } = pagedFetch({
    [LIST]: { ok: true, tasks: [task(5)], hasMore: true, cursor: "a(b)!*'c" },
    [next]: { ok: true, tasks: [task(6)], hasMore: false },
  });
  assertEquals(numbers(await new CloudClient(API, fn).listTasks("AT", "K")), [5, 6]);
  assertEquals(urls, [LIST, next]);
});

Deno.test("listTasks: a deployment that predates paging is read once", async () => {
  const { fn, urls } = pagedFetch({ [LIST]: { ok: true, tasks: [task(5), task(6)] } });
  assertEquals(numbers(await new CloudClient(API, fn).listTasks("AT", "K")), [5, 6]);
  assertEquals(urls, [LIST]);
});

Deno.test("listTasks: a page that cannot be read rejects with the API's status", async () => {
  const { fn, urls } = pagedFetch({
    [LIST]: { ok: true, tasks: [task(5)], hasMore: true, cursor: "stale" },
  });
  const e = await assertRejects(() => new CloudClient(API, fn).listTasks("AT", "K"), CloudApiError);
  assertEquals(e.status, 404);
  assertEquals(urls.length, 2);
});

Deno.test("listTasks: a cursor the API already gave rejects", async () => {
  const { fn, urls } = pagedFetch({
    [LIST]: { ok: true, tasks: [task(5)], hasMore: true, cursor: "p1" },
    [`${LIST}&cursor=p1`]: { ok: true, tasks: [task(6)], hasMore: true, cursor: "p1" },
  });
  const e = await assertRejects(() => new CloudClient(API, fn).listTasks("AT", "K"));
  assertStringIncludes(String(e), "repeated");
  assertEquals(urls.length, 2);
});

Deno.test("listTasks: more pages and no cursor, or a hasMore that is no boolean, rejects", async () => {
  for (
    const page of [
      { ok: true, tasks: [task(5)], hasMore: true },
      { ok: true, tasks: [task(5)], hasMore: true, cursor: "" },
      { ok: true, tasks: [task(5)], hasMore: "yes", cursor: "p1" },
    ]
  ) {
    // Any page after the first would end the list: only the guard can reject.
    const last = { ok: true, tasks: [task(6)], hasMore: false };
    const after = ["", "p1", "undefined", "null"].map((c) => [`${LIST}&cursor=${c}`, last]);
    const { fn, urls } = pagedFetch({ [LIST]: page, ...Object.fromEntries(after) });
    const e = await assertRejects(() => new CloudClient(API, fn).listTasks("AT", "K"));
    assertStringIncludes(String(e), "the task list", JSON.stringify(page));
    assertEquals(urls, [LIST], JSON.stringify(page));
  }
});

/** readJson reads a body that is no JSON object as `{}`: no task list, so no page of the board. */
Deno.test("listTasks: a page with no task list rejects, a later one too", async () => {
  for (
    const [first, second] of [
      [{ ok: true, hasMore: false }, undefined],
      [{ ok: true, tasks: { number: 5 } }, undefined],
      [{ ok: true, tasks: [task(5)], hasMore: true, cursor: "p1" }, ""],
      [{ ok: true, tasks: [task(5)], hasMore: true, cursor: "p1" }, { ok: true, hasMore: false }],
    ]
  ) {
    const { fn } = pagedFetch({ [LIST]: first, [`${LIST}&cursor=p1`]: second });
    const e = await assertRejects(() => new CloudClient(API, fn).listTasks("AT", "K"));
    assertStringIncludes(String(e), "no task list", JSON.stringify([first, second]));
  }
});

Deno.test("listTasks: past its page bound the read rejects", async () => {
  const urls: string[] = [];
  const endless = ((input: string | URL | Request) => {
    urls.push(String(input));
    const n = urls.length;
    const body = { ok: true, tasks: [task(n)], hasMore: true, cursor: `p${n}` };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  }) as typeof fetch;
  const e = await assertRejects(() => new CloudClient(API, endless).listTasks("AT", "K"));
  assertStringIncludes(String(e), `${MAX_PAGES} pages`);
  assertEquals(urls.length, MAX_PAGES);
});
