---
name: review-findings-contract
description: Defines the machine-readable REVIEW SUMMARY block every expert/reviewer emits once after its prose, with severity counts and a verdict, and the read-only rule the review seats share. Preloaded, not user-invocable.
user-invocable: false
constitution-exempt: an output-format contract preloaded by reviewers that already read the constitution first
---

# review-findings-contract

This skill defines the **REVIEW SUMMARY** block. Agents that preload it
(`architect-expert`, `performance-expert`, `security-expert`,
`accessibility-expert`, `dependency-expert`, `code-reviewer`) emit exactly one
such block **after their prose** (and before the WORKFLOW STATUS block when the
agent also carries `workflow-contract`). It normalizes the review's severity
counts and verdict so `/task review` can synthesize multiple seats' findings
without re-reading each prose report; it emits the same block with the
**aggregated** counts summed across every seat (`phases/review-seats.md`). The block is additive — it appends to the prose, never
replaces it. It is also the one home of the read-only rule the seats that point
at it share (§ Read-only contract).

## Format

```text
REVIEW SUMMARY
REVIEW_SCOPE: <reviewer name or gate scope>
REVIEW_VERDICT: pass | fail | needs_followup
SEATS_EXPECTED: <integer>
SEATS_REPORTED: <integer>
EVIDENCE: <what you actually inspected — paths, comma-separated | NONE>
CRITICAL_COUNT: <integer>
HIGH_COUNT: <integer>
MEDIUM_COUNT: <integer>
LOW_COUNT: <integer>
FILED_COUNT: <integer>
FILED: <SEVERITY> <file>:<line> — <reason> — <ticket reference>
TOP_ISSUES: <one sentence, or up to 5 lines | none>
RECOMMENDATION: <one sentence — what the next actor should do>
```

## Rules

- `REVIEW_VERDICT: pass` only when `CRITICAL_COUNT == 0` **and** `HIGH_COUNT == 0`
  **and** `SEATS_REPORTED == SEATS_EXPECTED`.
- `REVIEW_VERDICT: fail` when `CRITICAL_COUNT > 0` **or** `HIGH_COUNT > 0`
  **or** `SEATS_REPORTED < SEATS_EXPECTED`.
- **A seat that could not review is not a seat that reported.** The two counts
  exist so that "nobody looked" has an arithmetic representation, instead of
  being a prose note beside an all-zero block that reads as clean. A single
  reviewer emits `1`/`1`, or `1`/`0` when it is declaring itself unable.
- `REVIEW_VERDICT: needs_followup` when what is left is Medium or Low. The
  verdict routes nothing: a finding is fixed before the merge or filed by the
  cost of its fix, never by its severity (the `task` skill's `phases/review.md`
  § 🔒 Route by the cost of the FIX). So `RECOMMENDATION` names what to fix,
  never "send them to the backlog".
- Every count is an explicit integer, including `0`.
- **Every field in the format appears inside the block.** Mentioning a field in
  prose beside the block has not emitted it — the block is the whole
  machine-readable surface, and a parenthetical after it is invisible to
  whatever parses the run. Observed: an aggregated review counting correctly, with
  `SEATS_EXPECTED` / `SEATS_REPORTED` / `EVIDENCE` in a sentence underneath.
- Verdict and counts must never contradict.

## Open findings decide; filed findings are counted apart

- **The four severity counts are the findings still open in the branch** — neither fixed in it
  nor filed. They alone decide the verdict, by the rules above.
- **A filed finding leaves its severity count**, unless it would hurt someone (below). One routed
  to a ticket for one of the four reasons in the `task` skill's `phases/review.md` § 🔒 Route by
  the cost of the FIX counts in `FILED_COUNT` instead, with one `FILED:` line: its severity, its
  location, the reason that holds in that section's words, and its ticket reference
  (`backlog-reference-contract`). The reason holds no ` — `; the ticket reference opens the field
  after it, so a linked or titled reference may carry its own.
  `FILED_COUNT` equals the number of those lines; with none, `FILED_COUNT: 0` and `FILED: none`.
- **A finding that would hurt a user, a maintainer or the data counts open even when filed**: it
  stays in its severity count, never on a `FILED:` line. Harm, not its label or its ticket, decides
  whether it blocks the merge (`phases/review.md` § 🔒 Route by the cost of the FIX, “Report harm,
  not labels”).
- **A seat files nothing.** It puts a finding on a `FILED:` line only when its brief names that
  finding's ticket and reason; everything else it found is open.
- **A `FILED:` line missing its reason or its ticket reference is refused**, and so is one whose
  reason that section does not name: the finding counts open, in its severity. An unfiled HIGH is
  still `fail`.

## `EVIDENCE` — what a clean verdict has to name

`SEATS_REPORTED` is a seat's own account of itself. Nothing in the arithmetic
above keeps a seat from emitting `1`/`1` with all-zero counts and an empty
report; it aggregates as a clean pass and the review, counting blocks, cannot
tell it from a real one.

- `EVIDENCE` names what the seat inspected. On a **clean** report — every
  severity count `0` — it MUST name at least one path from the diff under
  review. A clean verdict is a claim about specific files, so it names them.
- A clean report whose `EVIDENCE` is **absent, empty, or `NONE`** is `NOT RUN`.
  How the review counts that seat is `phases/review-seats.md`'s rule, stated
  there once. This is the one field a seat's own count does not override.
- A report **with findings** needs no `EVIDENCE` beyond the findings, which
  already name their locations. Emit the field anyway; it costs one line.

**The limit this leaves, stated so the next reader inherits it rather than
rediscovering it.** `EVIDENCE` is still written by the seat. What changes is
that the review now holds a claim it can check — the paths either are in
the diff or they are not — instead of a number nobody can check. A seat that
copies real paths out of the diff and reviews none of them still passes. This
mechanism answers *did it look at all*, never *did it look well*, and no
amount of contract text will make it answer the second.

## Read-only contract (NON-NEGOTIABLE)

Written once for every seat whose file says this section binds it; each seat
adds, under its own heading, the one sentence that is its own.

No Edit, Write, NotebookEdit or any mutating tool, and no shell: Glob and Grep find
files, Read reads them. What only a command can tell you reaches you in the brief
(`phases/review-seats.md` § A brief carries data, never content); what the brief
does not hold, downgrade to `Suspicion —` and name what would settle it.
