import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import { flat } from "./task_docs.ts";

/**
 * A `BACKLOG PLAN` line is written by the product owner, which read issue text: every value it
 * carries is untrusted until checked. `task/backlog.md` "Applying a plan" therefore holds each
 * non-text value to an allowed set before it reaches a command, and passes it single-quoted. These
 * tests pin that rule and that no command row interpolates a plan value inside double quotes,
 * where a shell would still expand it.
 */

const entry = CORE_BUNDLE.find((e) =>
  e.category === "backlog-doc" && e.name === "task" && e.suffix === "backlog.md"
);
const DOC = entry?.content.replace(/\r\n/g, "\n") ?? "";

function applying(): string {
  const start = DOC.indexOf("## Applying a plan");
  assert(start >= 0, "backlog.md lost its 'Applying a plan' section");
  const end = DOC.indexOf("\n## ", start + 1);
  return flat(DOC.slice(start, end < 0 ? undefined : end));
}

Deno.test("applying a plan allowlists every value before it reaches a command", () => {
  const s = applying();
  for (
    const rule of [
      "**Values.**",
      "`status` is a column of the board, never the done one",
      "`axis` and `value` are from the sets in the plan's table",
      "`reason` is `completed` or `not_planned`",
      "each label is one the repository's **labels** command lists and matches `^[A-Za-z0-9 :._-]+$`",
      "Each value is passed single-quoted",
      "A value outside its set: skip the line and say so",
    ]
  ) assertStringIncludes(s, rule);
});

Deno.test("no command row puts a plan value inside double quotes", () => {
  const rows = DOC.split("\n").filter((l) => l.startsWith("| **"));
  assert(rows.length >= 20, "the sweep found too few command rows");
  const doubled = rows.filter((l) => /"<(column|value|a|axis|reason)>"/.test(l));
  assertEquals(doubled, []);
});

Deno.test("each tracker backend names how its labels are listed", () => {
  for (const backend of ["github", "gitlab"]) {
    const start = DOC.indexOf(`<!-- BEGIN: backend=${backend} -->`);
    const end = DOC.indexOf(`<!-- END: backend=${backend} -->`);
    assert(start >= 0 && end > start, `missing backend section: ${backend}`);
    assert(
      DOC.slice(start, end).split("\n").some((l) => l.startsWith("| **labels** |")),
      `${backend} has no labels row`,
    );
  }
});

Deno.test("every command spells its script's path: no shell variable outlives the call that set it", () => {
  const vars = DOC.split("\n").filter((l) => /`[A-Z]=|\$[A-Z]\b/.test(l));
  assertEquals(vars, []);
  assertStringIncludes(DOC, "bash .specnaut/scripts/backlog/set-status.sh <n> '<column>'");
  assertStringIncludes(
    DOC,
    "bash .specnaut/scripts/backlog/request.sh GET '/columns?projectKey={project}'",
  );
});

/**
 * Inside an append chain, `[ "$(bash …/secret-scan.sh …)" = CLEAN ]` exits non-zero both when the
 * scan refuses and when it never ran, and the two call for different actions: a refusal names its
 * repair, a scan that did not run stops the run. So the rule tells them apart by what the scan
 * prints, never by an exit status.
 */
Deno.test("the scan's two failures are told apart by what it prints, not by an exit status", () => {
  const s = applying();
  assertStringIncludes(
    s,
    "- **`REFUSED <class>` on the scan's stderr** names what to fix: fix it in the file, scan again",
  );
  assertStringIncludes(
    s,
    "**No `CLEAN` and no `REFUSED` line**: the scan did not run; run it once more",
  );
  assertEquals(s.match(/\*\*Exit [0-9]/g), null);
});

/**
 * A pattern is copied into a check as it is written: a code span wrapped across a line break reads
 * as one space where the line ended, or as two where the wrap left an indent, so every pattern in
 * the doc holds its code span on one line.
 */
Deno.test("every pattern in backlog.md sits on one line inside its code span", () => {
  const split = [...DOC.matchAll(/`\^[^`]*`/g)].map((m) => m[0]).filter((s) => s.includes("\n"));
  assertEquals(split, []);
});
