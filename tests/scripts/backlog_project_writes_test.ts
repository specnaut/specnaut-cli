import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import { documented, fill, ok, planned, scanned } from "./backlog_doc.ts";

/**
 * cli#851 — the Specnaut Project task update (`PATCH /api/v1/tasks`) takes a title, a body, the three
 * classification axes, a parent, the label ids `GET /api/v1/labels` lists and a close reason, so
 * `backlog.md`'s Specnaut Project section edits, classifies, links and closes not-planned through it (labels:
 * `backlog_project_label_test.ts`).
 * Each command is found word for word in that section, then run against the stand-in `curl` of
 * `backlog_tracker_fixture.ts`: what a test reads back is the JSON body that reached the API.
 * Every value comes from the plan line `plan-check.sh` passed, `<l>`, never from the row itself.
 */

const REQ = "bash .specnaut/scripts/backlog/request.sh";
const PATCH = `> <d>/req.json && ${REQ} PATCH /tasks < <d>/req.json >/dev/null`;
const V = { "<key>": "K", "<d>": "work", "<l>": "work/line-1.json" };

/** Checks the one-line plan `line`, runs the Specnaut Project section's `command` on it, returns what it sent. */
async function send(
  p: Project,
  command: string,
  line: Record<string, unknown>,
  values: Record<string, string> = {},
) {
  await planned(p, "work", [line], { "labels.txt": "bug\nui\n" });
  const r = await ok(
    p,
    "set -o pipefail; " + fill(documented("project", command), { ...V, ...values }),
  );
  assertEquals(r.bodies.length, 1, r.calls);
  assertStringIncludes(r.calls, "-X\tPATCH\thttp://127.0.0.1:9/api/v1/tasks");
  assert(!r.calls.includes("tok-fixture"), "the token reached a command line");
  return JSON.parse(r.bodies[0]);
}

/** A fresh project on Specnaut Project with its work directory, for the length of `fn`. */
async function withProject(fn: (p: Project) => Promise<void>) {
  const p = await project("project");
  try {
    await Deno.mkdir(`${p.dir}/work`);
    await fn(p);
  } finally {
    await p.cleanup();
  }
}

Deno.test("project edit: a new title is sent from its scanned file", () =>
  withProject(async (p) => {
    await scanned(p, "work", { "title.txt": "Export to CSV\n" });
    const sent = await send(
      p,
      `jq --arg k <key> --rawfile t <d>/title.txt '{projectKey: $k, number: .target, title: ($t | rtrimstr("\\n"))}' <l> ${PATCH}`,
      { op: "edit", target: 5, title: "Export to CSV" },
    );
    assertEquals(sent, { projectKey: "K", number: 5, title: "Export to CSV" });
  }));

Deno.test("project classify: Priority, Size and IssueType reach the API as its lower-case fields", () =>
  withProject(async (p) => {
    const classify =
      `jq --arg k <key> '{projectKey: $k, number: .target, ({Priority: "priority", Size: "size", IssueType: "type"}[.axis]): (.value | ascii_downcase)}' <l> ${PATCH}`;
    for (
      const [axis, value, f, wire] of [["Priority", "P1", "priority", "p1"], [
        "Size",
        "XL",
        "size",
        "xl",
      ], [
        "IssueType",
        "Bug",
        "type",
        "bug",
      ]]
    ) {
      const sent = await send(p, classify, { op: "classify", target: 5, axis, value });
      assertEquals(sent, { projectKey: "K", number: 5, [f]: wire });
    }
  }));

Deno.test("project link: the child names its parent by number", () =>
  withProject(async (p) => {
    const sent = await send(
      p,
      `jq --arg k <key> '{projectKey: $k, number: .target, parentNumber: .parent}' <l> ${PATCH}`,
      { op: "link", target: 5, parent: "2" },
    );
    assertEquals(sent, { projectKey: "K", number: 5, parentNumber: 2 });
  }));

Deno.test("project close: the move to the done column carries its reason, not planned included", () =>
  withProject(async (p) => {
    const close =
      `jq --arg k <key> --slurpfile c <d>/columns.json '{projectKey: $k, number: .target, status: ($c[0].columns | max_by(.order) | .name), closeReason: .reason}' <l> ${PATCH}`;
    await p.write(
      "work/columns.json",
      JSON.stringify({
        ok: true,
        columns: [{ id: "c1", order: 1, name: "Ready" }, { id: "c9", order: 9, name: "Done" }],
      }),
    );
    for (const reason of ["not_planned", "completed"]) {
      const sent = await send(p, close, { op: "close", target: 5, reason });
      assertEquals(sent, { projectKey: "K", number: 5, status: "Done", closeReason: reason });
    }
  }));
