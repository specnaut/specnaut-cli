import { assert, assertEquals } from "@std/assert";
import { e2eProject } from "./project_e2e_harness.ts";
import { labelIds, lines, numbers, parentOf, record, taskRead } from "./project_e2e_reads.ts";
import { line, row, ROWS } from "./project_e2e_rows.ts";
import { create, plan, reconcile, run, s } from "./project_e2e_run.ts";
import { gate } from "./project_e2e_target.ts";

/**
 * cli#872 — every row of `backlog.md`'s `## Backend: Specnaut Project`, run as a session runs it
 * (`request.sh`, with `plan-check.sh` and `secret-scan.sh` where the row uses them) against a
 * real, non-production Specnaut Project, through the public `/api/v1` contract only. After each
 * write a separate read checks what was stored, never the write's answer.
 *
 * Run it with `deno task test:project-e2e` and:
 *   SPECNAUT_PROJECT_API_URL  the instance's API base, e.g. http://localhost:8080 (never production:
 *                           https://api.specnaut.com is refused however it is spelled)
 *   SPECNAUT_PROJECT_TOKEN    a token for that instance, released to `request.sh` by
 *                           `specnaut project token` because the variable above names it
 * Each run creates its own project, `E2E` and seven random characters, and leaves it on the
 * instance: the contract documents no delete. Without the variables, or outside its task, it is
 * ignored and says why on one line. Its output never holds the address or the token.
 */

const g = gate((k) => Deno.env.get(k));
if ("skip" in g) console.log(g.skip);

/** A step: its name, its body, and when it cannot run on this instance (reported as ignored). */
type Step = [string, () => Promise<void>, (() => boolean)?];

const steps: Step[] = [
  ["columns", async () => {
    const out = lines(await run(ROWS.columns, "columns"));
    s.cols = JSON.parse(await s.c.p.read("work/columns.json")).columns;
    // plan-check.sh shows a name outside its set as `-`.
    const shown = (name: string) => (/^[A-Za-z0-9 :._-]+$/.test(name) ? name : "-");
    assertEquals(out, s.cols.map((col) => `${col.id}  ${col.order}  ${shown(col.name)}`));
    assert(s.cols.length >= 3, "a move needs two open columns besides the done one");
    s.done = s.cols.reduce((a, b) => (b.order > a.order ? b : a));
  }],
  ["labels", async () => {
    const out = await run(ROWS.labels, "labels");
    await s.c.p.write("work/labels.txt", out.stdout);
    s.labels = await labelIds(s.c);
    assertEquals(lines(out), s.labels.map((l) => l.name));
    assert(s.labels.length > 0, "contract gap: a new project lists no label; none can be created");
  }],
  ["create, no parent", async () => {
    await plan([{ op: "create", ref: "@epic", title: "E2E epic" }], {
      "body.md": "Why this epic exists.\n",
    });
    s.n.epic = await create(1, "E2E epic");
    assertEquals((await record(s.c, s.n.epic)).body.trimEnd(), "Why this epic exists.");
    assertEquals(await parentOf(s.c, s.n.epic), "");
  }],
  ["create, with a parent and labels", async () => {
    const labels = [s.labels[0].name];
    await plan([{ op: "create", ref: "@child", title: "E2E child", parent: s.n.epic, labels }]);
    s.n.child = await create(1, "E2E child");
    await run(ROWS.label, "label after create", line(1));
    assertEquals(await parentOf(s.c, s.n.child), String(s.n.epic));
    assertEquals((await taskRead(s.c, s.n.child)).labelIds, [s.labels[0].id]);
  }],
  ["edit: title, and append", async () => {
    const before = (await record(s.c, s.n.child)).body;
    await plan([{ op: "edit", target: s.n.child, title: "E2E child, renamed" }, {
      op: "edit",
      target: s.n.child,
      append: "Appended detail.\n",
    }], { "title.txt": "E2E child, renamed\n", "append.md": "Appended detail.\n" });
    await run(ROWS.editTitle, "edit title", line(1));
    await run(ROWS.append, "edit append", line(2));
    const got = await record(s.c, s.n.child);
    assertEquals(got.title, "E2E child, renamed");
    // The row reads the old body with `jq -r`, which ends it with a newline, then adds the text.
    assertEquals(got.body.trimEnd(), `${before}\nAppended detail.`.trimEnd());
  }],
  ["classify: Priority, Size, IssueType", async () => {
    const axes = [["Priority", "P1"], ["Size", "XL"], ["IssueType", "Bug"]];
    await plan(axes.map(([axis, value]) => ({ op: "classify", target: s.n.child, axis, value })));
    for (const k of [1, 2, 3]) await run(ROWS.classify, `classify ${axes[k - 1][0]}`, line(k));
    const got = await record(s.c, s.n.child);
    assertEquals([got.priorities, got.sizes], [["P1"], ["XL"]]);
    assertEquals((await taskRead(s.c, s.n.child)).type, "bug");
  }],
  // A second label proves nothing on a project that lists one: the step is ignored, not passed.
  ["label: a second line adds to the set", async () => {
    await plan([{ op: "label", target: s.n.child, labels: [s.labels[1].name] }]);
    await run(ROWS.label, "label", line(1));
    const got = (await taskRead(s.c, s.n.child)).labelIds as string[];
    assertEquals([...got].sort(), [s.labels[0].id, s.labels[1].id].sort());
  }, () => s.labels.length < 2],
  ["link, one level only", async () => {
    await plan([{ op: "create", title: "E2E loose" }, { op: "create", title: "E2E stray" }]);
    s.n.loose = await create(1, "E2E loose");
    s.n.stray = await create(2, "E2E stray");
    await plan([{ op: "link", target: s.n.loose, parent: s.n.epic }, {
      op: "link",
      target: s.n.stray,
      parent: s.n.child,
    }]);
    await run(ROWS.link, "link", line(1));
    assertEquals(await parentOf(s.c, s.n.loose), String(s.n.epic));
    const refused = await s.c.try(row(ROWS.link, s.c.key, line(2)));
    assert(refused.code !== 0, "the API took a parent that is itself a child");
    assertEquals(await parentOf(s.c, s.n.stray), "");
  }],
  // The API serves no comment back (item-record.sh: `comments` CANNOT be read), and the documented
  // /activity feed carries `created` and `moved` only: the row's 2xx is all there is to check.
  ["comment: accepted, not read back", async () => {
    await plan([{ op: "comment", target: s.n.child, body: "From the e2e run." }], {
      "comment.md": "From the e2e run.\n",
    });
    await run(ROWS.comment, "comment", line(1));
  }],
  ["move", async () => {
    const from = (await record(s.c, s.n.child)).status;
    const to = s.cols.find((col) =>
      col !== s.done && col.name !== from && /^[A-Za-z0-9 :._-]+$/.test(col.name)
    );
    assert(to, "no open column to move to");
    await plan([{ op: "move", target: s.n.child, status: to.name }]);
    await run(ROWS.move, "move", line(1));
    assertEquals((await record(s.c, s.n.child)).status, to.name);
    s.moved = { from, to: to.name };
  }],
  ["list and column", async () => {
    const all = Object.values(s.n);
    const status = Object.fromEntries(
      await Promise.all(all.map(async (n) => [n, (await record(s.c, n)).status])),
    );
    const name = (id: string) => s.cols.find((col) => col.id === id)?.name;
    const listed = lines(await run(ROWS.list, "list")).map((l) => l.split(/ +/));
    assertEquals(
      listed.map(([n, id]) => [n, name(id)]).sort(),
      all.map((n) => [`#${n}`, status[n]]).sort(),
    );
    const to = s.cols.find((col) => col.name === s.moved.to)!;
    const column = numbers(await run(ROWS.column, "column", { "<column id>": to.id }));
    assertEquals(column, all.filter((n) => status[n] === to.name).sort((a, b) => a - b));
  }],
  ["open children, parent", async () => {
    await plan([{ op: "close", target: s.n.epic, reason: "completed" }]);
    const open = await run(ROWS.openChildren, "open children", {
      ...line(1),
      "<done id>": s.done.id,
    });
    assertEquals(numbers(open), [s.n.child, s.n.loose].sort((a, b) => a - b));
    assertEquals(await parentOf(s.c, s.n.child), String(s.n.epic));
  }],
  ["Stage reconcile: the /activity poll, cursor included", () => reconcile()],
  ["close: completed and not planned", async () => {
    const closes = [[s.n.child, "completed"], [s.n.loose, "not_planned"], [s.n.epic, "completed"]];
    await plan(closes.map(([target, reason]) => ({ op: "close", target, reason })));
    for (const [k, [n, reason]] of closes.entries()) {
      const open = await run(ROWS.openChildren, "open children", {
        ...line(k + 1),
        "<done id>": s.done.id,
      });
      assertEquals(numbers(open), [], `#${n} has open children`);
      await run(ROWS.close, "close", line(k + 1));
      const got = await record(s.c, n as number);
      assertEquals([got.state, got.closed_reason, got.status], ["closed", reason, s.done.name]);
    }
  }],
];

Deno.test({
  name:
    "project backend e2e: every row of backlog.md's Specnaut Project section, against a real instance",
  ignore: "skip" in g,
  async fn(t) {
    if (!("run" in g)) throw new Error("refuse" in g ? g.refuse : g.skip);
    s.c = await e2eProject(g.run);
    try {
      for (const [name, fn, cannot] of steps) {
        const ignore = cannot?.() ?? false;
        // Each step builds on the last: after a failure the rest would fail for its reason.
        if (!(await t.step({ name, ignore, fn })) && !ignore) break;
      }
    } finally {
      await s.c.p.cleanup();
    }
  },
});
