import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Project, project } from "./backlog_tracker_fixture.ts";
import { documented, fill, flat, ok, scanned, section } from "./backlog_doc.ts";

/**
 * cli#851 — the Cloud task update (`PATCH /api/v1/tasks`) takes a title, a body, the three
 * classification axes, a parent, the label ids `GET /api/v1/labels` lists and a close reason, so
 * `backlog.md`'s Cloud section edits, classifies, labels, links and closes not-planned through it.
 * Each command is found word for word in that section, then run against the stand-in `curl` of
 * `backlog_tracker_fixture.ts`: what a test reads back is the JSON body that reached the API.
 */

const REQ = "bash .specnaut/scripts/backlog/request.sh";
const PATCH = `> <d>/req.json && ${REQ} PATCH /tasks < <d>/req.json >/dev/null`;
const V = { "<key>": "K", "<d>": "work", "<n>": "5" };

/** Runs the Cloud section's `command`, filled with `values`, and returns what it sent. */
async function send(p: Project, command: string, values: Record<string, string> = {}) {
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
      `jq -n --arg k <key> --argjson n <n> --rawfile t <d>/title.txt '{projectKey: $k, number: $n, title: ($t | rtrimstr("\\n"))}' ${PATCH}`,
    );
    assertEquals(sent, { projectKey: "K", number: 5, title: "Export to CSV" });
  }));

Deno.test("cloud classify: Priority, Size and IssueType reach the API as its lower-case fields", () =>
  withCloud(async (p) => {
    const classify =
      `jq -n --arg k <key> --argjson n <n> --arg f '<f>' --arg v '<value>' '{projectKey: $k, number: $n, ($f): ($v | ascii_downcase)}' ${PATCH}`;
    for (
      const [f, value, wire] of [["priority", "P1", "p1"], ["size", "XL", "xl"], [
        "type",
        "Bug",
        "bug",
      ]]
    ) {
      const sent = await send(p, classify, { "<f>": f, "<value>": value });
      assertEquals(sent, { projectKey: "K", number: 5, [f]: wire });
    }
  }));

const LABEL =
  `${REQ} GET '/labels?projectKey={project}' | jq --arg k <key> --argjson n <n> --arg l '<a>,<b>' '.labels as $all | {projectKey: $k, number: $n, labelIds: [$l | split(",")[] as $w | first($all[] | select(.name == $w) | .id) // error("no label \\($w)")]}' ${PATCH}`;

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
    const sent = await send(p, LABEL, { "<a>,<b>": "ui,bug" });
    assertEquals(sent, { projectKey: "K", number: 5, labelIds: ["L2", "L1"] });
    assertStringIncludes(
      flat(section("cloud")),
      "the line's labels **replace** the task's; say so",
    );
  }));

Deno.test("cloud label: a name the project does not list stops the line, and nothing is sent", () =>
  withCloud(async (p) => {
    const r = await p.sh(
      "set -o pipefail; " + fill(documented("cloud", LABEL), {
        ...V,
        "<a>,<b>": "bug,wontfix",
      }),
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
      `jq -n --arg k <key> --argjson n <n> --argjson p <parent> '{projectKey: $k, number: $n, parentNumber: $p}' ${PATCH}`,
      { "<parent>": "2" },
    );
    assertEquals(sent, { projectKey: "K", number: 5, parentNumber: 2 });
  }));

Deno.test("cloud close: the move to the done column carries its reason, not planned included", () =>
  withCloud(async (p) => {
    const close =
      `jq -n --arg k <key> --argjson n <n> --arg s '<done column>' --arg r '<reason>' '{projectKey: $k, number: $n, status: $s, closeReason: $r}' ${PATCH}`;
    for (const reason of ["not_planned", "completed"]) {
      const sent = await send(p, close, { "<done column>": "Done", "<reason>": reason });
      assertEquals(sent, { projectKey: "K", number: 5, status: "Done", closeReason: reason });
    }
  }));
