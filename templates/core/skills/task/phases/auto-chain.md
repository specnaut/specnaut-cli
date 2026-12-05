# Auto-chain control

What the `/task` router follows after a chainable verb (`plan`, `implement`, `review`) completes —
unless `--manual` was passed, or the re-entry table below runs the verb alone.

```
plan → implement → review → merge → push
  ▲                           ▲
  STOP 1                      STOP 2
  (a question only the user   (only under merge: manual)
   can answer is open)
```

## Autopilot is the default. There is ONE stop, and a second only on request.

1. **The end of `plan`**, **only if something only the user can answer is open** — who decides the
   rest is `phases/plan.md` step 6. Nothing open → a report, then `implement`.
2. **The review verdict — only under `manual`.** The merge mode is read here and nowhere else,
   the per-run instruction first: `--manual-merge`, or "stop before merging" / "do not push", means
   `manual`; "merge it" means `auto`. Then run `phases/merge.md` step 0, which alone decides an
   untrusted verdict: behind the base only, it rebases and the mode is read below; any other
   untrusted reason is step 0's one question, asked instead of "Ready to merge?", so nothing is
   asked twice; anything else stops. A `NAMES_FILE` listing `.specnaut/workflow.yml` means `manual`
   and the script below does not run; so it is, and the script does not run, unless the gate
   printed both `VERDICT workflow trusted` and `VERDICT backlog-config trusted`
   (`phases/script-gate.md`): a missing line is an untrusted one. So it is, too, unless it
   printed `VERDICT instructions trusted`, or only `instructions` lines reading `behind base:
   rebase`: a missing `instructions` line is an untrusted one, and step 0 asks its one question. A dirty tree (`git -c core.fsmonitor=false -c core.hooksPath=/dev/null status
   --porcelain` prints a line) is never `auto`: say so. Otherwise:

   ```
   bash .specnaut/scripts/bash/merge-mode.sh
   ```

   It prints `auto` or `manual` and says why on stderr. No file or no key is `auto`; an unreadable
   value is `manual` — say so in one line.

   - **`auto`** — a verdict with no unresolved CRITICAL or HIGH invokes `merge` in the same turn.
   - **`manual`** — ask once: "Ready to merge?" A yes lands it, merge and push; anything else stays
     on the branch.

Autopilot still halts, and says why: an unresolved CRITICAL/HIGH, a FAIL verdict, a missing review
seat, a merge that cannot fast-forward, a refused push. Those are failures, not stops. A quota hold
(a refused Skill call) is a clean stop: report it, never route around it.

## ⛔ No stop at any other boundary

After each verb, **invoke the next one yourself, in the same turn** — a one-line `✓ <verb> complete
— proceeding to <next>`, a statement, never a question. `plan` → `implement` (same turn as the last
answer) → `review` (gates green, tree frozen) → `merge` (`auto`) → push, never asked.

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
paths); tests added and the full-suite status; deviations from the plan, with their reason; open
risks and deferred findings; the business outcome in one line. Under `auto` it is a statement and
`merge` follows; under `manual` it precedes the one question.

## The review loop ends

**Only a CRITICAL or HIGH finding buys another fix cycle**, before the merge, under either mode, and
never with a question between rounds. MEDIUM and LOW go to the backlog and the branch ships. Sort
findings by whether they **would hurt a user, a maintainer or the data if shipped**, not by the
severity word; "nothing here would hurt anyone" is a valid verdict. Re-reviewing because the last
review was not empty is a loop that does not terminate.

## Re-entry, without a flag

A verb invoked directly chains, or runs alone, by this table and nothing else:

| Invoked | Chains when |
|---|---|
| `plan <id>` | the item is open and `wip-audit.sh` classed it `IDLE`, `ACTIVE` or `LANDED` (`phases/plan-reentry.md`, which says whose class an epic's child takes — its own open state governs either way): an open item whose work landed has more to do. Closed or a non-zero exit runs alone; `UNPUSHED` is the intake gate's stop (below) |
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
else, that no earlier landing is unsettled. Two offline reads, `<base>` being `base-branch.sh`'s:

1. **Unpushed.** `git -c core.hooksPath=/dev/null log --format=%H
   refs/remotes/origin/<base>..refs/heads/<base>` prints nothing. A sha it prints is a landing
   that never pushed: stop, and `/task resume <id>` for the item that landed — its push row is the
   refused-push recovery.
2. **Closeout pending.** `git -c core.hooksPath=/dev/null show
   refs/remotes/origin/<base>:.specnaut/feature.json` fails, or its `linked_issue` is `null`, the
   item this run is about, or its parent epic. Any other number `<n>` is a closeout that has not
   finished (the closeout's last step removes the file): stop, and `/task resume <n>`; when the
   file reads `"delivery": "partial"`, `/task plan <n>` — the delivery continues. A value that is
   neither a number nor `null`: remove `.specnaut/feature.json` by hand in its own commit, and push.

Proceed only when both hold; a read that fails for another reason stops too, quoting git's exit.
Under `merge --no-close`, the run after the push must find the run's own item with `"delivery":
"partial"`.

## Failure

A hard failure in `implement` or `review`: stop, surface it, ask how to proceed; never retry
silently. **Genuinely blocked is not stopped**: say in a sentence or two what is blocked, build
everything that is not, and name the rest. If context runs out mid-chain, say so; re-entry resumes
from what is on disk.
