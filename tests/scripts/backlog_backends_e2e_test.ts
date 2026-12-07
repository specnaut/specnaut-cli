import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type Backend, localItem, project, TRACKER_TEXT } from "./backlog_tracker_fixture.ts";
import { DOC, documented, fill, flat, ok, planned, scanned, section } from "./backlog_doc.ts";

/**
 * cli#846 — each backend adds, moves and closes an item with the commands the
 * `/task` skill's `backlog.md` names, run against the tracker stand-ins of
 * `backlog_tracker_fixture.ts` (fake `gh`, `glab`, `curl` and `specnaut` on
 * PATH), and the local backend against real files. Every command run here is
 * first found, word for word, in `backlog.md`: the doc is what is tested, and
 * an edit there that drifts from a working command reddens this file.
 */

const TITLE = "Add the export button\n";
const T = '"$(jq -j .target <l>)"';
/** The plan every tracker test applies: a create, then a move and a close of what it created. */
const PLAN = [
  { op: "create", ref: "@new", title: "Add the export button" },
  { op: "move", target: "@new", status: "Ready" },
  { op: "close", target: "@new", reason: "completed" },
];
/** A Cloud board, as its columns answer gives it: the last by order is the done one. */
const COLUMNS = {
  ok: true,
  columns: [
    { id: "c1", order: 1, name: "Backlog" },
    { id: "c2", order: 2, name: "Ready" },
    { id: "c9", order: 9, name: "Done" },
  ],
};
const NUMBER = " | bash .specnaut/scripts/backlog/plan-check.sh --number <l>";
const BODY = "## Why\n\nUsers export by hand.\n";

Deno.test("github: add, move and close an item with backlog.md's commands", async () => {
  const p = await project("github");
  const v = { "<repo>": "acme/my-app", "<d>": "work" };
  try {
    await scanned(p, "work", { "title.txt": TITLE, "body.md": BODY });
    await planned(p, "work", PLAN);
    const gh =
      'gh issue create --repo <repo> --title "$(cat <d>/title.txt)" --body-file <d>/body.md';
    documented("github", NUMBER);
    const create = await ok(
      p,
      "set -o pipefail; " +
        fill(documented("github", gh) + NUMBER, { ...v, "<l>": "work/line-1.json" }),
    );
    assertEquals(create.stdout.trim(), "5");
    assertStringIncludes(
      create.calls,
      "gh\tissue\tcreate\t--repo\tacme/my-app\t--title\tAdd the export button\t--body-file\twork/body.md",
    );
    assertStringIncludes(create.raw, BODY);

    const at = (k: number) => ({ ...v, "<l>": `work/line-${k}.json` });
    const placed = await ok(
      p,
      fill(
        documented("github", `bash .specnaut/scripts/backlog/set-status.sh ${T} Backlog`),
        at(1),
      ),
    );
    assertStringIncludes(placed.calls, "--single-select-option-id\tO_BACKLOG");
    assertStringIncludes(placed.stdout, "SET #5 Status Backlog");

    const moved = await ok(
      p,
      fill(
        documented(
          "github",
          `bash .specnaut/scripts/backlog/set-status.sh ${T} "$(jq -j .status <l>)"`,
        ),
        at(2),
      ),
    );
    assertStringIncludes(
      moved.calls,
      "gh\tproject\titem-add\t7\t--owner\tacme\t--url\thttps://github.com/acme/my-app/issues/5",
    );
    assertStringIncludes(
      moved.calls,
      "gh\tproject\titem-edit\t--id\tPVTI_5\t--project-id\tPVT_1\t--field-id\tF_STATUS\t--single-select-option-id\tO_READY",
    );

    const closed = await ok(
      p,
      fill(
        documented(
          "github",
          `gh issue close ${T} --repo <repo> --reason "$(jq -j 'if .reason == "not_planned" then "not planned" else "completed" end' <l>)"`,
        ),
        at(3),
      ),
    );
    assertStringIncludes(
      closed.calls,
      "gh\tissue\tclose\t5\t--repo\tacme/my-app\t--reason\tcompleted",
    );
    const done = await ok(
      p,
      fill(documented("github", `bash .specnaut/scripts/backlog/set-status.sh ${T} Done`), at(3)),
    );
    assertStringIncludes(done.calls, "--single-select-option-id\tO_DONE");
  } finally {
    await p.cleanup();
  }
});

Deno.test("github set-status.sh: no such option or field is exit 1, its options named, nothing written", async () => {
  const p = await project("github");
  try {
    const option = await p.run("set-status.sh", ["5", "Shipped"]);
    assertEquals(option.code, 1, option.stderr);
    assertStringIncludes(option.stderr, "  Ready");
    const field = await p.run("set-status.sh", ["5", "M", "--field", "Size"]);
    assertEquals(field.code, 1, field.stderr);
    for (const r of [option, field]) assert(!r.calls.includes("item-edit"), r.calls);
    const prio = await p.run("set-status.sh", ["5", "P1", "--field", "priority"]);
    assertEquals(prio.code, 0, prio.stderr);
    assertStringIncludes(prio.calls, "--field-id\tF_PRIO\t--single-select-option-id\tO_P1");
    const text = await p.run("set-status.sh", ["5", "x", "--field", "Title"]);
    assertEquals(text.code, 1, "a field with no options is no single-select");
    const lower = await p.run("set-status.sh", ["5", "ready"]);
    assertEquals(lower.code, 0, "an option's name matches case-insensitively");
    assertStringIncludes(lower.calls, "--single-select-option-id\tO_READY");
    const noCard = await p.run("set-status.sh", ["5", "Ready"], { FAKE_NO_CARD: "1" });
    assertEquals(noCard.code, 3, "no card on the project is its own exit");
    assert(!noCard.calls.includes("item-edit"), noCard.calls);
    const notId = await p.run("set-status.sh", ["5x", "Ready"]);
    assertEquals(notId.code, 2);
    assertEquals(notId.calls, "");
  } finally {
    await p.cleanup();
  }
});

Deno.test("gitlab: add, move and close an item with backlog.md's commands", async () => {
  const p = await project("gitlab");
  const v = { "<p>": "acme/my-app", "<path>": "acme%2Fmy-app", "<d>": "work" };
  try {
    await scanned(p, "work", { "title.txt": TITLE, "body.md": BODY });
    await planned(p, "work", PLAN);
    const create = await ok(
      p,
      "set -o pipefail; " + fill(
        documented(
          "gitlab",
          `jq --rawfile t <d>/title.txt --rawfile b <d>/body.md '{title: ($t | rtrimstr("\\n")), description: $b, labels: ((.labels // []) + ["Status::Backlog"] | join(","))}' <l> | glab api -X POST "projects/<path>/issues" -H "Content-Type: application/json" --input - | jq .iid${NUMBER}`,
        ),
        { ...v, "<l>": "work/line-1.json" },
      ),
    );
    assertStringIncludes(create.calls, "glab\tapi\t-X\tPOST\tprojects/acme%2Fmy-app/issues");
    assertEquals(JSON.parse(create.bodies[0]), {
      title: "Add the export button",
      description: BODY,
      labels: "Status::Backlog",
    });
    assertEquals(create.stdout.trim(), "5");

    const moved = await ok(
      p,
      fill(
        documented(
          "gitlab",
          `glab issue update ${T} --repo <p> --label "Status::$(jq -j .status <l>)"`,
        ),
        { ...v, "<l>": "work/line-2.json" },
      ),
    );
    assertStringIncludes(
      moved.calls,
      "glab\tissue\tupdate\t5\t--repo\tacme/my-app\t--label\tStatus::Ready",
    );

    const at3 = { ...v, "<l>": "work/line-3.json" };
    const closed = await ok(p, fill(documented("gitlab", `glab issue close ${T} --repo <p>`), at3));
    assertStringIncludes(closed.calls, "glab\tissue\tclose\t5\t--repo\tacme/my-app");
    const done = await ok(
      p,
      fill(documented("gitlab", `glab issue update ${T} --repo <p> --label 'Status::Done'`), at3),
    );
    assertStringIncludes(
      done.calls,
      "glab\tissue\tupdate\t5\t--repo\tacme/my-app\t--label\tStatus::Done",
    );
  } finally {
    await p.cleanup();
  }
});

Deno.test("local: add, move and close an item as backlog.md writes the files, read back by read-items.sh", async () => {
  const p = await project("local");
  const local = section("local");
  for (
    const key of [
      "`status: Backlog`",
      "set `status:`",
      "`status: Done`, plus `resolution: not-planned`",
    ]
  ) {
    assertStringIncludes(local, key);
  }
  try {
    const file = ".specnaut/backlog/001-add-the-export-button.md";
    const item = (status: string, extra = "") =>
      `---\nnumber: 001\ntitle: Add the export button\nstatus: ${status}\n${extra}size:\npriority:\ncreated: 2026-01-01T00:00:00Z\n---\n\n${BODY}`;
    const status = async () => {
      const read = await p.run("read-items.sh", ["1"]);
      assertEquals(read.code, 0, read.stderr);
      const path = read.stdout.match(/^ITEMS_FILE: (.+)$/m)![1];
      const text = await Deno.readTextFile(path);
      await Deno.remove(path.replace(/\/items\.txt$/, ""), { recursive: true });
      return text.match(/^status: (.*)$/m)![1];
    };
    for (
      const [state, extra] of [["Backlog", ""], ["Ready", ""], [
        "Done",
        "resolution: not-planned\n",
      ]]
    ) {
      // Composed in the work directory, scanned, then copied into place.
      await scanned(p, "work", { "task.md": item(state, extra) });
      await ok(p, `cp work/task.md ${file}`);
      assertEquals(await status(), state);
    }
  } finally {
    await p.cleanup();
  }
});

Deno.test("cloud: add, move and close an item with backlog.md's commands, the token never on a command line", async () => {
  const p = await project("cloud");
  const v = { "<key>": "K", "<d>": "work" };
  try {
    await scanned(p, "work", { "title.txt": TITLE, "body.md": BODY });
    await planned(p, "work", PLAN, { "columns.json": JSON.stringify(COLUMNS) });
    const at = (k: number) => ({ ...v, "<l>": `work/line-${k}.json` });
    await ok(
      p,
      fill(
        documented(
          "cloud",
          `jq --arg k <key> --rawfile t <d>/title.txt --rawfile b <d>/body.md '{projectKey: $k, title: ($t | rtrimstr("\\n")), body: $b} + (if .parent then {parentNumber: .parent} else {} end)' <l> > <d>/req.json`,
        ),
        at(1),
      ),
    );
    const create = await ok(
      p,
      "set -o pipefail; " + fill(
        documented(
          "cloud",
          `bash .specnaut/scripts/backlog/request.sh POST /tasks < <d>/req.json | jq .task.number${NUMBER}`,
        ),
        at(1),
      ),
    );
    assertEquals(JSON.parse(create.bodies[0]), {
      projectKey: "K",
      title: "Add the export button",
      body: BODY,
    });
    assertStringIncludes(create.calls, "http://127.0.0.1:9/api/v1/tasks");
    assertEquals(create.stdout.trim(), "5");

    const PATCH =
      "> <d>/req.json && bash .specnaut/scripts/backlog/request.sh PATCH /tasks < <d>/req.json >/dev/null";
    const moved = await ok(
      p,
      fill(
        documented(
          "cloud",
          `jq --arg k <key> '{projectKey: $k, number: .target, status}' <l> ${PATCH}`,
        ),
        at(2),
      ),
    );
    assertEquals(JSON.parse(moved.bodies[0]), { projectKey: "K", number: 5, status: "Ready" });
    // A close is the move to the board's last column, by the name columns.json gives it.
    const closed = await ok(
      p,
      fill(
        documented(
          "cloud",
          `jq --arg k <key> --slurpfile c <d>/columns.json '{projectKey: $k, number: .target, status: ($c[0].columns | max_by(.order) | .name), closeReason: .reason}' <l> ${PATCH}`,
        ),
        at(3),
      ),
    );
    assertEquals(JSON.parse(closed.bodies[0]), {
      projectKey: "K",
      number: 5,
      status: "Done",
      closeReason: "completed",
    });
    for (const r of [create, moved, closed]) {
      assert(!r.calls.includes("tok-fixture"), r.calls);
      assert(!r.stdout.includes("tok-fixture") && !r.stderr.includes("tok-fixture"));
    }
  } finally {
    await p.cleanup();
  }
});

/**
 * A read hands the session numbers, columns and ids — never a title or a body: those reach an
 * agent only through read-items.sh. Every canned answer carries TRACKER_TEXT in its titles and
 * bodies; the documented command must print the expected lines and none of it.
 */
async function reads(backend: Backend, v: Record<string, string>, cases: [string, string][]) {
  assertStringIncludes(flat(DOC), "a command that pipes into `jq` runs after `set -o pipefail`");
  const p = await project(backend);
  try {
    // The open-children rows read the close line's target from its checked file.
    await p.write("line.json", '{"op":"close","target":2,"reason":"completed"}\n');
    for (const [command, expected] of cases) {
      const r = await ok(p, "set -o pipefail; " + fill(documented(backend, command), v));
      assert(!r.stdout.includes(TRACKER_TEXT), `${command} printed tracker text:\n${r.stdout}`);
      // A read's last jq prints to the session, which reads it: a native Windows jq.exe ends
      // each line with CRLF there, and no command consumes that output.
      assertEquals(r.stdout.replaceAll("\r\n", "\n"), expected, command);
    }
  } finally {
    await p.cleanup();
  }
}

Deno.test("github: list prints number and column, never a title", async () => {
  await reads("github", { "<repo>": "acme/my-app" }, [[
    String
      .raw`gh issue list --repo <repo> --state open --limit 200 --json number,projectItems --jq '.[] | select(.projectItems | length > 0) | "#\(.number)  \(.projectItems[0].status.name // "-")"'`,
    "#5  Ready\n",
  ]]);
});

Deno.test("gitlab: list and the reads print numbers and columns past one page, never a title", async () => {
  const v = { "<path>": "acme%2Fmy-app", "<l>": "line.json", "<col>": "In%20progress" };
  await reads("gitlab", v, [
    [
      `glab api "projects/<path>/issues?state=opened&labels=parent::%23$(jq -j .target <l>)&per_page=100" --paginate | jq '.[].iid'`,
      "5\n105\n",
    ],
    [
      String
        .raw`glab api "projects/<path>/issues?state=opened&per_page=100" --paginate | jq -r '.[] | "#\(.iid)  \(([.labels[] | select(startswith("Status::"))][0] // "Status::-") | ltrimstr("Status::"))"'`,
      "#5  Ready\n#105  Ready\n",
    ],
    [
      `glab api "projects/<path>/issues?state=opened&labels=Status::<col>&per_page=100" --paginate | jq '.[].iid'`,
      "5\n105\n",
    ],
  ]);
});

Deno.test("cloud: list, column, open children, parent and activity print numbers and ids, never a title", async () => {
  const req = "bash .specnaut/scripts/backlog/request.sh";
  await reads("cloud", { "<n>": "2", "<l>": "line.json", "<column id>": "c1", "<done id>": "c9" }, [
    [
      String
        .raw`${req} GET '/tasks?projectKey={project}' | jq -r '.tasks[] | "#\(.number)  \(.columnId)"'`,
      "#5  c1\n#6  c9\n",
    ],
    [
      `${req} GET '/tasks?projectKey={project}' | jq --arg c '<column id>' '.tasks[] | select(.columnId == $c) | .number'`,
      "5\n",
    ],
    [
      `${req} GET "/tasks?projectKey={project}&parentNumber=$(jq -j .target <l>)" | jq --arg done '<done id>' '.tasks[] | select(.columnId != $done) | .number'`,
      "5\n",
    ],
    [
      `${req} GET '/tasks?projectKey={project}&number=<n>' | jq '.task.parentNumber // empty'`,
      "2\n",
    ],
    [
      String
        .raw`${req} GET '/activity?projectKey={project}&limit=50' | jq -r '(.events[] | "\(.kind) #\(.number) \(.fromStage // "-") -> \(.toStage // "-")"), "cursor \(.cursor) hasMore \(.hasMore)"'`,
      "moved #5 Ready -> Done\ncursor c42 hasMore false\n",
    ],
  ]);
});

/**
 * The local backend writes files instead of running a tracker, and a line naming a create's ref
 * still waits for that create's number: the local create binds it through `plan-check.sh
 * --number`, as every tracker create does, and each value a row writes comes from `<l>`.
 */
Deno.test("local: a create binds its number, and the move waiting for its ref then applies", async () => {
  const p = await project("local");
  try {
    await p.write(".specnaut/backlog/004-old.md", localItem("004", "Old"));
    await planned(p, "work", [
      { op: "create", ref: "@new", title: "T" },
      { op: "move", target: "@new", status: "Ready" },
    ]);
    const bind =
      `n=$(( $(ls .specnaut/backlog | sed -n 's/^\\([0-9][0-9]*\\)-.*/\\1/p' | sort -n | tail -n 1 | sed 's/^0*//') + 1 )) && echo "$n" | bash .specnaut/scripts/backlog/plan-check.sh --number <l>`;
    const r = await ok(p, fill(documented("local", bind), { "<l>": "work/line-1.json" }));
    assertEquals(r.stdout.trim(), "5");
    assertEquals(JSON.parse(await p.read("work/line-2.json")), {
      op: "move",
      target: 5,
      status: "Ready",
    });
    const status = await ok(p, fill("jq -r .status <l>", { "<l>": "work/line-2.json" }));
    assertEquals(status.stdout.replaceAll("\r", ""), "Ready\n");
    assertStringIncludes(
      flat(section("local")),
      "Each value a row writes is read from `<l>` with `jq -r`",
    );
  } finally {
    await p.cleanup();
  }
});

/**
 * A create's `labels` reach the created item on every tracker: GitLab sends them with the column
 * label in the create request, and Cloud, whose create takes no labels, sends them through the
 * **label** row run right after it on the same checked line.
 */
Deno.test("gitlab create: the plan's labels are sent with Status::Backlog", async () => {
  const p = await project("gitlab");
  try {
    await scanned(p, "work", { "title.txt": TITLE, "body.md": BODY });
    await planned(p, "work", [{ op: "create", title: "T", labels: ["bug", "needs triage"] }], {
      "labels.txt": "bug\nneeds triage\n",
    });
    const create = await ok(
      p,
      "set -o pipefail; " + fill(
        documented(
          "gitlab",
          `jq --rawfile t <d>/title.txt --rawfile b <d>/body.md '{title: ($t | rtrimstr("\\n")), description: $b, labels: ((.labels // []) + ["Status::Backlog"] | join(","))}' <l> | glab api -X POST "projects/<path>/issues" -H "Content-Type: application/json" --input - | jq .iid${NUMBER}`,
        ),
        { "<path>": "acme%2Fmy-app", "<d>": "work", "<l>": "work/line-1.json" },
      ),
    );
    assertEquals(JSON.parse(create.bodies[0]).labels, "bug,needs triage,Status::Backlog");
  } finally {
    await p.cleanup();
  }
});

Deno.test("cloud create: the plan's labels are sent by the label row right after it", async () => {
  const p = await project("cloud");
  const v = { "<key>": "K", "<d>": "work", "<l>": "work/line-1.json" };
  try {
    await scanned(p, "work", { "title.txt": TITLE, "body.md": BODY });
    await planned(p, "work", [{ op: "create", title: "T", labels: ["ui", "bug"] }], {
      "labels.txt": "bug\nui\n",
    });
    const cloudSection = flat(section("cloud"));
    assertStringIncludes(
      cloudSection,
      "A create with `labels`: **label** right after it, with the same `<l>`",
    );
    assertStringIncludes(
      cloudSection,
      "so two lines for one task, a create's labels included, add up",
    );
    await ok(
      p,
      fill(
        documented(
          "cloud",
          `jq --arg k <key> --rawfile t <d>/title.txt --rawfile b <d>/body.md '{projectKey: $k, title: ($t | rtrimstr("\\n")), body: $b} + (if .parent then {parentNumber: .parent} else {} end)' <l> > <d>/req.json`,
        ),
        v,
      ),
    );
    await ok(
      p,
      "set -o pipefail; " + fill(
        documented(
          "cloud",
          `bash .specnaut/scripts/backlog/request.sh POST /tasks < <d>/req.json | jq .task.number${NUMBER}`,
        ),
        v,
      ),
    );
    const label = await ok(
      p,
      "set -o pipefail; " + fill(
        documented(
          "cloud",
          `{ bash .specnaut/scripts/backlog/request.sh GET '/labels?projectKey={project}' && bash .specnaut/scripts/backlog/request.sh GET "/tasks?projectKey={project}&number=$(jq -j .target <l>)"; } | jq -n --arg k <key> --slurpfile l <l> 'input as $all | input as $read | $l[0] as $x | ($read.task.labelIds // []) as $has | [$x.labels[] as $w | first($all.labels[] | select(.name == $w) | .id) // error("no label \\($w)")] as $add | {projectKey: $k, number: $x.target, labelIds: ($has + ($add - $has))}' > <d>/req.json && bash .specnaut/scripts/backlog/request.sh PATCH /tasks < <d>/req.json >/dev/null`,
        ),
        v,
      ),
    );
    assertEquals(JSON.parse(label.bodies[0]), {
      projectKey: "K",
      number: 5,
      labelIds: ["L2", "L1"],
    });
  } finally {
    await p.cleanup();
  }
});
