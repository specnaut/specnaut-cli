import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, relative } from "@std/path";
import { walk } from "@std/fs";

/**
 * specnaut-cli#876 — a finding filed for one of the four reasons stops counting against `pass`.
 *
 * `phases/review.md` routes a finding by the cost of its fix: fixed in the branch, or filed for
 * one of four reasons. The verdict arithmetic ignored that: `pass` needs `HIGH_COUNT == 0`, so a
 * HIGH correctly filed still read `fail` and the chain looped on a finding it cannot fix here.
 *
 * The representation has one home, `review-findings-contract`: the severity counts are the
 * findings still open in the branch, and a filed one is counted apart, in `FILED_COUNT`, with a
 * `FILED:` line naming its reason and ticket. Every other surface carries the fields and points
 * there. No script computes a verdict — a seat and the review write it by this arithmetic — so
 * the verdict cases below hold the rule's text; `log_subagent_filed_test.ts` and
 * `status_audit_filed_test.ts` hold the scripts that record and tally the count.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const CONTRACT = "templates/core/skills/review-findings-contract/SKILL.md";
const SEATS = "templates/core/skills/task/phases/review-seats.md";
const AUDIT = "templates/core/skills/task/phases/audit.md";
const LINE = "FILED: <SEVERITY> <file>:<line> — <reason> — <ticket reference>";

const flat = (s: string) => s.replace(/\s+/g, " ").replaceAll("**", "");
const read = async (p: string) => flat(await Deno.readTextFile(`${ROOT}${p}`));

/** The contract's verdict rules: the bullets that say when a verdict is `pass` or `fail`. */
async function verdictRules(): Promise<string> {
  const text = await read(CONTRACT);
  const from = text.indexOf("`REVIEW_VERDICT: pass` only when");
  const rules = text.slice(from, text.indexOf("A seat that could not review", from));
  assert(
    from >= 0 && rules.includes("`REVIEW_VERDICT: fail` when"),
    `no verdict rules in ${CONTRACT}`,
  );
  return rules;
}

Deno.test("#876: the contract counts a filed finding apart, after the four severities", async () => {
  const raw = await Deno.readTextFile(`${ROOT}${CONTRACT}`);
  const format = raw.slice(raw.indexOf("## Format"), raw.indexOf("## Rules"));
  const at = ["LOW_COUNT: <integer>", "FILED_COUNT: <integer>", LINE, "TOP_ISSUES:"]
    .map((f) => format.indexOf(f));
  assert(at.every((i) => i >= 0), `the format lacks a field: ${JSON.stringify(at)}`);
  assertEquals([...at].sort((a, b) => a - b), at, "FILED_COUNT and FILED follow LOW_COUNT");
});

Deno.test("#876: only open findings decide the verdict; FILED_COUNT never does", async () => {
  const text = await read(CONTRACT);
  assertStringIncludes(text, "The four severity counts are the findings still open in the branch");
  assertStringIncludes(text, "They alone decide the verdict");
  const rules = await verdictRules();
  assertStringIncludes(rules, "`HIGH_COUNT > 0`");
  assert(!rules.includes("FILED"), `a filed finding moves the verdict: ${rules}`);
});

Deno.test("#876: a filed line with no reason or no ticket is refused; an unfiled HIGH stays fail", async () => {
  const text = await read(CONTRACT);
  assertStringIncludes(
    text,
    "A `FILED:` line missing its reason or its ticket reference is refused",
  );
  assertStringIncludes(text, "the finding counts open, in its severity");
  assertStringIncludes(text, "An unfiled HIGH is still `fail`");
  // The reasons themselves have one home, and the contract points at it.
  assertStringIncludes(text, "phases/review.md` § 🔒 Route by the cost of the FIX");
});

Deno.test("#876: a finding that would hurt someone counts open even when filed", async () => {
  // review.md is the home of the harm rule: harm, never the label or a ticket, decides whether a
  // finding blocks the merge. Filing it must not take it out of the counts that decide that.
  const home = await read("templates/core/skills/task/phases/review.md");
  assertStringIncludes(home, "would hurt a user, a maintainer, or the data");
  const text = await read(CONTRACT);
  const section = text.slice(
    text.indexOf("## Open findings decide"),
    text.indexOf("## `EVIDENCE`"),
  );
  assertStringIncludes(
    section,
    "A finding that would hurt a user, a maintainer or the data counts open even when filed",
  );
  assertStringIncludes(section, "never on a `FILED:` line");
  assertStringIncludes(section, "“Report harm, not labels”");
});

Deno.test("#876: the FILED line is spelled once, in the contract", async () => {
  const spelling: string[] = [];
  for await (const e of walk(`${ROOT}templates`, { includeDirs: false })) {
    if ((await Deno.readTextFile(e.path)).includes(LINE)) {
      spelling.push(relative(ROOT, e.path).replaceAll("\\", "/"));
    }
  }
  assertEquals(spelling, [CONTRACT]);
});

Deno.test("#876: the review's FILED comes from the session's list and stays out of its verdict", async () => {
  const text = await read(SEATS);
  assertStringIncludes(text, "FILED_COUNT: <integer — the entries on the session's filed list>");
  assertStringIncludes(text, "FILED: <one line per entry on the session's filed list | none>");
  assert(!text.includes("FILED_COUNT: <integer — summed"), "FILED_COUNT is summed from the seats");
  assert(!text.includes("every seat's FILED: lines"), "FILED is built from the seats' lines");
  const rule = text.slice(text.lastIndexOf("Written after the fix loop"));
  assertStringIncludes(rule, "open findings only");
  assertStringIncludes(rule, "review-findings-contract");
  // A re-dispatched seat can only move a finding it is told was filed.
  const brief = text.slice(0, text.indexOf("### Review — Phase 0"));
  assertStringIncludes(brief, "the findings already filed, each with its reason and ticket");
});

Deno.test("#876: the session owns the filed list; a seat's FILED line is checked against it", async () => {
  const text = await read(SEATS);
  assertStringIncludes(
    text,
    "the findings this review filed in Phase 3, plus those its briefs carried as already filed",
  );
  assertStringIncludes(
    text,
    "A seat's `FILED:` line is accepted only when its file:line and ticket match an entry that seat's brief carried",
  );
  assertStringIncludes(text, "counts open at its stated severity");
  assertStringIncludes(text, "`REFUSED FILED: <seat> <file>:<line>`");
  // The harm exception reaches the list itself, not only the contract.
  const list = text.slice(text.indexOf("## Which block counts"), text.indexOf("## Required seats"));
  assertStringIncludes(list, "less any that would hurt someone (`review-findings-contract`)");
  const rule = text.slice(text.lastIndexOf("Written after the fix loop"));
  assertStringIncludes(
    rule,
    "a filed one only in `FILED_COUNT`, unless it would hurt someone (`review-findings-contract`)",
  );
  const dedup = text.slice(text.indexOf("## De-duplication"), text.indexOf("## Your own checking"));
  assertStringIncludes(
    dedup,
    "An open report beats a filed one, unless the session's filed list holds that file:line",
  );
});

Deno.test("#876: an audit files nothing, so a seat's FILED line counts open", async () => {
  const text = await read(AUDIT);
  const rule = text.slice(text.indexOf("Dominance rule:"));
  assertStringIncludes(rule, "An audit files nothing: its `FILED_COUNT` is `0` and `FILED: none`");
  assertStringIncludes(rule, "any seat's `FILED:` line counts open at its stated severity");
  assertStringIncludes(rule, "`phases/review-seats.md` § Which block counts");
  assert(!rule.includes("carries every seat's lines"), "an audit takes the seats' FILED lines");
});

Deno.test("#876: the contract says where the reason ends and the ticket begins", async () => {
  const section = await read(CONTRACT);
  assertStringIncludes(section, "The reason holds no ` — `");
  assertStringIncludes(section, "the ticket reference opens the field after it");
});
