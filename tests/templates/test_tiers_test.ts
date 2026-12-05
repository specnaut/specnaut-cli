import { assert, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";

/**
 * #658 — the bundled workflow commits once per task, so what runs at a commit
 * has to be cheap. Three moments, three contents: static checks at every
 * commit, the unit suite once when the work is done, unit plus functional /
 * end-to-end once at the merge. These assertions pin the shipped text that
 * says so, because each one is a sentence an agent obeys literally.
 */

const CORE = fromFileUrl(new URL("../../templates/core/", import.meta.url));
// LF-normalised: Windows CI checks the templates out with CRLF, and several
// assertions below match a phrase across a line break.
const read = (rel: string) => Deno.readTextFileSync(CORE + rel).replaceAll("\r\n", "\n");

/** The text between `start` and the next heading of the same or higher level. */
function section(doc: string, start: string): string {
  const at = doc.indexOf(start);
  assert(at >= 0, `section not found: ${start}`);
  const level = start.match(/^#+/)![0].length;
  const rest = doc.slice(at + start.length);
  const next = rest.search(new RegExp(`\\n#{1,${level}} `));
  return next < 0 ? rest : rest.slice(0, next);
}

/** Runner invocations a stack-agnostic surface must not hard-code. */
const RUNNERS = /deno task test|deno test\b|npm test|npx (vitest|jest)|pytest|cargo test|go test/;

Deno.test("gates.yml: fast_gate is a static pass, the suite is in full_gate", () => {
  const yml = read("specnaut/gates.yml");
  const fast = yml.slice(yml.indexOf("#   fast_gate —"), yml.indexOf("#   full_gate —"));
  assert(!/unit tests,/i.test(fast), `fast_gate comment lists unit tests:\n${fast}`);
  assertStringIncludes(fast, "Not the unit suite");
  assertStringIncludes(fast, "formatter, linter, type checker");
  const example = yml.slice(yml.indexOf("#   fast_gate:"));
  const fastEx = example.slice(0, example.indexOf("#   full_gate:"));
  const fullEx = example.slice(example.indexOf("#   full_gate:"));
  assert(!/unit|test/i.test(fastEx), `fast_gate example runs tests:\n${fastEx}`);
  assertStringIncludes(fullEx, "<your unit test command>");
  assertStringIncludes(fullEx, "<your end-to-end suite>");
  assertStringIncludes(yml, "Specnaut installs no hook");
});

Deno.test("review.md names three moments, fast is static, and the suite runs once per item", () => {
  const doc = read("skills/task/phases/review.md");
  const gates = section(doc, "## Phase 2 — Run the gates");
  assertStringIncludes(gates, "| after each epic child's commit");
  assertStringIncludes(gates, "`fast_gate`: static checks only");
  assertStringIncludes(gates, "the test command, **once per item**");
  assertStringIncludes(gates, "never per child");
  assertStringIncludes(gates, "SKIPPED (epic child — runs at the last review)");
  assertStringIncludes(gates, "never PASS");
  assertStringIncludes(gates, "Specnaut installs no git hook");
  const report = section(doc, "## Phase 4 — Final report");
  assertStringIncludes(report, "SKIPPED (epic child — runs at the last review)");
});

Deno.test("workflow-contract's VALIDATION example names no runner", () => {
  const doc = read("skills/workflow-contract/SKILL.md");
  const hit = doc.match(RUNNERS);
  assert(hit === null, `workflow-contract hard-codes a runner: ${hit?.[0]}`);
});

Deno.test("the review's test command, with fast_gate declared, is full_gate's first command", () => {
  const review = read("skills/task/phases/review.md").replace(/\s+/g, " ");
  assertStringIncludes(
    review,
    "With `fast_gate` declared, the test command is `full_gate`'s first command",
  );
  const yml = read("specnaut/gates.yml").replace(/\s+#\s*/g, " ");
  assertStringIncludes(yml, "Its FIRST command is the unit suite");
});
