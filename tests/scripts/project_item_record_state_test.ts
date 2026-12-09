import { assertEquals, assertStringIncludes } from "@std/assert";
import { type Project } from "./backlog_tracker_fixture.ts";
import { gitProject, readItems, removeRead } from "./read_items_fixture.ts";

/**
 * cli#875 — a Specnaut Project task read carries `closeReason` (`completed` or `not_planned`, absent while
 * open), and a task is closed when it sits in the done column: the last by `order`, as the
 * **columns** row names it. The Specnaut Project `item-record.sh` fills `state` and `closed_reason` from them,
 * the record fields the GitHub backend fills, so groom tells an open task from a closed one and a
 * completed close from a not-planned one. Read through `read-items.sh`, the entry point groom runs.
 */

/** The done column is listed first and is not the last in the array: only its `order` names it. */
const COLUMNS = {
  columns: [
    { id: "c9", order: 9, name: "Done" },
    { id: "c1", order: 1, name: "Backlog" },
    { id: "c2", order: 2, name: "Ready" },
  ],
};

/** The `curl` a test's project runs: `/columns` and a task read answered from the files it writes. */
const CURL = `#!/usr/bin/env bash
cat >/dev/null
url=""
for a in "$@"; do case $a in http*) url=$a ;; esac; done
case $url in
  *'/columns?'*) f=columns.json ;;
  *'&number='*) f=task.json ;;
  *) exit 22 ;;
esac
printf '%s\\n200' "$(cat "$FAKE_ROOT/$f")"
`;

/** A project on Specnaut Project running `CURL`, its columns `COLUMNS`, for the length of `fn`. */
async function withProject(fn: (p: Project) => Promise<void>): Promise<void> {
  const p = await gitProject("project");
  try {
    await p.write("bin/curl", CURL);
    await p.write("columns.json", JSON.stringify(COLUMNS));
    await fn(p);
  } finally {
    await p.cleanup();
  }
}

/** The `state:` and `closed_reason:` lines `read-items.sh` writes for task 5, read as `task`. */
async function stateOf(p: Project, task: Record<string, unknown>): Promise<string[]> {
  await p.write("task.json", JSON.stringify({ task: { number: 5, title: "T", ...task } }));
  let read;
  try {
    const out = await readItems(p, ["5"]);
    read = out.read;
    assertEquals(out.r.code, 0, `${JSON.stringify(task)}\n${out.r.stderr}`);
    return read!.outside.filter((l) => /^(state|closed_reason):/.test(l));
  } finally {
    await removeRead(read);
  }
}

Deno.test("project item-record: a task outside the done column is open, with no close reason", () =>
  withProject(async (p) => {
    assertEquals(await stateOf(p, { columnId: "c2" }), ["state: open", "closed_reason: "]);
  }));

Deno.test("project item-record: a task in the done column is closed, its reason completed", () =>
  withProject(async (p) => {
    assertEquals(await stateOf(p, { columnId: "c9", closeReason: "completed" }), [
      "state: closed",
      "closed_reason: completed",
    ]);
  }));

Deno.test("project item-record: a task in the done column is closed, its reason not planned", () =>
  withProject(async (p) => {
    assertEquals(await stateOf(p, { columnId: "c9", closeReason: "not_planned" }), [
      "state: closed",
      "closed_reason: not_planned",
    ]);
  }));

/**
 * The API keeps a reason a caller sent without the move to the done column: a task outside it is
 * open whatever it carries, and an open task has no close reason.
 */
Deno.test("project item-record: a reason on a task outside the done column does not close it", () =>
  withProject(async (p) => {
    assertEquals(await stateOf(p, { columnId: "c1", closeReason: "completed" }), [
      "state: open",
      "closed_reason: ",
    ]);
  }));

/** With no done column to compare against, an open state would be a guess: no record at all. */
Deno.test("project item-record: columns that name no done column read no task", () =>
  withProject(async (p) => {
    for (
      const cols of [[], [{ id: "c1", name: "Backlog" }, { id: "c9", order: 9, name: "Done" }]]
    ) {
      await p.write("columns.json", JSON.stringify({ columns: cols }));
      await p.write("task.json", JSON.stringify({ task: { number: 5, columnId: "c9" } }));
      const r = await p.run("item-record.sh", ["5"]);
      assertEquals([r.code, r.stdout], [2, ""], JSON.stringify(cols));
      assertStringIncludes(r.stderr, "#5 could not be read");
    }
  }));
