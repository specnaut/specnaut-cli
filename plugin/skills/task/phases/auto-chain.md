# Auto-chain control

What the `/task` router follows after a chainable verb (`plan`, `implement`, `review`) completes —
unless `--manual` was passed, or the re-entry table below runs the verb alone.

```
plan → implement → review → merge → push
  ▲                           ▲
  a report, never a stop      STOP (only under merge: manual)
```

## Autopilot is the default. Nothing stops it unless the run asks for the merge stop.

1. **The end of `plan` is a report, never a stop.** An open product question is decided by its
   most reasonable assumption, and an irreversible or destructive part is set aside
   (`phases/plan.md` step 7); who decides the rest is `phases/plan.md` step 6. Then `implement`.
2. **The review verdict — only under `manual`.** The merge mode is read here and nowhere else,
   the per-run instruction first: `--manual-merge`, or "stop before merging" / "do not push", means
   `manual`; "merge it" means `auto`. A dirty tree (`git -c core.fsmonitor=false -c core.hooksPath=/dev/null status
   --porcelain` prints a line) is never `auto`: say so. **The branch does not choose its own
   mode:** the mode is what this prints, `<base>` being the base:

   ```bash
   if ! base=$(git merge-base HEAD refs/remotes/origin/<base>); then echo manual
   elif ! git -c core.hooksPath=/dev/null diff --quiet --no-ext-diff --no-textconv "$base" HEAD -- .specnaut/scripts/; then echo manual
   else bash .specnaut/scripts/bash/merge-mode.sh --at "$base" --at "$(git rev-parse refs/remotes/origin/<base>)" || echo manual; fi
   ```

   A merge base that cannot be read is `manual`, and so is a branch that changes the scripts under
   `.specnaut/scripts/` — the reader is one of them. Otherwise `merge-mode.sh` reads
   `.specnaut/workflow.yml` as the base holds it, at the merge base and at origin's tip, never the
   branch's copy: either one set to `manual` is `manual`. It says why on stderr. No file or no key is
   `auto`; an unreadable value is `manual` — say so in one line. A branch that changes
   `.specnaut/workflow.yml` or `.specnaut/scripts/` names it in the final report.

   - **`auto`** — a verdict with every finding fixed or filed with its reason, and nothing left
     that would hurt a user, a maintainer or the data, invokes `merge` in the same turn. Nothing in it
     asks: what it would have shown goes into its report.
   - **`manual`** — run `phases/merge.md` step 0 first: when it asks its one question, that
     question is asked instead of "Ready to merge?", so nothing is asked twice. Otherwise ask once:
     "Ready to merge?" A yes lands it, merge and push; anything else stays on the branch.

Autopilot never presses on through a failure, and never waits on one: a finding neither fixed nor
filed with its reason, one that would still hurt a user, a maintainer or the data, or a FAIL verdict
goes back to the fix loop (`phases/review.md`), a merge that cannot fast-forward or a refused push
takes its repair from `phases/merge.md` step 4, and the chain goes on. A quota hold (a refused Skill
call) is the one clean stop outside `manual`: never routed around, the report names what remains,
and `resume.md` re-enters from git once it lifts.

## ⛔ No stop at any other boundary

After each verb, **invoke the next one yourself, in the same turn** — a one-line `✓ <verb> complete
— proceeding to <next>`, a statement, never a question. `plan` → `implement` (same turn as the plan
report) → `review` (gates green, tree frozen) → `merge` (`auto`) → push, never asked.

None of these is a reason to stop:

| The excuse | Why not |
| :--- | :--- |
| "That's a lot of tasks — confirm first?" | The size was known when the chain started. |
| "MVP only, or the whole thing?" | Build the full path; the MVP is a checkpoint inside it. |
| "This is where the real code gets written." | That is the point of the chain. |
| "The audits found a lot — re-confirm scope?" | The findings are in the approved plan. |
| "The user has been checkpointing each step." | An answer is not a request for another question. |

## The verdict summary

After `review`, present: the feature and its branch; files created and modified (count and key
paths); tests added and the full-suite status; deviations from the plan, with their reason; the
assumptions the plan took and the parts it set aside; open risks and each finding filed, with its
reason; the business outcome in one line. Under `auto` it is a statement and `merge` follows; under
`manual` it precedes the one question.

## The review loop ends

**Only what would hurt a user, a maintainer or the data if shipped buys another fix cycle**, before
the merge, under either mode, and never with a question between rounds; "nothing here would hurt
anyone" is a valid verdict. Every finding, whatever its severity word, is fixed in its own commit
before the merge or filed, as `phases/review.md` § 🔒 Route by the cost of the FIX decides.
Re-reviewing because the last review was not empty is a loop that does not terminate.

## Re-entry, without a flag

A verb invoked directly chains, or runs alone, by this table and nothing else:

| Invoked | Chains when |
|---|---|
| `plan <id>` | the item is open and `wip-audit.sh` classed it `IDLE`, `ACTIVE` or `LANDED` (`phases/plan-reentry.md`, which says whose class an epic's child takes — its own open state governs either way): an open item whose work landed has more to do. Closed or a non-zero exit runs alone; `UNPUSHED` is settled by the intake gate (below), then the item is classed again |
| `plan` with no id | always: a new feature |
| `implement` | the branch is not merged into the base branch |
| `review` | always one-shot |

Before a `plan` or `implement` row chains, HEAD's branch passes checks 2 to 6 of `resume.md` § 3,
checked when the verb completes (for `plan`, after its commit): a fresh plan branches from HEAD and
inherits whatever it carries. A failure ends the run there and names the check and the first failing
sha. Inside a running chain the next
verb is invoked without this table.

## The intake gate — no new work over an unsettled landing

`plan` (with or without an id), `implement` where it creates the branch, `merge` before its step 2
and before every run of its step 3, and every re-entry `resume.md` makes check, before anything
else, that no earlier landing is unsettled. **One that is, the agent settles in the same turn, then
goes on with what was asked** — nobody else is there to run it. Two offline reads, `<base>` being
`base-branch.sh`'s:

1. **Unpushed.** `git -c core.hooksPath=/dev/null log --format=%H
   refs/remotes/origin/<base>..refs/heads/<base>` prints nothing. A sha it prints is a landing
   that never pushed. Exactly one, whose diff only deletes the `<dir>` and `.specnaut/feature.json`
   of the base's marker, is a closeout's removal: `phases/merge-close.md` step 4's exit-7 row pushes
   it. Otherwise `bash .specnaut/scripts/bash/park-base.sh` puts the base back on origin's; its
   `PARKED` line names the branch that keeps those commits and ends with how it chose it (its exits
   are its header's). `REFUSED-LANDING` alone is a landing whose push was refused —
   `land-feature.sh` recorded it: check it out, land it from `phases/merge.md` step 3 — its rows
   apply, and its step 5 settles that item — then return to where the asked work stood. `POINTS-AT`
   and `NEW` are work no landing made: report the branch, and never land it.
2. **Closeout pending.** `git -c core.hooksPath=/dev/null show
   refs/remotes/origin/<base>:.specnaut/feature.json` fails, or its `linked_issue` is `null`, the
   item this run is about, or its parent epic. Any other number `<n>` is a closeout that has not
   finished (the closeout's last step removes the file): `phases/merge-close.md` § Re-entry finishes
   it for `<n>` — closes, moves, removes the marker, pushes. When the file reads `"delivery":
   "partial"` and `<n>` is open, its delivery continues on a later branch: nothing to settle, say so
   and go on; a closed `<n>` is § Re-entry's partial case. A value that is neither a number nor
   `null`: remove `.specnaut/feature.json` in its own commit on the base, and push it.

**A settle that fails is retried once.** Failing again, the report names the read, what was tried
and its result, and the asked work goes on where it does not depend on that item: it starts from
`refs/remotes/origin/<base>` (`git -c core.hooksPath=/dev/null switch --detach
refs/remotes/origin/<base>` before a branch is created), never from a local base that holds the
unsettled commits. A read that fails for another reason is read again once after `git -c
core.hooksPath=/dev/null fetch origin <base>`; failing again, it is a settle that failed, above,
git's exit quoted. Under
`merge --no-close`, the run after the push must find the run's own item with `"delivery":
"partial"`.

## Failure

A hard failure in `implement` or `review` is repaired and retried in the same turn, and the report
names it and each attempt — never retried silently. **Genuinely blocked is not stopped**: say in a sentence or two what is blocked, build
everything that is not, and name the rest. If context runs out mid-chain, say so; re-entry resumes
from what is on disk.
