import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { check, inProject, plan, words } from "./plan_check_fixture.ts";

/**
 * `plan-check.sh`, past the sets of plan_check_test.ts: a title is one line, an issue number is
 * held to `require_issue_number`'s rule however it is written, free text is stored byte for byte,
 * and a check that gives no verdict leaves no line file behind.
 */

const exists = (path: string) => Deno.stat(path).then(() => true, () => false);

Deno.test("plan-check.sh holds a title to one line, on a create and an edit", () =>
  inProject("local", async (p) => {
    const lines: Record<string, unknown>[] = [];
    for (const c of ["\n", "\r", "\u0007", "\t", "\u2028", "\u2029"]) {
      lines.push({ op: "create", title: `T${c}status: done` });
      lines.push({ op: "edit", target: 5, title: `T${c}x` });
    }
    lines.push({ op: "create", title: "A title" }, { op: "edit", target: 5, title: "B" });
    const c = await check(p, lines);
    assertEquals(c.code, 1, c.stderr);
    const refused = lines.slice(0, -2).map((_, i) => `REFUSED ${i + 1} title: a control character`);
    assertEquals(c.out, [...refused, "OK 13 create", "OK 14 edit", "PLAN CHECKED"], c.stderr);
    assertEquals(Object.keys(c.lines).sort(), ["line-13.json", "line-14.json"]);
  }));

Deno.test("plan-check.sh holds an issue number to require_issue_number's rule", () =>
  inProject("github", async (p) => {
    const move = (target: unknown) => ({ op: "move", target, status: "Ready" });
    const c = await check(p, [
      move("0042"),
      move(9999999999),
      move("0"),
      move(0),
      move("12345678901"),
      move(12345678901),
      '{"op":"move","target":1E3,"status":"Ready"}',
      '{"op":"move","target":5.0,"status":"Ready"}',
      '{"op":"move","target":42e0,"status":"Ready"}',
      '{"op":"move","target":4.2E1,"status":"Ready"}',
      '{"op":"link","target":5,"parent":2e1}',
      '{"op":"move","\\u0074arget":42e0,"status":"Ready"}',
      '{"op":"classify","target":5,"axis":"Estimate","value":2.5}',
    ]);
    const why = "must be an issue number, ^0*[1-9][0-9]{0,9}$, or an earlier create's ref";
    assertEquals(c.out.slice(2, 12), [
      ...[3, 4, 5, 6, 7, 8, 9, 10].map((k) => `REFUSED ${k} target: ${why}`),
      `REFUSED 11 parent: ${why}`,
      `REFUSED 12 target: ${why}`,
    ]);
    assertEquals(words(c), ["OK 1", "OK 2", ...words(c).slice(2, 12), "OK 13"], c.out.join("\n"));
    assertEquals(c.lines["line-1.json"], { op: "move", target: 42, status: "Ready" });
    const answers: [string, number][] = [["0", 1], ["12345678901", 1], ["1e3", 1], [
      "https://x/7",
      0,
    ]];
    for (const [answer, code] of answers) {
      await p.write("w/line-1.json", '{"op":"create","title":"T"}\n');
      const r = await plan(p, "--number w/line-1.json", `${answer}\n`);
      assertEquals(r.code, code, `${answer}: ${r.stderr}`);
      // Bound only when accepted: the number printed is the one written into the line.
      const bound = JSON.parse(await p.read("w/line-1.json")).target;
      assertEquals([r.stdout.trim(), bound], code === 0 ? ["7", 7] : ["", undefined], answer);
    }
  }));

Deno.test("plan-check.sh stores free text holding a quote and a backslash byte for byte", () =>
  inProject("github", async (p) => {
    const title = 'say "hi" \\ C:\\new \\\\ end';
    const c = await check(p, [{ op: "create", title, body: `a\\nb "c"\n\\` }]);
    assertEquals(c.code, 0, c.stderr);
    assertEquals(c.lines["line-1.json"], { op: "create", title, body: `a\\nb "c"\n\\` });
  }));

Deno.test("plan-check.sh gives no verdict on a record of another shape, and leaves no line file of an earlier check", () =>
  inProject("github", async (p) => {
    await Deno.mkdir(join(p.dir, "odd"));
    const jq = (out: string) =>
      p.write("odd/jq", `#!/usr/bin/env bash\n[ "$*" = "-n 1" ] && { echo 1; exit 0; }\n${out}\n`);
    for (const out of ["printf 'OK\\tx\\tmove\\tjson\\t{}\\n'", "exit 3"]) {
      const ok = await check(p, [{ op: "move", target: 5, status: "Ready" }]);
      assertEquals(Object.keys(ok.lines), ["line-1.json"], ok.stderr);
      await jq(out);
      const r = await p.sh(
        'chmod +x odd/jq; PATH="$PWD/odd:$PATH" bash .specnaut/scripts/backlog/plan-check.sh w',
      );
      assertEquals([r.code, r.stdout], [2, ""], `${out}: ${r.stderr}`);
      assertEquals(await exists(join(p.dir, "w", "line-1.json")), false, out);
    }
  }));

Deno.test({
  name: "plan-check.sh gives every verdict when no file past one block may be written",
  ignore: Deno.build.os === "windows", // ulimit -f and XFSZ are POSIX
  fn: () =>
    inProject("local", async (p) => {
      // Past a pipe's buffer: read back through a temporary file, the verdicts would be lost.
      const body = "x".repeat(300);
      const lines: Record<string, unknown>[] = Array.from(
        { length: 400 },
        () => ({ op: "comment", target: 5, body }),
      );
      lines.push({ op: "move", target: 5, status: "Done" });
      await p.write("w/plan.jsonl", lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
      // The jq on PATH as it is: the CRLF one copies a line at a time, too slow for this plan.
      const r = await p.sh(
        "trap '' XFSZ; ulimit -f 1; bash .specnaut/scripts/backlog/plan-check.sh w",
      );
      assertEquals(r.code, 1, r.stderr);
      assertEquals(
        r.stdout.split("\n").filter((l) => l.startsWith("REFUSED 401 status")).length,
        1,
      );
      assertEquals(r.stdout.trimEnd().split("\n").at(-1), "PLAN CHECKED");
    }),
});
