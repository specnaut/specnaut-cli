import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, relative } from "@std/path";
import { walk } from "@std/fs";

/**
 * specnaut-cli#873 — a finding is routed by the cost of its fix, never by its severity word.
 *
 * The rule has one home, `phases/review.md` § 🔒 Route by the cost of the FIX: fix it in its own
 * commit, file it only for one of four reasons. Two always-loaded surfaces once contradicted it
 * ("MEDIUM and LOW go to the backlog and the branch ships"), and the always-loaded one won: every
 * review filed its MEDIUM and LOW findings and fixed none. This guard sweeps every shipped file,
 * not a list of the ones that erred, because the next spelling will not be in the file the last
 * one was.
 *
 * What it cannot see: a routing rule that names no severity word ("file the small ones", "the
 * cosmetic findings can wait") is out of a regex's reach. The patterns hold the family the chain
 * has actually written; the review seats are what catch a new phrasing with no severity word in it.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const HOME = "templates/core/skills/task/phases/review.md";
const POINTER = "Route by the cost of the FIX";

/** Wrapping and emphasis are not wording. */
const flat = (s: string) => s.replace(/\s+/g, " ").replaceAll("**", "");

const SEV = String.raw`(?:CRITICAL|HIGH|MEDIUM|LOW|Critical|High|Medium|Low)`;
/** Up to `n` characters inside one clause, none of them a negation: "a LOW is never a reason to
 * file a ticket" says the opposite of routing, and must not read as it. */
const GAP = (n: number) => String.raw`(?:(?!\b(?:never|not|nor|no)\b)[^.;:!?]){0,${n}}?`;
const SINK = String
  .raw`(?:backlog|follow-?ups?|follow-?up items?|tickets?|tracker|issues?|items?|later|tech[- ]debt)`;
/** Spelled out, capitals included, so the pattern needs no `i` flag that would also fold `SEV`. */
const SENT =
  String.raw`(?:[Ss]en(?:d|ds|t)|[Ff]il(?:e|es|ed)|[Ll]og(?:s|ged)?|[Dd]efer(?:s|red)?|` +
  String.raw`[Rr]out(?:e|es|ed)|[Mm]ov(?:e|es|ed))`;
const LEFT = String.raw`(?: findings?)? (?:remain|are left|is left)`;

/** Each spelling of "route by the severity word" the chain has used, as a family. */
const SEVERITY_ROUTING: ReadonlyArray<[label: string, pattern: RegExp]> = [
  [
    "a severity sent to the backlog",
    new RegExp(String.raw`\b${SEV}\b${GAP(60)}\b${SINK}\b`),
  ],
  [
    "a severity filed, deferred or sent on",
    new RegExp(String.raw`\b${SENT}\b${GAP(30)}\b${SEV}\b${GAP(40)}\b${SINK}\b`),
  ],
  [
    "a destination named before the severity it takes",
    new RegExp(String.raw`\b${SINK}\b${GAP(40)}\b${SEV}\b`),
  ],
  [
    "a severity deferred, filed or logged",
    new RegExp(String.raw`\b${SEV}\b${GAP(40)}\b(?:deferred|filed|logged)\b`),
  ],
  [
    "a fix cycle bought by a severity",
    new RegExp(String.raw`\bonly an? ${SEV}\b${GAP(40)}\bbuys?\b`, "i"),
  ],
  [
    "a merge gated on a severity",
    new RegExp(
      String.raw`\b${SEV}\b${GAP(40)}\b(?:merges?|merging|block(?:s|ed|ing)?)\b|` +
        String.raw`\bfix(?:es|ed)? every ${SEV}\b|\bunresolved ${SEV}\b`,
    ),
  ],
  [
    "a loop or verdict ended by the severities left",
    new RegExp(String.raw`\bonly ${SEV}(?:\s*(?:/|and|or)\s*${SEV})?${LEFT}`),
  ],
  [
    "a severity declared non-blocking",
    new RegExp(String.raw`\b${SEV}\b${GAP(20)}\bnon-blocking\b`),
  ],
];

/** The four reasons, spelled out: a file carrying both ends restates the rule. */
const FOUR_REASONS = /product decision[^]{0,300}migration|migration[^]{0,300}product decision/i;

async function shipped(): Promise<Array<[path: string, text: string]>> {
  const out: Array<[string, string]> = [];
  for await (const e of walk(`${ROOT}templates`, { includeDirs: false })) {
    // Read every file directly: a file the sweep skips is a file it cannot vouch for.
    const text = await Deno.readTextFile(e.path);
    out.push([relative(ROOT, e.path).replaceAll("\\", "/"), flat(text)]);
  }
  return out;
}

Deno.test("#873: the severity-routing patterns catch every spelling the chain has used", () => {
  for (
    const bad of [
      "MEDIUM and LOW go to the backlog and the branch ships.",
      "Only a CRITICAL or HIGH finding buys another fix cycle; the rest wait.",
      "no stop; only a CRITICAL or HIGH buys a cycle.",
      "Repeat until only MEDIUM / LOW remain OR a fix has cycled twice.",
      "`REVIEW_VERDICT: needs_followup` when only Medium/Low findings remain.",
      "Remaining findings (MEDIUM/LOW, non-blocking)",
      "RECOMMENDATION: send the MEDIUM and LOW findings to the backlog.",
      "Defer the LOW ones to the tracker and merge.",
      // cli#873's review: the merge gate and the fix loop, as auto-chain.md and workflow.yml said.
      "**`auto`** — a verdict with no unresolved CRITICAL or HIGH invokes `merge` in the same turn.",
      "an unresolved CRITICAL/HIGH or a FAIL verdict goes back to the fix loop",
      "reviews, fixes every CRITICAL or HIGH finding, merges into the base branch",
      // The destinations and tenses the first patterns missed.
      "The LOW findings were filed as tech debt.",
      "Every LOW finding was deferred.",
      "A MEDIUM can wait for later.",
      "Open an issue for each LOW finding.",
      "To the backlog we moved every LOW.",
    ]
  ) {
    assert(SEVERITY_ROUTING.some(([, p]) => p.test(bad)), `no pattern catches: ${bad}`);
  }
  // The home's own sentences say the opposite, and must not trip the guard.
  for (
    const good of [
      "This applies to a LOW as much as to a HIGH. A one-line widening is cheaper to fix than to describe, and describing it is what fills a backlog.",
      "If a finding does not deserve P1, it did not deserve a ticket; it deserved a fix.",
      "a LOW is never a reason to file a ticket",
    ]
  ) {
    for (const [label, p] of SEVERITY_ROUTING) assert(!p.test(good), `${label} flags: ${good}`);
  }
});

Deno.test("#873: no shipped file routes a finding by its severity word", async () => {
  const files = await shipped();
  assert(files.some(([p]) => p === HOME), `the sweep never reached ${HOME}`);
  const hits: string[] = [];
  for (const [path, text] of files) {
    for (const [label, pattern] of SEVERITY_ROUTING) {
      const m = text.match(pattern);
      if (m) hits.push(`${path}: ${label}: "${m[0]}"`);
    }
  }
  assertEquals(hits, [], `routing by severity word:\n${hits.join("\n")}`);
});

Deno.test("#873: the four reasons are spelled out in one home, and only there", async () => {
  const restating = (await shipped()).filter(([, t]) => FOUR_REASONS.test(t)).map(([p]) => p);
  assertEquals(restating, [HOME]);
});

Deno.test("#873: every surface that routes a finding points at the home", async () => {
  for (
    const surface of [
      "templates/core/root/AGENTS.md",
      "templates/core/skills/task/phases/auto-chain.md",
      "templates/core/skills/task/phases/implement.md",
      "templates/core/skills/task/phases/merge.md",
      "templates/core/skills/task/phases/review-seats.md",
      "templates/core/skills/review-findings-contract/SKILL.md",
      "templates/core/agents/product-owner.md",
      "templates/core/agents/developer.md",
    ]
  ) {
    const text = flat(await Deno.readTextFile(`${ROOT}${surface}`));
    assert(text.includes(POINTER), `${surface} does not point at the routing rule`);
  }
});

Deno.test("#873: the review report names the reason each filed finding could not be fixed", async () => {
  const text = flat(await Deno.readTextFile(`${ROOT}${HOME}`));
  const report = text.slice(text.indexOf("## Phase 4 — Final report"));
  assertStringIncludes(report, "Findings filed");
  assertStringIncludes(report, "which of the four reasons");
});

Deno.test("#873: harm decides only the merge and the round; cost decides fix-or-file", async () => {
  const home = flat(await Deno.readTextFile(`${ROOT}${HOME}`));
  const rule = home.slice(home.indexOf("## 🔒 Route by the cost of the FIX"));
  assertStringIncludes(
    rule,
    "Harm decides only whether a finding blocks the merge or buys another review round",
  );
  assertStringIncludes(rule, "Cost decides fix-or-file for every finding");
  assert(!home.includes("is not worth a cycle"), "the old example reads as harm deciding the fix");
  // The roll-up no longer hides the findings the fix loop owes an answer for.
  const seats = flat(
    await Deno.readTextFile(`${ROOT}templates/core/skills/task/phases/review-seats.md`),
  );
  assert(!seats.includes("list suppressed"), "the roll-up suppresses MEDIUM and LOW findings");
  assertStringIncludes(seats, "each in review.md's Fixes applied or Findings filed");
});
