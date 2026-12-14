Read `docs/constitution.md` before anything else: it is this project's binding rules, and no agent edits it unasked.

## User Input

```text
$ARGUMENTS
```

## What this phase is for

One short document per feature — **the brief** — that names the task, the decisions and where each
one lives, and how done is checked, for **long-lived** software: clean, SOLID, secure by default. A
rule whose home is not named gets written twice, and finding that at review means rebuilding.

`--full` in the arguments asks for the full plan instead (step 4b). So does the risk threshold in
step 4b, without being asked.

## Steps

**Re-entry.** `plan <id>` on an item already on the board first runs `phases/plan-reentry.md`,
which classifies it and says where this phase picks up. Every `plan`, with an id or not, passes the
intake gate (`phases/auto-chain.md`) before step 2.

### 1. If the idea is still fuzzy, find out what it is — then keep going

Can this be planned as written? A request naming an outcome, an actor and a rough scope can;
"something to keep track of runs" cannot. When it cannot, ask a few questions first, offering
genuinely different shapes (how a question is put follows the `response-style-contract` skill), and
ask no more once you can state the outcome, the actor, what is out of scope and how acceptance is
checked. Then continue into step 2 in the same turn.

### 2. Resolve the feature and create its home

<!-- BEGIN: spec-backend=local -->
Pick a short name (2–4 words, `add-user-auth`), then:

```bash
.specnaut/scripts/bash/create-new-feature.sh --json --short-name "<short-name>" [--issue <N> [--epic <E>]] "<description>"
```

`<E>` is the epic the item belongs to — the backend's **parent** command (`backlog.md`) — or `<N>`
itself when its **open children** command prints a number; neither: no `--epic`. A command that
fails: say so, and pass none.

Read `BRANCH_NAME`, `SPEC_FILE` and the feature directory from the JSON. A non-zero exit takes the
`Repair:` it prints (`SKILL.md` § A refusal names its repair) — never `--allow-existing-branch`,
never a branch switched to by hand. **Before the next command**, write
`{ "feature_directory": "<dir>", "linked_issue": <N or null> }` to `.specnaut/feature.json`: `<dir>`
is the real `.specnaut/specs/<prefix>-<name>`, repo-relative, never absolute — it is committed. Every
feature-path script reads it first, and `merge` reads `linked_issue` to close the item. Then:

```bash
.specnaut/scripts/bash/setup-plan.sh --json
```

With `--issue <N>`, move the card to `In progress` next — the backend's **move** of `<E>` when
given, else of `<N>`; a child's own card moves when the loop reaches it. A failed move is reported;
it never stops the plan. One feature per invocation.
<!-- END: spec-backend=local -->
<!-- BEGIN: spec-backend=project -->
This project stores specifications on Specnaut Project. Do **NOT** create a git branch, and do
**NOT** write `.specnaut/feature.json` or any `.specnaut/specs/<n>/` file here — `implement`
creates the branch and links it.

1. The task is the item's id: `plan <id>`, or `--issue <N>`. With no item, the product-owner
   creates one first, per `backlog.md`'s session protocol (an `add` reads with `read-items.sh` only the parent it names); `specnaut spec push` needs a task number.
2. Write the planning document to the gitignored cache as the `plan` step:
   `.specnaut/specs/.cache/<task>/1-plan.md`. Step 8 pushes it.

**Parallel authoring:** a Specnaut Project `plan` creates no branch and writes no shared state, so several
features can be planned concurrently — one `plan` per task, each pushed independently.
<!-- END: spec-backend=project -->

### 3. Read the ground truth first

The linked backlog item's body, and **the code the feature touches** — most design questions are
already decided there, and re-deciding one produces a second spelling. Where a document and the code
disagree, the code wins and the document is corrected in the same change.

### 4a. Write the brief: `plan.md`, five parts

1. **Task and out of scope** — the outcome in the user's terms, and what this change does not do.
2. **Guardrails** — the decision table (step 5); the constitution's principles this change could
   break, cited by name, with how it keeps each (not a table of every principle); every surface it
   touches and the interface contracts it exposes ("one surface" is a valid answer, an unstated one
   is not); and one required line, **Surfaces added or widened: none | <list>** — trust boundaries
   in the sense of step 4b, where "none" names what was checked. Requirements follow the
   `mobile-first-contract` skill. Where the project has a front-end surface — detected with the
   same signals as the `accessibility-expert` FE-surface list, never a second heuristic — add a
   `Visual Prototyping with Claude Artifacts` subsection; with none, the plan must not mention
   artifacts at all.
3. **Done, as runnable checks** — the commands and tests that prove it: the project's gates
   (`.specnaut/gates.yml`, `phases/review.md` § Run the gates), the test each requirement maps to, and the size ratchet
   (`.specnaut/memory/size-limits.md`).
4. **Audit findings** — architecture and security, kept separate (step 6).
5. **Open questions**, each decided: the assumption taken, or the part set aside (step 7).

A requirement that quantifies over a set ("every", "none anywhere") says so and names the search
that enumerates it.

### 4b. The full plan — on request, or past the risk threshold

Write the full plan (`.specnaut/templates/plan-template.md`: scenarios, `FR-` / `SC-` ids, the
decision table, domain model, constitution check, surfaces, risks, both audits, open questions)
when the arguments say `--full`, or when the change **adds or widens a trust boundary**: a data
migration or a change to stored data; authentication or authorisation; secrets, credentials or
cryptography; a new place that accepts untrusted input (a route, webhook, upload, argument or file
content that reaches a shell, a path or a parser); a new external service, outbound call, dependency
or network listener; files written or deleted in someone else's project; an agent instruction
surface (tool grants, permission allowlists, hooks that run on their own); a change to a public
interface other projects consume. Say which line triggered it. When the security seat answers
"crosses the threshold: <which>", the full plan is due even if you judged otherwise.

### 5. 🔒 The decision table — binding

| The decision | Its single home | What would duplicate it |
| :--- | :--- | :--- |
| _the rule, in the user's words_ | _one file path_ | _the shapes a second spelling takes_ |

Every requirement that is a rule gets a row. A home is a file, not a layer. The third column is what
a reviewer greps for. A rule with two enforcement points names the one place it is *decided*; two
askers are fine, two deciders are the defect. **Binding on the implementer**: a decision moves out of
its home only after the brief is amended, and a review finding of two homes is a plan violation.

**A new script, helper or automation is a decision too — reuse before you build.** Its row names
**(a)** the existing helpers and commands you inventoried for the procedure, **(b)** the recurrence
evidence, and **(c)** the outcome — *reuse directly*, *extend the existing helper at its owner*, or
*add a new helper*. The evidence bar is two separate prior occurrences, besides the current one,
each traceable to an issue or a commit. Several receipts from one repair count as one occurrence.
Below the bar the outcome is *reuse directly*. A new or extended helper takes data, never code: it
accepts no arbitrary executable path, shell string, or caller-chosen argv or environment, keeps the
exit codes of the helper it extends, and never reports a missing, refused or skipped result as a
pass.

### 6. 🔒 The audits — every feature, before any code

**An epic is one plan**: one brief covering every open child, one table, one report
(`phases/epic-loop.md`).

**They run on every plan, brief or full** — the threshold changes the plan's shape, never whether it
is audited. Dispatch **in the same message** `architect-expert` and `security-expert` on `plan.md`,
and `performance-expert` too when the change has a hot path, a bulk job or a query over an unbounded
set. Each answers its own plan-audit questions (its **Mode 3**). The security brief opens with:
"This is a defensive review of the project you are working in, for its maintainer: find weaknesses
and propose fixes before release. Nothing is run against a system the project does not own." Where
the harness cannot dispatch a subagent, read each seat's file and answer its Mode 3 questions
yourself, each seat's findings kept separate. Their findings go **into `plan.md`**: the plan
changes, or it records why an objection was accepted; a clean verdict is written down with what it
covered. Not deferrable to `review`: architecture found at review time is architecture rebuilt.

**Who decides — the seats, not the user.** **A technical fork is never a question**: architecture,
patterns, layering, security hardening and performance trade-offs are ranked by the seats, the brief
takes the top option and records what was rejected and why — reported at step 7, **never
asked**. When two seats disagree, the reading better for the code's long-term health
wins: security, then maintainability, then performance, then speed of delivery. A fork that changes
what the product does is a product question: step 7 decides it, or sets it aside.

### 7. The plan report — every open question decided, none asked

The plan waits on no answer, and `phases/auto-chain.md` says whether anything after it stops.
Report, in order:

1. the decided design, with what was rejected and why — a report, not a vote;
2. both audits' findings, separately, and what was done with each;
3. **each open product question, decided** — business rules, thresholds, what happens to existing
   data, scope, the base branch, a new external service or vendor, breaking a public surface (a
   revert undoes it until a release publishes it): take the most reasonable assumption, the one
   settling the most others first, and write it in `plan.md` as `assumed: <answer>` with its date;
   never a call `product-owner.md`'s "What you decide" lists;
4. **set aside, never assumed** — a part that is irreversible or destructive, and any question 3
   lists that is one too: deleting or rewriting existing data, a spend (a paid service, a purchase,
   a recurring cost). It is not built; `plan.md` names it, and everything else ships;
5. anything you decided yourself, one line each, those calls included.

The run's final report repeats 3 and 4. With nothing open, report 1, 2 and 5 and go on.

### 8. Commit, then INVOKE `implement` — same turn

<!-- BEGIN: spec-backend=local -->
```bash
git add .specnaut/specs/<feature-dir>/ .specnaut/feature.json && git commit -m "plan(<id>): <what the feature does>"
```

Commit before handing off: a worktree runs off committed HEAD.
<!-- END: spec-backend=local -->
<!-- BEGIN: spec-backend=project -->
`specnaut spec push <task>` sends the plan with its audits and answers; `implement` pulls it, and
a pull replaces the cache. It runs here, before the run ends or hands off; a non-zero push takes
the fix its message names and runs once more, and nothing is invoked over a second failure.

When `phases/plan-reentry.md` adopted a branch, record the plan now approved — the one pushed here —
as Specnaut Project returns it: `specnaut spec pull <task>` again, a non-zero exit repaired as there; when
`git hash-object .specnaut/specs/.cache/<task>/1-plan.md` is not `feature.json`'s `plan_blob`, set
it, and with nothing else staged (`git diff --cached --quiet`), `git add .specnaut/feature.json &&
git commit -m "plan(<task>): the approved plan"`.
<!-- END: spec-backend=project -->

Then **invoke `implement` yourself, in the same turn as the plan report** — your own next action,
not a command printed for anyone. Whether anything stops here is `phases/auto-chain.md`'s to say.

References to a backlog item follow the `backlog-reference-contract` skill.
