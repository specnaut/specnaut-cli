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
  assertStringIncludes(rule, "names a configuration file, make that repair **once**");
  assertStringIncludes(rule, "never a threshold");
  assertStringIncludes(rule, "run the check again");
  assertStringIncludes(rule, "the review goes on");
  assertStringIncludes(rule, "counts in no severity");
  // The branch under review is frozen: the repair is undone and reported, never committed.
  assertStringIncludes(rule, "restore the file");
  assertStringIncludes(rule, "a review commits nothing to the branch it reviews");
  assert(!rule.includes("committed in its own commit"), "a repair merges unreviewed");
  assertStringIncludes(rule, "Any other repair (`specnaut upgrade`");
  assertStringIncludes(rule, "after the merge");
  // The report says what was tried.
  assertStringIncludes(rule, "what was tried");
  assertStringIncludes(section(s, "## The report"), "NOT MEASURED");
  // An audit touches no file: it reports, it does not repair.
  const audit = section(s, "### Audit — before the dispatch");
  assertStringIncludes(audit, "exit 2 is never repaired: an audit touches no file");
});

Deno.test("#865: a seat that does not report is reviewed by the session, and the run goes on", async () => {
  const s = await read(SEATS);
  assert(!s.includes("## A missing seat stops the run"), "the stop's heading is still there");
  assert(!s.includes("does not reach the merge prompt"), "a missing seat still stops the run");
  const rule = section(s, "## A seat that does not report is reviewed by the session");
  assertStringIncludes(rule, "`SEATS_REPORTED < SEATS_EXPECTED`");
  assertStringIncludes(rule, "one resume or re-dispatch");
  assertStringIncludes(rule, "review its part yourself");
  // Labelled as the session's own, in the human roll-up and in the aggregated block.
  assertStringIncludes(rule, "`session review`");
  assertStringIncludes(rule, "never as the seat's");
  assertStringIncludes(rule, "`<seat> (session review)`");
  assertStringIncludes(rule, "the merge proceeds on the combined findings");
  // A stand-in is not the seat: it never yields `pass`, and it is named where no cap hides it.
  assertStringIncludes(rule, "a verdict that would be `pass` is `needs_followup`");
  assertStringIncludes(rule, "the block's `SESSION_REVIEW` field");
  assertStringIncludes(section(s, "## The report"), "SESSION_REVIEW: <");
  assertStringIncludes(s, "**or `SESSION_REVIEW` is not `none`**");
  assertStringIncludes(s, "`REVIEW_VERDICT: pass` only when every required seat reported itself");
  assertStringIncludes(section(s, "## A seat that returns nothing has NOT passed"), "never `pass`");
  assertStringIncludes(section(s, "## Your own checking, and re-dispatch"), "never lifts");
  // The seat's own findings stay: the session's review adds to them.
  assertStringIncludes(rule, "joins the aggregate at its stated severity");
  // One attempt before the takeover, not two.
  const retry = section(s, "## Your own checking, and re-dispatch");
  assertStringIncludes(retry, "**once**");
  assert(!retry.includes("**narrower** brief second"), "two attempts before the takeover");

  const review = await read("templates/core/skills/task/phases/review.md");
  assertStringIncludes(
    section(review, "## An epic's children, and a missing seat"),
    "`phases/review-seats.md` § A seat that does not report is reviewed by the session",
  );
  const chain = await read("templates/core/skills/task/phases/auto-chain.md");
  assert(!chain.includes("a missing review seat"), "auto-chain.md still halts on a missing seat");
});
