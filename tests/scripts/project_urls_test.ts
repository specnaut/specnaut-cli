import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Project } from "./backlog_tracker_fixture.ts";
import { DOC, documented, fill, ok } from "./backlog_doc.ts";
import { gitProject, readItems, removeRead } from "./read_items_fixture.ts";

/**
 * cli#874 — the Specnaut Project API gives the web addresses itself: `url` on a task payload, and each
 * project's board `url` from `GET /projects`. The backend renders what it is given and builds
 * none: a task or a board with no `url` (a deployment with no public origin) takes the no-link
 * fallback, and an address that is no plain http(s) one is dropped as if it were absent, since the
 * board's is handed to the platform's opener.
 */

const TASK_URL = "https://app.example.com/t/K-5";
const BOARD_URL = "https://app.example.com/b/K";
/**
 * Plain, with a query and escaped characters: kept as it is. `%CD%41` is two valid escapes, so a
 * `%NAME%` whose name starts with two hex digits passes: only an opener with no cmd.exe is safe.
 */
const QUERY_URL = "http://localhost:3000/b?x=1&y=2&p=%2F&d=%CD%41";
/**
 * What is never rendered as a link, one per branch of `_issue_text.sh`'s web_url: another scheme,
 * a userinfo, a character Markdown or a shell reads, past the length cap, no host, a host that
 * does not start with a letter or a digit, no string at all, a `%` with no two hex digits after it.
 */
const NOT_WEB: unknown[] = [
  "javascript:alert(1)",
  "file:///etc/passwd",
  "https://a@evil.example/x",
  "https://x/a)b",
  `https://x.example/${"a".repeat(2049 - 18)}`,
  "https://",
  "https://-x",
  "https:///x",
  5,
  { href: TASK_URL },
  "https://x.example/%zz",
  "https://x.example/%GH_TOKEN%",
];

/**
 * A project on Specnaut Project whose `curl` answers a task read and `/projects` with what `answer` last wrote,
 * every other call going to the fixture's stand-in.
 */
async function withProject(
  fn: (p: Project, answer: (a: unknown) => Promise<void>) => Promise<void>,
): Promise<void> {
  const p = await gitProject("project");
  try {
    await Deno.rename(`${p.dir}/bin/curl`, `${p.dir}/bin/curl-base`);
    await p.write(
      "bin/curl",
      `#!/usr/bin/env bash
url=""
for a in "$@"; do case $a in http*) url=$a ;; esac; done
case $url in
  *'/projects' | *'&number='*) cat >/dev/null; printf '%s\\n200' "$(cat "$FAKE_ROOT/answer.json")" ;;
  *) exec bash "$FAKE_ROOT/bin/curl-base" "$@" ;;
esac
`,
    );
    await fn(p, (a) => p.write("answer.json", JSON.stringify(a)));
  } finally {
    await p.cleanup();
  }
}

/** The `url:` lines `read-items.sh` writes for one task, its payload `task`. */
async function urlLines(p: Project, task: Record<string, unknown>): Promise<string[]> {
  let read;
  try {
    const out = await readItems(p, ["5"]);
    read = out.read;
    assertEquals(out.r.code, 0, `${JSON.stringify(task)}\n${out.r.stderr}`);
    return read!.outside.filter((l) => l.startsWith("url:"));
  } finally {
    await removeRead(read);
  }
}

Deno.test("project read-items: a task's url is the item's url line, and no url is no line", async () => {
  await withProject(async (p, answer) => {
    const lines = async (extra: Record<string, unknown>) => {
      const task = { number: 5, title: "T", columnId: "c1", ...extra };
      await answer({ ok: true, task });
      return await urlLines(p, task);
    };
    assertEquals(await lines({ url: TASK_URL }), [`url: ${TASK_URL}`]);
    assertEquals(await lines({ url: QUERY_URL }), [`url: ${QUERY_URL}`]);
    assertEquals(await lines({}), []);
    assertEquals(await lines({ url: null }), []);
    for (const url of NOT_WEB) assertEquals(await lines({ url }), [], JSON.stringify(url));
  });
});

/**
 * `read-items.sh` checks the address itself, whichever backend's `item-record.sh` fetched it:
 * here a stand-in hands it the record unchecked.
 */
Deno.test("read-items: a record's url that is no web address is no line, whoever fetched it", async () => {
  const p = await gitProject("project");
  let read;
  try {
    // One item each: the read keeps the first record of an item.
    const record = (url: unknown, i: number) =>
      JSON.stringify({ item: `${5 + i}`, title: "T", body: "", status: "", state: "open", url });
    await p.write(
      ".specnaut/scripts/backlog/item-record.sh",
      `cat <<'EOF'\n${[TASK_URL, QUERY_URL, ...NOT_WEB].map(record).join("\n")}\nEOF\n`,
    );
    const out = await readItems(p, ["5"]);
    read = out.read;
    assertEquals(out.r.code, 0, out.r.stderr);
    assertEquals(read!.outside.filter((l) => l.startsWith("url:")), [
      `url: ${TASK_URL}`,
      `url: ${QUERY_URL}`,
    ]);
  } finally {
    await removeRead(read);
    await p.cleanup();
  }
});

const BOARD = String
  .raw`bash .specnaut/scripts/backlog/request.sh GET /projects | jq -r --arg k <key> 'first(.projects[] | select((.key | ascii_downcase) == ($k | ascii_downcase)) | .url // empty)'`;

Deno.test("project board: the configured project's url, and nothing without one", async () => {
  await withProject(async (p, answer) => {
    /** What backlog.md's Specnaut Project **board** row prints, `/projects` answering `projects`. */
    const board = async (projects: Record<string, unknown>[]) => {
      await answer({ ok: true, projects });
      const command = fill(documented("project", BOARD), { "<key>": "K" });
      return (await ok(p, "set -o pipefail; " + command)).stdout.replaceAll("\r\n", "\n");
    };
    const other = { key: "OTHER", name: "Other", url: "https://app.example.com/b/OTHER" };
    assertEquals(await board([other, { key: "K", name: "K", url: BOARD_URL }]), `${BOARD_URL}\n`);
    assertEquals(await board([other, { key: "k", name: "K", url: BOARD_URL }]), `${BOARD_URL}\n`);
    assertEquals(await board([{ key: "K", url: QUERY_URL }]), `${QUERY_URL}\n`);
    assertEquals(await board([other, { key: "K", name: "K" }]), "");
    assertEquals(await board([other]), "");
    for (const url of NOT_WEB) {
      assertEquals(await board([{ key: "K", url }]), "", JSON.stringify(url));
    }
    // A key that reads `url` only once cleaned is judged as `url`, and cannot replace a valid one.
    assertEquals(await board([{ key: "K", "url\u0001": "javascript:alert(1)" }]), "");
    assertEquals(await board([{ key: "K", url: BOARD_URL, "u‎rl": "javascript:x" }]), "");
  });
});

/**
 * The board's address reaches the opener as one quoted argument, through no shell: `start` runs
 * in cmd.exe, which expands `%NAME%` inside quotes, and web_url keeps `%CD%20`.
 */
Deno.test("kanban hands the address to an opener that no shell reads", () => {
  const row = DOC.split("\n").find((l) => l.startsWith("| `kanban"))!;
  assertStringIncludes(row, '`rundll32 url.dll,FileProtocolHandler "<url>"` on Windows');
  assertStringIncludes(row, '`xdg-open "<url>"` on Linux');
  assert(!row.includes('`start ""`'), row);
});
