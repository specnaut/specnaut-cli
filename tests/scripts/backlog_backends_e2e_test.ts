import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";
import { type Backend, type Project, project, TRACKER_TEXT } from "./backlog_tracker_fixture.ts";

/**
 * cli#846 — each backend adds, moves and closes an item with the commands the
 * `/task` skill's `backlog.md` names, run against the tracker stand-ins of
 * `backlog_tracker_fixture.ts` (fake `gh`, `glab`, `curl` and `specnaut` on
 * PATH), and the local backend against real files. Every command run here is
 * first found, word for word, in `backlog.md`: the doc is what is tested, and
 * an edit there that drifts from a working command reddens this file.
 */

const DOC = await Deno.readTextFile(
  fromFileUrl(new URL("../../templates/core/skills/task/backlog.md", import.meta.url)),
);

/** The doc's text as a table cell or a wrapped line reads: `\|` is `|`, any run of blanks one space. */
const flat = (t: string) => t.replaceAll("\\|", "|").replace(/\s+/g, " ");

/** The backend's section of the doc, markers included. */
function section(backend: Backend): string {
  const begin = `<!-- BEGIN: backend=${backend} -->`;
  const start = DOC.indexOf(begin);
  assert(start >= 0, `backlog.md has no ${backend} section`);
  return DOC.slice(start, DOC.indexOf(`<!-- END: backend=${backend} -->`, start));
}

/** The command as the doc writes it, after a check that the backend's section does. */
function documented(backend: Backend, command: string): string {
  assertStringIncludes(
    flat(section(backend)),
    flat(command),
    `backlog.md (${backend}) no longer names it`,
  );
  return command;
}

/** The doc's placeholders, filled in for the fixture's project. */
function fill(command: string, values: Record<string, string>): string {
  let out = command;
  for (const [k, v] of Object.entries(values)) out = out.replaceAll(k, v);
  return out;
}

async function scanned(p: Project, d: string, files: Record<string, string>): Promise<void> {
  await Deno.mkdir(`${p.dir}/${d}`, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await p.write(`${d}/${name}`, text);
    const scan = await p.run("secret-scan.sh", [`${d}/${name}`]);
    assertEquals(scan.code, 0, `${name}: ${scan.stderr}`);
  }
}

async function ok(p: Project, command: string) {
  const r = await p.sh(command);
  assertEquals(r.code, 0, `${command}\n${r.stdout}${r.stderr}`);
  return r;
}

const TITLE = "Add the export button\n";
const BODY = "## Why\n\nUsers export by hand.\n";

Deno.test("github: add, move and close an item with backlog.md's commands", async () => {
  const p = await project("github");
  const v = { "<repo>": "acme/my-app", "<d>": "work" };
  try {
    await scanned(p, "work", { "title.txt": TITLE, "body.md": BODY });
    const create = await ok(
      p,
      fill(
        documented(
          "github",
          'gh issue create --repo <repo> --title "$(cat <d>/title.txt)" --body-file <d>/body.md',
        ),
        v,
      ),
    );
    const n = create.stdout.trim().split("/").pop()!;
    assertEquals(n, "5");
    assertStringIncludes(
      create.calls,
      "gh\tissue\tcreate\t--repo\tacme/my-app\t--title\tAdd the export button\t--body-file\twork/body.md",
    );
    assertStringIncludes(create.raw, BODY);

    const status = (column: string) =>
      fill(documented("github", "bash .specnaut/scripts/backlog/set-status.sh <n> '<column>'"), {
        ...v,
        "<n>": n,
        "<column>": column,
      });
    const placed = await ok(
      p,
      fill(documented("github", "bash .specnaut/scripts/backlog/set-status.sh <n> Backlog"), {
        ...v,
        "<n>": n,
      }),
    );
    assertStringIncludes(placed.calls, "--single-select-option-id\tO_BACKLOG");
    assertStringIncludes(placed.stdout, "SET #5 Status Backlog");

    const moved = await ok(p, status("Ready"));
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
      fill(documented("github", "gh issue close <n> --repo <repo> --reason completed"), {
        ...v,
        "<n>": n,
      }),
    );
    assertStringIncludes(
      closed.calls,
      "gh\tissue\tclose\t5\t--repo\tacme/my-app\t--reason\tcompleted",
    );
    const done = await ok(
      p,
      fill(documented("github", "bash .specnaut/scripts/backlog/set-status.sh <n> Done"), {
        ...v,
        "<n>": n,
      }),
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
    const create = await ok(
      p,
      fill(
        documented(
          "gitlab",
          `jq -n --rawfile t <d>/title.txt --rawfile b <d>/body.md '{title: ($t | rtrimstr("\\n")), description: $b, labels: "Status::Backlog"}' | glab api -X POST "projects/<path>/issues" -H "Content-Type: application/json" --input - | jq .iid`,
        ),
        v,
      ),
    );
    assertStringIncludes(create.calls, "glab\tapi\t-X\tPOST\tprojects/acme%2Fmy-app/issues");
    assertEquals(JSON.parse(create.bodies[0]), {
      title: "Add the export button",
      description: BODY,
      labels: "Status::Backlog",
    });
    const n = create.stdout.trim();
    assertEquals(n, "5");

    const moved = await ok(
      p,
      fill(documented("gitlab", "glab issue update <n> --repo <p> --label 'Status::<column>'"), {
        ...v,
        "<n>": n,
        "<column>": "Ready",
      }),
    );
    assertStringIncludes(
      moved.calls,
      "glab\tissue\tupdate\t5\t--repo\tacme/my-app\t--label\tStatus::Ready",
    );

    const closed = await ok(
      p,
      fill(documented("gitlab", "glab issue close <n> --repo <p>"), { ...v, "<n>": n }),
    );
    assertStringIncludes(closed.calls, "glab\tissue\tclose\t5\t--repo\tacme/my-app");
  } finally {
    await p.cleanup();
  }
});

Deno.test("gitlab: a text carrying a quick action is refused by the scan, before anything is sent", async () => {
  const p = await project("gitlab");
  try {
    for (const body of ["Done here.\n/close\n", "  /move Status::Done\n", "x\r/label ~bug"]) {
      await p.write("body.md", body);
      const r = await p.run("secret-scan.sh", ["body.md"]);
      assertEquals(r.code, 1, JSON.stringify(body));
      assertEquals(r.stderr.trim(), "REFUSED quick-action");
      assertEquals(r.calls, "");
    }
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
    await ok(
      p,
      fill(
        documented(
          "cloud",
          `jq -n --arg k <key> --rawfile t <d>/title.txt --rawfile b <d>/body.md '{projectKey: $k, title: ($t | rtrimstr("\\n")), body: $b}' > <d>/req.json`,
        ),
        v,
      ),
    );
    const create = await ok(
      p,
      fill(
        documented(
          "cloud",
          "bash .specnaut/scripts/backlog/request.sh POST /tasks < <d>/req.json | jq .task.number",
        ),
        v,
      ),
    );
    assertEquals(JSON.parse(create.bodies[0]), {
      projectKey: "K",
      title: "Add the export button",
      body: BODY,
    });
    assertStringIncludes(create.calls, "http://127.0.0.1:9/api/v1/tasks");
    const n = create.stdout.trim();
    assertEquals(n, "5");

    const move = (column: string) =>
      fill(
        documented(
          "cloud",
          `jq -n --arg k <key> --argjson n <n> --arg s '<column>' '{projectKey: $k, number: $n, status: $s}' > <d>/req.json && bash .specnaut/scripts/backlog/request.sh PATCH /tasks < <d>/req.json >/dev/null`,
        ),
        { ...v, "<n>": n, "<column>": column },
      );
    const moved = await ok(p, move("Ready"));
    assertEquals(JSON.parse(moved.bodies[0]), { projectKey: "K", number: 5, status: "Ready" });
    // A close is the move to the board's last column.
    const closed = await ok(p, move("Done"));
    assertEquals(JSON.parse(closed.bodies[0]).status, "Done");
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
    for (const [command, expected] of cases) {
      const r = await ok(p, "set -o pipefail; " + fill(documented(backend, command), v));
      assert(!r.stdout.includes(TRACKER_TEXT), `${command} printed tracker text:\n${r.stdout}`);
      assertEquals(r.stdout, expected, command);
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

Deno.test("gitlab: list and the reads print numbers and columns, never a title", async () => {
  await reads("gitlab", { "<p>": "acme/my-app", "<n>": "2", "<column>": "Ready" }, [
    [
      String
        .raw`glab issue list --repo <p> --per-page 100 --output json | jq -r '.[] | "#\(.iid)  \(([.labels[] | select(startswith("Status::"))][0] // "Status::-") | ltrimstr("Status::"))"'`,
      "#5  Ready\n",
    ],
    [
      "glab issue list --repo <p> --label 'Status::<column>' --per-page 100 --output json | jq '.[].iid'",
      "5\n",
    ],
  ]);
});

Deno.test("cloud: list, column, open children, parent and activity print numbers and ids, never a title", async () => {
  const req = "bash .specnaut/scripts/backlog/request.sh";
  await reads("cloud", { "<n>": "2", "<column id>": "c1", "<done id>": "c9" }, [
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
      `${req} GET '/tasks?projectKey={project}&parentNumber=<n>' | jq --arg done '<done id>' '.tasks[] | select(.columnId != $done) | .number'`,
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
