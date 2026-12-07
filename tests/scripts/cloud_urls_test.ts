import { assertEquals } from "@std/assert";
import { type Project } from "./backlog_tracker_fixture.ts";
import { documented, fill, ok } from "./backlog_doc.ts";
import { gitProject, readItems, removeRead } from "./read_items_fixture.ts";

/**
 * cli#874 — the Cloud API gives the web addresses itself: `url` on a task payload, and each
 * project's board `url` from `GET /projects`. The backend renders what it is given and builds
 * none: a task or a board with no `url` (a deployment with no public origin) takes the no-link
 * fallback, and an address that is no plain http(s) one is dropped as if it were absent, since the
 * board's is handed to the platform's opener.
 */

const TASK_URL = "https://app.example.com/t/K-5";
const BOARD_URL = "https://app.example.com/b/K";
/** What is never rendered as a link: another scheme, a userinfo, a character Markdown or a shell reads. */
const NOT_WEB = [
  "javascript:alert(1)",
  "file:///etc/passwd",
  "https://a@evil.example/x",
  "https://x/a)b",
];

/**
 * Puts a `curl` in front of the fixture's: a task read and `/projects` answer `answer`, every other
 * call goes to the fixture's stand-in.
 */
async function answering(p: Project, answer: unknown): Promise<void> {
  await Deno.rename(`${p.dir}/bin/curl`, `${p.dir}/bin/curl-base`);
  await p.write("answer.json", JSON.stringify(answer));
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
}

/** The `url:` lines `read-items.sh` writes for task 5, answered `task`. */
async function urlLines(task: Record<string, unknown>): Promise<string[]> {
  const p = await gitProject("cloud");
  let read;
  try {
    await answering(p, { ok: true, task: { number: 5, title: "T", columnId: "c1", ...task } });
    const out = await readItems(p, ["5"]);
    read = out.read;
    assertEquals(out.r.code, 0, out.r.stderr);
    return read!.outside.filter((l) => l.startsWith("url:"));
  } finally {
    await removeRead(read);
    await p.cleanup();
  }
}

Deno.test("cloud read-items: a task's url is the item's url line, and no url is no line", async () => {
  assertEquals(await urlLines({ url: TASK_URL }), [`url: ${TASK_URL}`]);
  assertEquals(await urlLines({}), []);
  assertEquals(await urlLines({ url: null }), []);
  for (const url of NOT_WEB) assertEquals(await urlLines({ url }), [], url);
});

/**
 * `read-items.sh` checks the address itself, whichever backend's `item-record.sh` fetched it:
 * here a stand-in hands it the record unchecked.
 */
Deno.test("read-items: a record's url that is no web address is no line, whoever fetched it", async () => {
  const p = await gitProject("cloud");
  let read;
  try {
    // One item each: the read keeps the first record of an item.
    const record = (url: string, i: number) =>
      JSON.stringify({ item: `${5 + i}`, title: "T", body: "", status: "", state: "open", url });
    await p.write(
      ".specnaut/scripts/backlog/item-record.sh",
      `cat <<'EOF'\n${[TASK_URL, ...NOT_WEB].map(record).join("\n")}\nEOF\n`,
    );
    const out = await readItems(p, ["5"]);
    read = out.read;
    assertEquals(out.r.code, 0, out.r.stderr);
    assertEquals(read!.outside.filter((l) => l.startsWith("url:")), [`url: ${TASK_URL}`]);
  } finally {
    await removeRead(read);
    await p.cleanup();
  }
});

const BOARD = String
  .raw`bash .specnaut/scripts/backlog/request.sh GET /projects | jq -r --arg k <key> 'first(.projects[] | select((.key | ascii_downcase) == ($k | ascii_downcase)) | .url // empty)'`;

/** What backlog.md's Cloud **board** row prints, `/projects` answering `projects`. */
async function board(projects: Record<string, unknown>[]): Promise<string> {
  const p = await gitProject("cloud");
  try {
    await answering(p, { ok: true, projects });
    const r = await ok(p, "set -o pipefail; " + fill(documented("cloud", BOARD), { "<key>": "K" }));
    return r.stdout.replaceAll("\r\n", "\n");
  } finally {
    await p.cleanup();
  }
}

Deno.test("cloud board: the configured project's url, and nothing without one", async () => {
  const other = { key: "OTHER", name: "Other", url: "https://app.example.com/b/OTHER" };
  assertEquals(await board([other, { key: "K", name: "K", url: BOARD_URL }]), `${BOARD_URL}\n`);
  assertEquals(await board([other, { key: "k", name: "K", url: BOARD_URL }]), `${BOARD_URL}\n`);
  assertEquals(await board([other, { key: "K", name: "K" }]), "");
  assertEquals(await board([other]), "");
  for (const url of NOT_WEB) assertEquals(await board([{ key: "K", url }]), "", url);
});
