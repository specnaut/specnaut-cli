import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { type Backend, type Project, project } from "./backlog_tracker_fixture.ts";
import { DOC, flat } from "./backlog_doc.ts";
import { writeCrlfJq } from "./crlf_jq.ts";

/**
 * `plan-check.sh`: the check every value of a product owner's plan passes before a command row
 * reads it. Each case runs from a real install (`backlog_tracker_fixture.ts`) under
 * `crlf_jq.ts`'s shim, the jq a Windows runner has, which leaves a mark a run must reach.
 */

const COLUMNS = {
  ok: true,
  columns: [
    { id: "c1", order: 1, name: "Backlog" },
    { id: "c2", order: 2, name: "Ready" },
    { id: "c3", order: 3, name: "In review" },
    { id: "c9", order: 9, name: "Done" },
  ],
};

interface Checked {
  code: number;
  /** stdout, one entry per line, CRs gone. */
  out: string[];
  stderr: string;
  /** Each line file the check wrote, by name, parsed. */
  lines: Record<string, unknown>;
}

async function inProject<T>(backend: Backend, fn: (p: Project) => Promise<T>): Promise<T> {
  const p = await project(backend);
  try {
    await Deno.mkdir(join(p.dir, "shim"));
    await writeCrlfJq(join(p.dir, "shim"));
    await Deno.mkdir(join(p.dir, "w"));
    return await fn(p);
  } finally {
    await p.cleanup();
  }
}

/** Runs `plan-check.sh` under the CRLF jq, `stdin` piped in when given. */
async function plan(p: Project, args: string, stdin?: string) {
  if (stdin !== undefined) await p.write("stdin", stdin);
  const feed = stdin === undefined ? "" : " < stdin";
  const r = await p.sh(
    `PATH="$PWD/shim:$PATH"; bash .specnaut/scripts/backlog/plan-check.sh ${args}${feed}`,
  );
  assert(await Deno.stat(join(p.dir, "shim", "ran")).then(() => true, () => false), "no jq ran");
  return r;
}

/** Writes the plan (an object per line, or a raw line) and the side files, then checks it. */
async function check(
  p: Project,
  lines: (Record<string, unknown> | string)[],
  files: Record<string, string> = {},
): Promise<Checked> {
  for (const [name, text] of Object.entries(files)) await p.write(`w/${name}`, text);
  const text = lines.map((l) => typeof l === "string" ? l : JSON.stringify(l)).join("\n") + "\n";
  await p.write("w/plan.jsonl", text);
  const r = await plan(p, "w");
  const found: Record<string, unknown> = {};
  for await (const e of Deno.readDir(join(p.dir, "w"))) {
    if (e.name.startsWith("line-")) found[e.name] = JSON.parse(await p.read(`w/${e.name}`));
  }
  return {
    code: r.code,
    out: r.stdout.replaceAll("\r", "").split("\n").filter((l) => l),
    stderr: r.stderr,
    lines: found,
  };
}

/** The verdict word of each line `k`, in order. */
const words = (c: Checked) => c.out.slice(0, -1).map((l) => l.split(" ").slice(0, 2).join(" "));

/** Endings that take a value out of every set: a newline, a control character, punctuation. */
const HOSTILE = ["\n", "\u0007x", "'; x; '", "$(x)", "`id`"];

Deno.test("plan-check.sh refuses a value with a trailing newline, a control character or punctuation outside its set, in every set", () =>
  inProject("github", async (p) => {
    const lines: Record<string, unknown>[] = [];
    for (const v of HOSTILE) {
      lines.push({ op: "move", target: 5, status: `Ready${v}` });
      lines.push({ op: "move", target: `5${v}`, status: "Ready" });
      lines.push({ op: "classify", target: 5, axis: "Size", value: `M${v}` });
      lines.push({ op: "classify", target: 5, axis: `Size${v}`, value: "M" });
      lines.push({ op: "close", target: 5, reason: `completed${v}` });
      lines.push({ op: "label", target: 5, labels: [`bug${v}`] });
      lines.push({ op: "create", ref: `@a${v}`, title: "T" });
      lines.push({ op: "move", target: 5, status: "Ready", [`x${v}`]: 1 });
    }
    const c = await check(p, lines, { "labels.txt": "bug\n" });
    assertEquals(c.code, 1, c.stderr);
    assertEquals(c.out.at(-1), "PLAN CHECKED");
    assertEquals(words(c), lines.map((_, i) => `REFUSED ${i + 1}`), c.out.join("\n"));
    assertEquals(c.lines, {});
    // A newline or another control character is refused as such, before any set is tried.
    const ctl = c.out.filter((l) =>
      / (status|target|value|axis|reason|ref): a control character$/.test(l)
    );
    assertEquals(ctl.length, 12, c.out.join("\n"));
    // Anchored \A…\z: a name with a trailing newline is outside its set, never a name with
    // something after it.
    assertEquals(c.out[5], "REFUSED 6 labels: a name outside ^[A-Za-z0-9 :._-]+$");
    // A refusal names the key and its rule, never the value.
    assert(!c.out.some((l) => l.includes("; x;")), c.out.join("\n"));
  }));

Deno.test("plan-check.sh writes each line it passes for the rows to read: numbers as numbers, labels as names", () =>
  inProject("github", async (p) => {
    const c = await check(p, [
      { op: "move", target: "007", status: "In progress" },
      "",
      { op: "classify", target: 5, axis: "Estimate", value: 2.5 },
      { op: "classify", target: 5, axis: "StartDate", value: "2026-12-01" },
      { op: "label", target: 5, labels: " bug ,  needs triage" },
      { op: "close", target: 5, reason: "not_planned" },
      { op: "edit", target: 5, append: "More." },
    ], { "labels.txt": "bug\r\nneeds triage\r\n" });
    assertEquals(c.out, [
      "OK 1 move",
      "OK 3 classify",
      "OK 4 classify",
      "OK 5 label",
      "OK 6 close",
      "OK 7 edit",
      "PLAN CHECKED",
    ]);
    assertEquals(c.code, 0, c.stderr);
    assertEquals(c.lines["line-1.json"], { op: "move", target: 7, status: "In progress" });
    assertEquals(c.lines["line-3.json"], {
      op: "classify",
      target: 5,
      axis: "Estimate",
      value: "2.5",
    });
    assertEquals(c.lines["line-5.json"], {
      op: "label",
      target: 5,
      labels: ["bug", "needs triage"],
    });
  }));

Deno.test("plan-check.sh refuses what no set holds: an op, a key, a missing key, a done column, a label not listed", () =>
  inProject("github", async (p) => {
    const c = await check(p, [
      { op: "delete", target: 5 },
      { op: "move", target: 5, status: "Ready", path: "/etc" },
      { op: "comment", target: 5 },
      { op: "move", target: 5, status: "Done" },
      { op: "label", target: 5, labels: ["wontfix"] },
      { op: "edit", target: 5 },
      { op: "classify", target: 5, axis: "Priority", value: "P4" },
      "not json",
      { op: "create", title: "T", labels: ["bug"] },
    ]);
    assertEquals(c.out.slice(0, -1), [
      "REFUSED 1 op: not one of the eight operations",
      "REFUSED 2 key: a key outside those of move",
      "REFUSED 3 body: missing",
      "REFUSED 4 status: not a column of the board (Backlog, Ready, In progress, In review)",
      "REFUSED 5 labels: no labels.txt: save the **labels** command's output there",
      "REFUSED 6 title: an edit sets a title or appends text",
      "REFUSED 7 value: Priority takes ^(P[0-3])$",
      "REFUSED 8 line: not JSON",
      "REFUSED 9 labels: no labels.txt: save the **labels** command's output there",
    ]);
    const listed = await check(p, [{ op: "label", target: 5, labels: ["wontfix"] }], {
      "labels.txt": "bug\n",
    });
    assertEquals(listed.out[0], "REFUSED 1 labels: a name the **labels** command does not list");
  }));

Deno.test("plan-check.sh: a line naming a ref waits for its create's number, and one naming a refused create is held", () =>
  inProject("github", async (p) => {
    const c = await check(p, [
      { op: "create", ref: "@epic", title: "Epic" },
      { op: "create", ref: "@child", title: "Child", parent: "@epic" },
      { op: "move", target: "@child", status: "Ready" },
      { op: "create", ref: "@bad", title: "Bad", labels: ["nope"] },
      { op: "link", target: "@bad", parent: 9 },
      { op: "link", target: "@ghost", parent: 9 },
      { op: "create", ref: "@epic", title: "Again" },
    ], { "labels.txt": "bug\n" });
    assertEquals(c.out.slice(0, -1), [
      "OK 1 create",
      "OK 2 create waits for @epic",
      "OK 3 move waits for @child",
      "REFUSED 4 labels: a name the **labels** command does not list",
      "HELD 5 target: @bad is the ref of line 4, which was not checked",
      "REFUSED 6 target: names no earlier create's ref",
      "REFUSED 7 ref: @epic is already the ref of line 1",
    ]);
    assertEquals(Object.keys(c.lines).sort(), [
      "line-1.json",
      "line-2.wait.json",
      "line-3.wait.json",
    ]);
    const epic = await plan(
      p,
      "--number w/line-1.json",
      "https://github.com/acme/my-app/issues/41\n",
    );
    assertEquals([epic.code, epic.stdout.trim()], [0, "41"], epic.stderr);
    assertEquals(JSON.parse(await p.read("w/line-2.json")).parent, 41);
    const child = await plan(p, "--number w/line-2.json", "42\r\n");
    assertEquals([child.code, child.stdout.trim()], [0, "42"], child.stderr);
    assertEquals(JSON.parse(await p.read("w/line-3.json")), {
      op: "move",
      target: 42,
      status: "Ready",
    });
    assertEquals(JSON.parse(await p.read("w/line-2.json")).target, 42);
  }));

Deno.test("plan-check.sh --number and --id print an identifier only when it matches its set", () =>
  inProject("github", async (p) => {
    await check(p, [{ op: "create", title: "T" }]);
    for (const answer of ["", "5; x", "5\n6\n", "$(x)", "five"]) {
      const r = await plan(p, "--number w/line-1.json", answer);
      assertEquals([r.code, r.stdout], [1, ""], `${JSON.stringify(answer)}: ${r.stderr}`);
    }
    const ok = await plan(p, "--id", "PVT_kwDO-1\r\nPVTI_5\n");
    assertEquals([ok.code, ok.stdout.replaceAll("\r", "")], [0, "PVT_kwDO-1\nPVTI_5\n"]);
    for (const answer of ["", "PVT 1\n", "PVT_1\n$(x)\n", "PVT_1;x\n"]) {
      const r = await plan(p, "--id", answer);
      assertEquals([r.code, r.stdout], [1, ""], `${JSON.stringify(answer)}: ${r.stderr}`);
    }
  }));

Deno.test("plan-check.sh --columns prints the columns once every id is checked, a name outside its set as -", () =>
  inProject("cloud", async (p) => {
    const cols = (c: unknown[]) =>
      p.write("w/columns.json", JSON.stringify({ ok: true, columns: c }));
    await cols([...COLUMNS.columns, { id: "c4", order: 4, name: "Odd\u0007name" }]);
    const r = await plan(p, "--columns w");
    assertEquals(r.code, 0, r.stderr);
    assertEquals(
      r.stdout.replaceAll("\r", ""),
      "c1  1  Backlog\nc2  2  Ready\nc3  3  In review\nc9  9  Done\nc4  4  -\n",
    );
    await cols([{ id: "c1;rm", order: 1, name: "Backlog" }]);
    const bad = await plan(p, "--columns w");
    assertEquals([bad.code, bad.stdout], [1, ""]);
  }));

Deno.test("plan-check.sh on Cloud: a move needs a listed column other than the done one, and a label line a ref", () =>
  inProject("cloud", async (p) => {
    const lines = [
      { op: "move", target: 5, status: "Ready" },
      { op: "move", target: 5, status: "Done" },
      { op: "close", target: 5, reason: "completed" },
      { op: "label", target: 5, labels: ["bug"] },
      { op: "create", ref: "@a", title: "T" },
      { op: "label", target: "@a", labels: ["bug"] },
    ];
    const none = await check(p, lines.slice(0, 3));
    assertEquals(none.out.slice(0, -1), [
      "REFUSED 1 status: no columns.json: save the **columns** answer there",
      "REFUSED 2 status: no columns.json: save the **columns** answer there",
      "REFUSED 3 reason: no columns.json: save the **columns** answer there",
    ]);
    const c = await check(p, lines, {
      "columns.json": JSON.stringify(COLUMNS),
      "labels.txt": "bug\n",
    });
    assertEquals(c.out.slice(0, -1), [
      "OK 1 move",
      "REFUSED 2 status: not a column of the board (Backlog, Ready, In review)",
      "OK 3 close",
      "REFUSED 4 target: on Cloud, a label line targets a task this run created, by its ref",
      "OK 5 create",
      "OK 6 label waits for @a",
    ]);
  }));

/**
 * The plan's table is what the product owner writes from; the script is what holds the session
 * to it. Each classification value the table names passes, and its neighbours outside it do not.
 */
Deno.test("plan-check.sh admits exactly the classification values the plan's table names", () =>
  inProject("local", async (p) => {
    const row = flat(DOC).match(/\| `classify` \|[^\n]*?\|([^|]*)\|/);
    assert(row, "the plan's table has no classify row");
    for (
      const want of ["`Priority` P0–P3", "`Size` XS, S, M, L, XL", "`IssueType` Task, Bug, Feature"]
    ) {
      assertStringIncludes(row[1], want);
    }
    const ok: [string, string][] = [
      ...["P0", "P1", "P2", "P3"].map((v): [string, string] => ["Priority", v]),
      ...["XS", "S", "M", "L", "XL"].map((v): [string, string] => ["Size", v]),
      ...["Task", "Bug", "Feature"].map((v): [string, string] => ["IssueType", v]),
      ["StartDate", "2026-01-31"],
      ["TargetDate", "2026-12-07"],
      ["Estimate", "3"],
    ];
    const bad: [string, string][] = [
      ["Priority", "P4"],
      ["Size", "XXL"],
      ["IssueType", "Epic"],
      ["StartDate", "2026-1-31"],
      ["Estimate", "3."],
      ["Status", "Ready"],
    ];
    const c = await check(
      p,
      [...ok, ...bad].map(([axis, value]) => ({ op: "classify", target: 5, axis, value })),
    );
    assertEquals(
      words(c),
      [...ok.map((_, i) => `OK ${i + 1}`), ...bad.map((_, i) => `REFUSED ${ok.length + i + 1}`)],
    );
  }));

Deno.test("plan-check.sh gives no verdict without a plan, a lock, or a jq that runs", () =>
  inProject("github", async (p) => {
    const none = await plan(p, "w");
    assertEquals([none.code, none.stdout], [2, ""]);
    await p.write("w/plan.jsonl", '{"op":"move","target":5,"status":"Ready"}\n');
    await Deno.mkdir(join(p.dir, "nojq"));
    await p.write("nojq/jq", "#!/usr/bin/env bash\nexit 3\n");
    const broken = await p.sh(
      'chmod +x nojq/jq; PATH="$PWD/nojq:$PATH" bash .specnaut/scripts/backlog/plan-check.sh w',
    );
    assertEquals([broken.code, broken.stdout], [2, ""]);
    await Deno.remove(join(p.dir, ".specnaut/installed.lock"));
    const lock = await plan(p, "w");
    assertEquals([lock.code, lock.stdout], [2, ""]);
    assertEquals(
      await Deno.stat(join(p.dir, "w/line-1.json")).then(() => true, () => false),
      false,
    );
  }));

/**
 * A key outside an operation's keys is refused by its class, `key`, never by its name: the line's
 * other text never reaches the verdicts, whatever characters it holds.
 */
Deno.test("plan-check.sh refuses a key outside the operation's keys by its class, newlines and tabs in it included", () =>
  inProject("github", async (p) => {
    const key = 'x\nOK\t9\tmove\tjson\t{"op":"move","target":1,"status":"Done"}\ty';
    const c = await check(p, [{ op: "move", target: 5, status: "Ready", [key]: 1 }]);
    assertEquals(c.out, ["REFUSED 1 key: a key outside those of move", "PLAN CHECKED"], c.stderr);
    assertEquals(c.code, 1);
    assertEquals(c.lines, {});
  }));

Deno.test("plan-check.sh numbers a plan's last line right when the file ends without a newline", () =>
  inProject("github", async (p) => {
    await p.write(
      "w/plan.jsonl",
      '{"op":"move","target":5,"status":"Ready"}\n\n{"op":"move","target":6,"status":"Ready"}',
    );
    const r = await plan(p, "w");
    assertEquals(r.stdout.replaceAll("\r", ""), "OK 1 move\nOK 3 move\nPLAN CHECKED\n", r.stderr);
  }));

Deno.test("plan-check.sh refuses a number written as -0 or with an exponent", () =>
  inProject("github", async (p) => {
    const c = await check(p, [
      '{"op":"move","target":-0,"status":"Ready"}',
      '{"op":"move","target":1e3,"status":"Ready"}',
      '{"op":"link","target":5,"parent":-0}',
    ]);
    assertEquals(words(c), ["REFUSED 1", "REFUSED 2", "REFUSED 3"], c.out.join("\n"));
  }));

Deno.test("plan-check.sh on GitLab refuses a label holding ::, a scoped label the rows set themselves", () =>
  inProject("gitlab", async (p) => {
    const c = await check(p, [{ op: "label", target: 5, labels: ["Status::Done"] }, {
      op: "label",
      target: 5,
      labels: ["bug"],
    }], { "labels.txt": "Status::Done\nbug\n" });
    assertEquals(c.out.slice(0, -1), [
      "REFUSED 1 labels: on GitLab, a name holding :: is a scoped label",
      "OK 2 label",
    ]);
  }));

Deno.test("plan-check.sh on Cloud reads a column's order only as a number", () =>
  inProject("cloud", async (p) => {
    await p.write(
      "w/columns.json",
      JSON.stringify({ ok: true, columns: [{ id: "c1", order: "1", name: "Ready" }] }),
    );
    const listed = await plan(p, "--columns w");
    assertEquals([listed.code, listed.stdout], [1, ""], listed.stderr);
    const c = await check(p, [{ op: "close", target: 5, reason: "completed" }]);
    assertEquals(c.out[0], "REFUSED 1 reason: no columns.json: save the **columns** answer there");
  }));

Deno.test("plan-check.sh --number gives no verdict when it cannot write the bound line", () =>
  inProject("github", async (p) => {
    await check(p, [{ op: "create", title: "T" }]);
    await Deno.mkdir(join(p.dir, "nobind"));
    const r = await p.sh(
      `real=$(command -v jq); printf '%s\\n' '#!/usr/bin/env bash' 'for a; do [ "$a" != ".target = \\$n" ] || exit 4; done' "exec '$real' \\"\\$@\\"" > nobind/jq; ` +
        `chmod +x nobind/jq; PATH="$PWD/nobind:$PATH"; echo 5 | bash .specnaut/scripts/backlog/plan-check.sh --number w/line-1.json`,
    );
    assertEquals([r.code, r.stdout], [2, ""], r.stderr);
  }));

/**
 * A Cloud board names its own columns: a move is checked against the names its columns answer
 * lists, as listed, never against the four GitHub names — a board with other names, or with the
 * same names in another letter case, can still receive every move but the one to its done column.
 */
Deno.test("plan-check.sh on Cloud: a move goes to any column the board lists, by its own name, never the done one", () =>
  inProject("cloud", async (p) => {
    const board = (names: string[]) =>
      JSON.stringify({
        ok: true,
        columns: names.map((name, i) => ({ id: `c${i}`, order: i, name })),
      });
    const moves = (statuses: string[]) =>
      statuses.map((status) => ({ op: "move", target: 5, status }));
    const custom = await check(p, moves(["Todo", "Doing", "Shipped", "Ready", "Nowhere"]), {
      "columns.json": board(["Todo", "Doing", "Shipped"]),
    });
    assertEquals(words(custom), ["OK 1", "OK 2", "REFUSED 3", "REFUSED 4", "REFUSED 5"]);
    assertEquals(custom.lines["line-2.json"], { op: "move", target: 5, status: "Doing" });
    const cased = await check(p, moves(["In Progress", "In progress", "Backlog"]), {
      "columns.json": board(["Backlog", "In Progress", "Done"]),
    });
    assertEquals(words(cased), ["OK 1", "REFUSED 2", "OK 3"]);
    assertEquals(cased.lines["line-1.json"], { op: "move", target: 5, status: "In Progress" });
  }));
