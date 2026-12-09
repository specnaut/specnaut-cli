import { assertEquals, assertStringIncludes } from "@std/assert";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import { encodeCursor, MAX_TASK_PAGES, PAGE_CASES, tasks } from "./project_task_pages_cases.ts";

/**
 * `GET /api/v1/tasks` answers one page of at most 200 tasks: `{ ok, tasks, truncated, cursor,
 * hasMore }`, the next page read with `&cursor=<cursor>` while `hasMore` is true. The Specnaut Project
 * `tasks.sh` drains every page through `request.sh` and prints the tasks as one `{tasks: [...]}`,
 * so the **list**, **column** and **open children** rows of `backlog.md` read the whole board, not
 * its first 200 tasks. A deployment that predates paging sends no `hasMore`: its one answer is
 * the list. Anything else that would leave a page unread fails the run, and prints nothing. The
 * rules are project_task_pages_cases.ts's, which `listTasks` is held to as well.
 */

/**
 * The `curl` `request.sh` runs: each URL logged to `urls.log`, each page answered from
 * `page-<cursor>.json` (`page-0.json` when the URL carries no cursor), and no such file an HTTP
 * error.
 */
const CURL = `#!/usr/bin/env bash
cat >/dev/null
url=""
for a in "$@"; do case $a in http*) url=$a ;; esac; done
printf '%s\\n' "$url" >>"$FAKE_ROOT/urls.log"
c=0
case $url in *'&cursor='*) c=\${url##*&cursor=}; c=\${c%%&*} ;; esac
f="$FAKE_ROOT/page-$c.json"
[ -f "$f" ] || exit 22
printf '%s\\n200' "$(cat "$f")"
`;

/** A project on Specnaut Project whose curl answers from the given pages, for the length of `fn`. */
async function withPages(
  pages: Record<string, unknown>,
  fn: (p: Project) => Promise<void>,
): Promise<void> {
  const p = await project("project");
  try {
    await p.write("bin/curl", CURL);
    await p.write("urls.log", "");
    for (const [cursor, page] of Object.entries(pages)) {
      await p.write(`page-${cursor}.json`, typeof page === "string" ? page : JSON.stringify(page));
    }
    await fn(p);
  } finally {
    await p.cleanup();
  }
}

/** The URLs curl was handed, in order, from the API base on. */
async function urls(p: Project): Promise<string[]> {
  return (await p.read("urls.log")).split("\n").filter((l) => l)
    .map((u) => u.slice(u.indexOf("/api/v1")));
}

const BASE = "/api/v1/tasks?projectKey=K";

for (const c of PAGE_CASES) {
  Deno.test(`project tasks.sh: ${c.name}`, () => {
    const pages: Record<string, unknown> = { "0": c.first };
    for (const [cursor, page] of Object.entries(c.after ?? {})) pages[encodeCursor(cursor)] = page;
    return withPages(pages, async (p) => {
      const r = await p.run("tasks.sh", []);
      assertEquals(await urls(p), [
        BASE,
        ...c.asked.map((a) => `${BASE}&cursor=${encodeCursor(a)}`),
      ]);
      if ("tasks" in c.outcome) {
        assertEquals(r.code, 0, r.stderr);
        const read = JSON.parse(r.stdout).tasks.map((t: { number: number }) => t.number);
        assertEquals(read, c.outcome.tasks);
        return;
      }
      assertEquals([r.code, r.stdout], [22, ""], r.stderr);
      const page = c.asked.length + 1;
      if ("refused" in c.outcome) {
        assertStringIncludes(r.stderr, `page ${page}: ${c.outcome.refused}`);
      } else assertStringIncludes(r.stderr, `page ${page} of the task list could not be read`);
    });
  });
}

/** Answers only the script reads as they are: request.sh passes a body through, one or two. */
Deno.test("project tasks.sh: an empty answer, or two documents in one, is no page", () =>
  withPages({}, async (p) => {
    for (const body of ["", '{"ok":true,"tasks":[]} {"ok":true,"tasks":[]}']) {
      await p.write("page-0.json", body);
      await p.write("urls.log", "");
      const r = await p.run("tasks.sh", []);
      assertEquals([r.code, r.stdout], [22, ""], body);
      assertStringIncludes(r.stderr, "page 1: is not a page of tasks", body);
      assertEquals(await urls(p), [BASE], body);
    }
  }));

/** request.sh's 2 is a refusal before anything is sent (no token, a bad config): kept as 2, not 22. */
Deno.test("project tasks.sh: request.sh's own refusal passes through as exit 2", () =>
  withPages({ "0": { ok: true, tasks: tasks(5) } }, async (p) => {
    await p.write("bin/specnaut", 'echo "error: not logged in" >&2; exit 1');
    const r = await p.run("tasks.sh", []);
    assertEquals([r.code, r.stdout], [2, ""], r.stderr);
    assertStringIncludes(r.stderr, "page 1 of the task list could not be read");
    assertEquals(await urls(p), []);
  }));

Deno.test("project tasks.sh: a filter is sent on every page, before the cursor", () =>
  withPages({
    "0": { ok: true, tasks: tasks(5), hasMore: true, cursor: "n1" },
    "n1": { ok: true, tasks: tasks(6), hasMore: false },
  }, async (p) => {
    const r = await p.run("tasks.sh", ["parentNumber=2", "includeArchived=false"]);
    assertEquals(r.code, 0, r.stderr);
    assertEquals(JSON.parse(r.stdout).tasks.length, 2);
    assertEquals(await urls(p), [
      "/api/v1/tasks?projectKey=K&parentNumber=2&includeArchived=false",
      "/api/v1/tasks?projectKey=K&parentNumber=2&includeArchived=false&cursor=n1",
    ]);
  }));

Deno.test("project tasks.sh: a filter the script owns, or that is not name=value, sends nothing", () =>
  withPages({ "0": { ok: true, tasks: tasks(5) } }, async (p) => {
    for (
      const arg of [
        "cursor=x",
        "projectKey=OTHER",
        "parentNumber",
        "parentNumber=",
        "a b=1",
        "n=1&cursor=x",
      ]
    ) {
      const r = await p.run("tasks.sh", [arg]);
      assertEquals([r.code, r.stdout], [2, ""], arg);
    }
    assertEquals(await urls(p), []);
  }));

/**
 * A `request.sh` that never runs out of pages: the cursor `p<n>` answers task `n` and names
 * `p<n+1>`. It stands in for the real one, which spawns a dozen processes a page, so a hundred
 * pages stay quick on every platform; each path it is handed is logged as curl's URL would be.
 */
const ENDLESS = `#!/usr/bin/env bash
printf '/api/v1%s\\n' "$2" >>"$FAKE_ROOT/urls.log"
c=0
case $2 in *'&cursor='*) c=\${2##*&cursor=p} ;; esac
printf '{"ok":true,"tasks":[{"number":%s}],"hasMore":true,"cursor":"p%s"}\\n' "$c" "$((c + 1))"
`;

Deno.test("project tasks.sh: past its page bound the run fails, and prints no task", () =>
  withPages({}, async (p) => {
    await p.write(".specnaut/scripts/backlog/request.sh", ENDLESS);
    const r = await p.run("tasks.sh", []);
    assertEquals([r.code, r.stdout], [22, ""]);
    assertStringIncludes(r.stderr, `runs past ${MAX_TASK_PAGES} pages`);
    const asked = await urls(p);
    assertEquals(asked.length, MAX_TASK_PAGES);
    assertEquals(new Set(asked).size, MAX_TASK_PAGES, "the stand-in repeated a cursor");
  }));
