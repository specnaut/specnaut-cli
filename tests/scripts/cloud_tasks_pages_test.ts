import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Project, project } from "./backlog_tracker_fixture.ts";

/**
 * `GET /api/v1/tasks` answers one page of at most 200 tasks: `{ ok, tasks, truncated, cursor,
 * hasMore }`, the next page read with `&cursor=<cursor>` while `hasMore` is true. The Cloud
 * `tasks.sh` drains every page through `request.sh` and prints the tasks as one `{tasks: [...]}`,
 * so the **list**, **column** and **open children** rows of `backlog.md` read the whole board, not
 * its first 200 tasks. A deployment that predates paging sends no `hasMore`: its one answer is
 * the list. Anything else that would leave a page unread fails the run, and prints nothing.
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

/** Mirrors `MAX_PAGES` in `tasks.sh`: the run that would read one more page fails instead. */
const MAX_PAGES = 100;

/** A Cloud project whose curl answers from the given pages, for the length of `fn`. */
async function withPages(
  pages: Record<string, unknown>,
  fn: (p: Project) => Promise<void>,
): Promise<void> {
  const p = await project("cloud");
  try {
    await p.write("bin/curl", CURL);
    await p.write("urls.log", "");
    for (const [cursor, page] of Object.entries(pages)) {
      await p.write(`page-${cursor}.json`, JSON.stringify(page));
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

const tasks = (...ns: number[]) => ns.map((number) => ({ number, columnId: "c1" }));
/** A last page: whatever asks for it reads a complete list. */
const LAST = { ok: true, tasks: tasks(6), hasMore: false };

Deno.test("cloud tasks.sh: every page is read, in order, and printed as one list", () =>
  withPages({
    // A cursor is opaque: `+`, `/` and `=` reach the API percent-encoded, never read as a space.
    "0": { ok: true, tasks: tasks(5, 6), truncated: true, hasMore: true, cursor: "a+b/c=" },
    "a%2Bb%2Fc%3D": { ok: true, tasks: tasks(7), truncated: true, hasMore: true, cursor: "z2" },
    "z2": { ok: true, tasks: tasks(8), truncated: false, hasMore: false, cursor: null },
  }, async (p) => {
    const r = await p.run("tasks.sh", []);
    assertEquals(r.code, 0, r.stderr);
    assertEquals(JSON.parse(r.stdout).tasks.map((t: { number: number }) => t.number), [5, 6, 7, 8]);
    assertEquals(await urls(p), [
      "/api/v1/tasks?projectKey=K",
      "/api/v1/tasks?projectKey=K&cursor=a%2Bb%2Fc%3D",
      "/api/v1/tasks?projectKey=K&cursor=z2",
    ]);
  }));

/**
 * jq 1.6's `@uri` leaves `!*'()` as they are, and request.sh refuses them in a path: the cursor
 * must reach it with those five percent-encoded too, or the read fails as a bad path (exit 2).
 */
Deno.test("cloud tasks.sh: a cursor with !*'() reaches the API percent-encoded", () =>
  withPages({
    "0": { ok: true, tasks: tasks(5), hasMore: true, cursor: "a(b)!*'c" },
    "a%28b%29%21%2A%27c": { ok: true, tasks: tasks(6), hasMore: false },
  }, async (p) => {
    const r = await p.run("tasks.sh", []);
    assertEquals(r.code, 0, r.stderr);
    assertEquals(JSON.parse(r.stdout).tasks.length, 2);
    assertEquals((await urls(p))[1], "/api/v1/tasks?projectKey=K&cursor=a%28b%29%21%2A%27c");
  }));

Deno.test("cloud tasks.sh: a filter is sent on every page, before the cursor", () =>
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

Deno.test("cloud tasks.sh: a filter the script owns, or that is not name=value, sends nothing", () =>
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

Deno.test("cloud tasks.sh: a deployment that predates paging is read once", () =>
  withPages({
    "0": { ok: true, tasks: tasks(5, 6) },
    // Never asked for: with no `hasMore`, the first answer is the whole list.
    "p1": { ok: true, tasks: tasks(99) },
  }, async (p) => {
    const r = await p.run("tasks.sh", []);
    assertEquals(r.code, 0, r.stderr);
    assertEquals(JSON.parse(r.stdout).tasks.map((t: { number: number }) => t.number), [5, 6]);
    assertEquals(await urls(p), ["/api/v1/tasks?projectKey=K"]);
  }));

Deno.test("cloud tasks.sh: a page that cannot be read fails the run, and prints no task", () =>
  withPages({
    "0": { ok: true, tasks: tasks(5, 6), hasMore: true, cursor: "gone" },
  }, async (p) => {
    const r = await p.run("tasks.sh", []);
    assert(r.code !== 0, "a failed page read passed");
    assertEquals(r.stdout, "");
    assertStringIncludes(r.stderr, "page 2");
    assertEquals((await urls(p)).length, 2);
  }));

Deno.test("cloud tasks.sh: a cursor the API already gave fails the run, and prints no task", () =>
  withPages({
    "0": { ok: true, tasks: tasks(5), hasMore: true, cursor: "p1" },
    "p1": { ok: true, tasks: tasks(6), hasMore: true, cursor: "p1" },
  }, async (p) => {
    const r = await p.run("tasks.sh", []);
    assert(r.code !== 0, "a repeated cursor passed");
    assertEquals(r.stdout, "");
    assertStringIncludes(r.stderr, "repeated");
    assertEquals((await urls(p)).length, 2);
  }));

Deno.test("cloud tasks.sh: more pages to read and no cursor, or no task list, fails the run", () =>
  // Any page after the first would end the list: only the guard can fail the run.
  withPages({ "": LAST, "p1": LAST, "null": LAST }, async (p) => {
    for (
      const [page, why] of [
        [{ ok: true, tasks: tasks(5), hasMore: true }, "more pages and no cursor"],
        [{ ok: true, tasks: tasks(5), hasMore: true, cursor: "" }, "more pages and no cursor"],
        [{ ok: true, hasMore: false }, "no task list"],
        [{ ok: true, tasks: { number: 5 } }, "no task list"],
        // A 200 with no body, or two documents in one answer: neither is one page.
        ["", "is not a page of tasks"],
        ['{"ok":true,"tasks":[]} {"ok":true,"tasks":[]}', "is not a page of tasks"],
        [
          { ok: true, tasks: tasks(5), hasMore: "yes", cursor: "p1" },
          "hasMore is not true or false",
        ],
      ]
    ) {
      const body = typeof page === "string" ? page : JSON.stringify(page);
      await p.write("page-0.json", body);
      await p.write("urls.log", "");
      const r = await p.run("tasks.sh", []);
      assertEquals([r.code, r.stdout], [22, ""], body);
      assertStringIncludes(r.stderr, `page 1: ${why}`, body);
      assertEquals(await urls(p), ["/api/v1/tasks?projectKey=K"], body);
    }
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

Deno.test("cloud tasks.sh: past its page bound the run fails, and prints no task", () =>
  withPages({}, async (p) => {
    await p.write(".specnaut/scripts/backlog/request.sh", ENDLESS);
    const r = await p.run("tasks.sh", []);
    assert(r.code !== 0, "an endless list passed");
    assertEquals(r.stdout, "");
    assertStringIncludes(r.stderr, `${MAX_PAGES} pages`);
    const asked = await urls(p);
    assertEquals(asked.length, MAX_PAGES);
    assertEquals(new Set(asked).size, MAX_PAGES, "the stand-in repeated a cursor");
  }));
