import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import { CLOUD_LABEL as LABEL, documented, fill, ok, planned } from "./backlog_doc.ts";

/**
 * cli#875 — a Cloud task read returns its `labelIds`, the whole set a `PATCH /api/v1/tasks`
 * replaces. The **label** row of `backlog.md`'s Cloud section reads that set, adds the ids
 * `GET /api/v1/labels` gives the line's names, and sends the union: a label the line does not name
 * is kept, on any task. Two lines for one task compose because each row reads the set the last one
 * left. The row is found word for word in the doc, then run against a `curl` that keeps the task's
 * labels between calls, as the API does.
 */

const REQ = "bash .specnaut/scripts/backlog/request.sh";
const V = { "<key>": "K", "<d>": "work" };

/**
 * The `curl` a test's project runs: a task read is answered from `task.json`, and a PATCH writes
 * the `labelIds` it was sent back into it; every call but a read goes on to the fixture's
 * stand-in, which logs it. No `task.json`: the read fails, as for a task the API does not know.
 */
const CURL = `#!/usr/bin/env bash
url="" body="" prev=""
for a in "$@"; do case $a in http*) url=$a ;; esac; [ "$prev" != --data-binary ] || body=\${a#@}; prev=$a; done
t=$FAKE_ROOT/task.json
case $url in
  *'&number='*) cat >/dev/null; [ -f "$t" ] || exit 22; printf '%s\\n200' "$(cat "$t")"; exit 0 ;;
  */tasks) [ ! -f "$t" ] || { jq -c --slurpfile b "$body" '.task.labelIds = $b[0].labelIds' "$t" >"$t.new" &&
    mv "$t.new" "$t"; } || exit 1 ;;
esac
exec bash "$FAKE_ROOT/bin/curl-base" "$@"
`;

/** A Cloud project with its work directory and `CURL`, for the length of `fn`. */
async function withCloud(fn: (p: Project) => Promise<void>): Promise<void> {
  const p = await project("cloud");
  try {
    await Deno.mkdir(`${p.dir}/work`);
    await Deno.rename(`${p.dir}/bin/curl`, `${p.dir}/bin/curl-base`);
    await p.write("bin/curl", CURL);
    await fn(p);
  } finally {
    await p.cleanup();
  }
}

/** Task 5 as a read returns it, with `labelIds` only when it has some, as the API omits an unset key. */
const task = (p: Project, labelIds?: string[]) =>
  p.write("task.json", JSON.stringify({ ok: true, task: { number: 5, title: "T", labelIds } }));

/** Runs the **label** row on the checked line `<l>`; returns the `labelIds` it sent. */
async function label(p: Project, l: string): Promise<unknown> {
  const r = await ok(p, fill(documented("cloud", LABEL), { ...V, "<l>": l }));
  assertEquals(r.bodies.length, 1, r.calls);
  assertStringIncludes(r.calls, "-X\tPATCH\thttp://127.0.0.1:9/api/v1/tasks");
  assert(!r.calls.includes("tok-fixture"), "the token reached a command line");
  const sent = JSON.parse(r.bodies[0]);
  assertEquals([sent.projectKey, sent.number], ["K", 5]);
  return sent.labelIds;
}

Deno.test("cloud labels: the names the project lists, never an id", () =>
  withCloud(async (p) => {
    const r = await ok(
      p,
      "set -o pipefail; " +
        documented("cloud", `${REQ} GET '/labels?projectKey={project}' | jq -r '.labels[].name'`),
    );
    assertEquals(r.stdout.replaceAll("\r\n", "\n"), "bug\nui\n");
    assertStringIncludes(r.calls, "http://127.0.0.1:9/api/v1/labels?projectKey=K");
  }));

Deno.test("cloud label: each name is sent as the id GET /labels gives it, however the line writes them", () =>
  withCloud(async (p) => {
    for (const names of [["ui", "bug"], "ui, bug", " ui ,  bug "]) {
      await task(p);
      await planned(p, "work", [{ op: "label", target: 5, labels: names }], {
        "labels.txt": "bug\nui\n",
      });
      assertEquals(await label(p, "work/line-1.json"), ["L2", "L1"]);
    }
  }));

Deno.test("cloud label: a line on an existing task keeps the labels it does not name", () =>
  withCloud(async (p) => {
    await task(p, ["L9", "L1"]);
    await planned(p, "work", [{ op: "label", target: 5, labels: ["ui", "bug"] }], {
      "labels.txt": "bug\nui\n",
    });
    assertEquals(await label(p, "work/line-1.json"), ["L9", "L1", "L2"]);
  }));

Deno.test("cloud label: two lines for one task compose, a create's labels included", () =>
  withCloud(async (p) => {
    await task(p);
    await planned(p, "work", [
      { op: "create", ref: "@new", title: "T", labels: ["bug"] },
      { op: "label", target: "@new", labels: ["ui"] },
      { op: "label", target: 5, labels: "bug, ui" },
    ], { "labels.txt": "bug\nui\n" });
    await ok(p, "echo 5 | bash .specnaut/scripts/backlog/plan-check.sh --number work/line-1.json");
    assertEquals(await label(p, "work/line-1.json"), ["L1"]);
    assertEquals(await label(p, "work/line-2.json"), ["L1", "L2"]);
    assertEquals(await label(p, "work/line-3.json"), ["L1", "L2"]);
  }));

Deno.test("cloud label: an unknown name, or a task that cannot be read, sends nothing", () =>
  withCloud(async (p) => {
    await planned(p, "work", [{ op: "label", target: 5, labels: ["bug", "wontfix"] }, {
      op: "label",
      target: 5,
      labels: ["bug"],
    }], { "labels.txt": "bug\nui\nwontfix\n" });
    await task(p, ["L9"]);
    const unknown = await p.sh(fill(LABEL, { ...V, "<l>": "work/line-1.json" }));
    assert(unknown.code !== 0, "an unknown label was accepted");
    assertStringIncludes(unknown.stderr, "no label wontfix");
    await Deno.remove(`${p.dir}/task.json`);
    const unread = await p.sh(fill(LABEL, { ...V, "<l>": "work/line-2.json" }));
    assert(unread.code !== 0, "a label set was sent without the task's own");
    for (const r of [unknown, unread]) {
      assert(!r.calls.includes("PATCH"), r.calls);
      assertEquals(r.bodies, []);
    }
  }));

/**
 * A read that answers 200 yet describes no task — no `task`, one that is no object, another number,
 * `labelIds` that is no list of ids — would read as a task with no labels, and the PATCH would drop
 * the ones it has.
 */
Deno.test("cloud label: a read that is not the task's own sends nothing", () =>
  withCloud(async (p) => {
    await planned(p, "work", [{ op: "label", target: 5, labels: ["bug"] }], {
      "labels.txt": "bug\nui\n",
    });
    const reads: unknown[] = [{}, { task: "5" }, { task: { number: 6, labelIds: ["L9"] } }];
    reads.push({ task: { number: 5, labelIds: "L9" } }, { task: { number: 5, labelIds: [9] } });
    for (const read of reads) {
      await p.write("task.json", JSON.stringify(read));
      const r = await p.sh(fill(LABEL, { ...V, "<l>": "work/line-1.json" }));
      assert(r.code !== 0, `sent on ${JSON.stringify(read)}`);
      assertStringIncludes(r.stderr, "no such task", JSON.stringify(read));
      assertEquals([r.calls.includes("PATCH"), r.bodies], [false, []], JSON.stringify(read));
    }
  }));

Deno.test("cloud label: a name the line repeats, or the task has, is sent once, in order", () =>
  withCloud(async (p) => {
    await task(p, ["L1"]);
    await planned(p, "work", [{ op: "label", target: 5, labels: "ui, ui, bug" }], {
      "labels.txt": "bug\nui\n",
    });
    assertEquals(await label(p, "work/line-1.json"), ["L1", "L2"]);
  }));
