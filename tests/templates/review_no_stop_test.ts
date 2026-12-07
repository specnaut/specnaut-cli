import { assert, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";

/**
 * Epic specnaut-cli#858 — a check in the review never leaves the agent stopped. Each rule is
 * pinned at its one home, `phases/review-seats.md`, on the sentence that does the work, and
 * the phrasing it replaced is refused, so the old dead end cannot come back beside the new one.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const flat = (s: string) => s.replace(/\s+/g, " ");
const read = async (p: string) => flat(await Deno.readTextFile(`${ROOT}${p}`));
const SEATS = "templates/core/skills/task/phases/review-seats.md";

/** The text of the `## ` or `### ` section titled `heading`, up to the next heading. */
function section(doc: string, heading: string): string {
  const at = doc.indexOf(` ${heading} `);
  assert(at >= 0, `no section "${heading}"`);
  const next = doc.slice(at + heading.length + 2).search(/ #{2,3} /);
  return next < 0 ? doc.slice(at) : doc.slice(at, at + heading.length + 2 + next);
}

Deno.test("#864: a size or boundary check that could not run is not measured, never a finding", async () => {
  const s = await read(SEATS);
  const phase0 = section(s, "### Review — Phase 0");
  // The exit that means "could not run" is no longer rated: only a real violation is HIGH.
  assert(!phase0.includes("exit 2 (unreadable table) is a HIGH finding"), "size exit 2 rated HIGH");
  assert(
    !phase0.includes("exit 2 (the check could not run) are HIGH"),
    "boundary exit 2 rated HIGH",
  );
  assertStringIncludes(phase0, "exit 1 (a forbidden import in the domain) is a HIGH finding");
  assertStringIncludes(phase0, "§ A check that could not run");

  const rule = section(s, "### A check that could not run");
  assertStringIncludes(rule, "**not measured**");
  assertStringIncludes(rule, "the `repair:` line it printed, **once**");
  assertStringIncludes(rule, "never a threshold");
  assertStringIncludes(rule, "run it again");
  assertStringIncludes(rule, "the review goes on");
  assertStringIncludes(rule, "counts in no severity");
  // The report says what was tried.
  assertStringIncludes(rule, "what was tried");
  assertStringIncludes(section(s, "## The report"), "NOT MEASURED");
});
