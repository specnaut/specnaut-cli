import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import { flat } from "./task_docs.ts";

/**
 * A `BACKLOG PLAN` line is written by the product owner, which read issue text: every value it
 * carries is untrusted until checked. `task/backlog.md` "Applying a plan" therefore runs
 * `plan-check.sh` on the plan before any command, and every row reads a value from the line it
 * checked. These tests pin that rule, and that no row of a plan operation takes a value the
 * session would type in. What the script admits is `tests/scripts/plan_check_test.ts`'s.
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

Deno.test("applying a plan checks every value with plan-check.sh before a command reads it", () => {
  const s = applying();
  for (
    const rule of [
      "**Values are checked by a script, never by reading.**",
      "run `bash .specnaut/scripts/backlog/plan-check.sh <d>`",
      "judged the plan only when `PLAN CHECKED` is its last line",
      "Apply a line only on its `OK <k>` line, from the file it wrote, `<d>/line-<k>.json`: `<l>` below.",
      "Every row reads a plan value from `<l>` with `jq`",
      "Never correct, escape or guess a value.",
      "typed into a command only once `plan-check.sh --id` printed it back",
    ]
  ) assertStringIncludes(s, rule);
});

/** The operations a plan line applies, by the bold name in the first cell of their row. */
const PLAN_OP =
  /^\| [^|]*\*\*(create|edit|comment|move|classify|label|link|open children|close)\*\*/;

/** The rows of the three tracker backends, whose commands the session runs. */
function trackerRows(): string[] {
  return ["github", "gitlab", "project"].flatMap((b) => {
    const start = DOC.indexOf(`<!-- BEGIN: backend=${b} -->`);
    const end = DOC.indexOf(`<!-- END: backend=${b} -->`);
    assert(start >= 0 && end > start, `missing backend section: ${b}`);
    return DOC.slice(start, end).split("\n").filter((l) => PLAN_OP.test(l));
  });
}

Deno.test("no row of a plan operation takes a value the session types in: each reads it from <l>", () => {
  const rows = trackerRows();
  assertEquals(rows.length, 27, "nine plan rows in each tracker backend");
  const typed = rows.filter((l) => /<(n|column|value|axis|parent|a|f|reason|done column)>/.test(l));
  assertEquals(typed, []);
  // The GitLab create row points at its code block above, which reads <l> itself.
  assertEquals(rows.filter((l) => !l.includes("<l>")).map((l) => l.slice(0, 30)), [
    "| **create** | the command abo",
  ]);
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
  assertStringIncludes(
    DOC,
    'bash .specnaut/scripts/backlog/set-status.sh "$(jq -j .target <l>)" "$(jq -j .status <l>)"',
  );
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

Deno.test("the GitHub link row checks the sub-issue id it reads before it sends it", () => {
  assertStringIncludes(
    DOC,
    `-F sub_issue_id="$(gh api "repos/<repo>/issues/$(jq -j .target <l>)" --jq .id \\| bash .specnaut/scripts/backlog/plan-check.sh --id)"`,
  );
});

Deno.test("on Specnaut Project the columns answer is saved before the check, whatever the lines carry", () => {
  assertStringIncludes(
    applying(),
    "On Specnaut Project, first save the **columns** answer to `<d>/columns.json` (its row does).",
  );
});
