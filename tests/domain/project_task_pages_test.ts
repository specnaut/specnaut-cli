import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { ProjectApiError, ProjectClient } from "../../src/domain/project/project_client.ts";
import {
  encodeCursor,
  MAX_TASK_PAGES,
  PAGE_CASES,
  tasks,
} from "../scripts/project_task_pages_cases.ts";

/**
 * `GET /api/v1/tasks` answers one page of at most 200 tasks: `{ ok, tasks, truncated, cursor,
 * hasMore }`, the next read with `&cursor=<cursor>` while `hasMore` is true. `specnaut project board`
 * reads `listTasks`, which reads every page, so a board past 200 tasks is shown whole. A deployment
 * that predates paging sends no `hasMore`: its one answer is the list. Anything that would leave a
 * page unread rejects, and no partial list is returned. The rules are project_task_pages_cases.ts's,
 * which the backlog's `tasks.sh` is held to as well.
 */

const API = "https://api.example.com";
const LIST = `${API}/api/v1/tasks?projectKey=K`;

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

const numbers = (ts: { number: number }[]) => ts.map((t) => t.number);

for (const c of PAGE_CASES) {
  Deno.test(`listTasks: ${c.name}`, async () => {
    const pages: Record<string, unknown> = { [LIST]: c.first };
    for (const [cursor, page] of Object.entries(c.after ?? {})) {
      pages[`${LIST}&cursor=${encodeCursor(cursor)}`] = page;
    }
    const { fn, urls, auth } = pagedFetch(pages);
    const read = new ProjectClient(API, fn).listTasks("AT", "K");
    if ("tasks" in c.outcome) assertEquals(numbers(await read), c.outcome.tasks);
    else if ("refused" in c.outcome) {
      assertStringIncludes(String(await assertRejects(() => read)), c.outcome.refused);
    } else assertEquals((await assertRejects(() => read, ProjectApiError)).status, 404);
    assertEquals(urls, [LIST, ...c.asked.map((a) => `${LIST}&cursor=${encodeCursor(a)}`)]);
    assertEquals(auth, urls.map(() => "Bearer AT"));
  });
}

/** readJson reads a 200 with no body as `{}`: a page with no task list, which `listTasks` refuses. */
Deno.test("listTasks: a later page answered with no body rejects", async () => {
  const { fn } = pagedFetch({
    [LIST]: { ok: true, tasks: tasks(5), hasMore: true, cursor: "p1" },
    [`${LIST}&cursor=p1`]: "",
  });
  const e = await assertRejects(() => new ProjectClient(API, fn).listTasks("AT", "K"));
  assertStringIncludes(String(e), "no task list");
});

Deno.test("listTasks: past its page bound the read rejects", async () => {
  const urls: string[] = [];
  const endless = ((input: string | URL | Request) => {
    urls.push(String(input));
    const n = urls.length;
    const body = { ok: true, tasks: tasks(n), hasMore: true, cursor: `p${n}` };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  }) as typeof fetch;
  const e = await assertRejects(() => new ProjectClient(API, endless).listTasks("AT", "K"));
  assertStringIncludes(String(e), `runs past ${MAX_TASK_PAGES} pages`);
  assertEquals(urls.length, MAX_TASK_PAGES);
});
