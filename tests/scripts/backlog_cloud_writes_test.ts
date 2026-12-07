import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import { documented, fill, flat, ok, planned, scanned, section } from "./backlog_doc.ts";

/**
 * cli#851 — the Cloud task update (`PATCH /api/v1/tasks`) takes a title, a body, the three
 * classification axes, a parent, the label ids `GET /api/v1/labels` lists and a close reason, so
 * `backlog.md`'s Cloud section edits, classifies, labels, links and closes not-planned through it.
 * Each command is found word for word in that section, then run against the stand-in `curl` of
 * `backlog_tracker_fixture.ts`: what a test reads back is the JSON body that reached the API.
 * Every value comes from the plan line `plan-check.sh` passed, `<l>`, never from the row itself.
 */

const REQ = "bash .specnaut/scripts/backlog/request.sh";
const PATCH = `> <d>/req.json && ${REQ} PATCH /tasks < <d>/req.json >/dev/null`;
const V = { "<key>": "K", "<d>": "work", "<l>": "work/line-1.json" };

/** Checks the one-line plan `line`, runs the Cloud section's `command` on it, returns what it sent. */
async function send(
  p: Project,
  command: string,
  line: Record<string, unknown>,
  values: Record<string, string> = {},
) {
  await planned(p, "work", [line], { "labels.txt": "bug\nui\n" });
  const r = await ok(
    p,
    "set -o pipefail; " + fill(documented("cloud", command), { ...V, ...values }),
  );
  assertEquals(r.bodies.length, 1, r.calls);
  assertStringIncludes(r.calls, "-X\tPATCH\thttp://127.0.0.1:9/api/v1/tasks");
  assert(!r.calls.includes("tok-fixture"), "the token reached a command line");
  return JSON.parse(r.bodies[0]);
}

/** A fresh Cloud project with its work directory, for the length of `fn`. */
async function withCloud(fn: (p: Project) => Promise<void>) {
  const p = await project("cloud");
  try {
    await Deno.mkdir(`${p.dir}/work`);
    await fn(p);
  } finally {
    await p.cleanup();
  }
}

Deno.test("cloud edit: a new title is sent from its scanned file", () =>
  withCloud(async (p) => {
    await scanned(p, "work", { "title.txt": "Export to CSV\n" });
    const sent = await send(
      p,
      `jq --arg k <key> --rawfile t <d>/title.txt '{projectKey: $k, number: .target, title: ($t | rtrimstr("\\n"))}' <l> ${PATCH}`,
      { op: "edit", target: 5, title: "Export to CSV" },
    );
    assertEquals(sent, { projectKey: "K", number: 5, title: "Export to CSV" });
  }));

Deno.test("cloud classify: Priority, Size and IssueType reach the API as its lower-case fields", () =>
  withCloud(async (p) => {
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

const LABEL =
  `${REQ} GET '/labels?projectKey={project}' | jq --arg k <key> --slurpfile l <l> '.labels as $all | $l[0] as $x | {projectKey: $k, number: $x.target, labelIds: [$x.labels[] as $w | first($all[] | select(.name == $w) | .id) // error("no label \\($w)")]}' ${PATCH}`;

/** A label line on the task the line before it created, its number bound as the create's. */
async function labelled(p: Project, labels: unknown) {
  await planned(p, "work", [{ op: "create", ref: "@new", title: "T" }, {
    op: "label",
    target: "@new",
    labels,
  }], { "labels.txt": "bug\nui\nwontfix\n" });
  await ok(p, "echo 5 | bash .specnaut/scripts/backlog/plan-check.sh --number work/line-1.json");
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

Deno.test("cloud label: each name is sent as the id GET /labels gives it, the whole set at once", () =>
  withCloud(async (p) => {
    for (const names of [["ui", "bug"], "ui, bug", " ui ,  bug "]) {
      await labelled(p, names);
      const r = await ok(
        p,
        "set -o pipefail; " + fill(documented("cloud", LABEL), { ...V, "<l>": "work/line-2.json" }),
      );
      assertEquals(JSON.parse(r.bodies[0]), { projectKey: "K", number: 5, labelIds: ["L2", "L1"] });
    }
  }));

/**
 * `labelIds` is the task's whole set and a Cloud task read returns no labels, so a label line
 * replaces whatever the task carried. Only on a task this run created is that set known: on any
 * other, the line is skipped, never sent.
 */
Deno.test("cloud label: the line applies only to a task this run created", () => {
  assertStringIncludes(
    flat(section("cloud")),
    "only on a task this run created: `labelIds` is the task's whole set and a read returns none, so on any other task the line would drop the labels it has: `plan-check.sh` refuses it unless it targets a `ref`",
  );
});

Deno.test("cloud label: a name the project does not list stops the line, and nothing is sent", () =>
  withCloud(async (p) => {
    await labelled(p, ["bug", "wontfix"]);
    const r = await p.sh(
      "set -o pipefail; " + fill(documented("cloud", LABEL), { ...V, "<l>": "work/line-2.json" }),
    );
    assert(r.code !== 0, "an unknown label was accepted");
    assertStringIncludes(r.stderr, "no label wontfix");
    assert(!r.calls.includes("PATCH"), r.calls);
    assertEquals(r.bodies, []);
  }));

Deno.test("cloud link: the child names its parent by number", () =>
  withCloud(async (p) => {
    const sent = await send(
      p,
      `jq --arg k <key> '{projectKey: $k, number: .target, parentNumber: .parent}' <l> ${PATCH}`,
      { op: "link", target: 5, parent: "2" },
    );
    assertEquals(sent, { projectKey: "K", number: 5, parentNumber: 2 });
  }));

Deno.test("cloud close: the move to the done column carries its reason, not planned included", () =>
  withCloud(async (p) => {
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
