---
name: task
description: Carry one unit of work from the backlog to a merged branch — list, add, edit, close and groom items, open the board, then plan, implement, review and merge them, and audit the code. `/task <verb> [args]`; `/task` alone prints the overview.
argument-hint: "<list|next|add|edit|close|groom|kanban|resume|plan|implement|review|merge|audit|constitution> [args]"
when_to_use: |
  Trigger phrases that should route here:
  - backlog: "add to backlog", "what's next?", "move task X", "close task X", "groom the backlog"
  - kanban: "open the board", "show me the kanban", "where is the board?"
  - plan: "plan a feature", "spec out a feature", "I have a rough idea", "clarify requirements"
  - implement / review / merge: "implement the feature", "review the implementation", "merge the branch"
  - resume: "resume task X", "continue where we stopped", "pick up the interrupted chain"
  - audit: "audit the codebase", "security audit", "check for vulnerabilities", "audit the architecture"
  - constitution: "update the constitution", "edit project rules"
---

# Task router

Read `docs/constitution.md` before anything else: it is this project's binding rules, and no agent edits it unasked.

**Response style** — brevity, visual order, questions as selections, badge colours — follows the `response-style-contract` skill; read it, never restate it here.

**Backlog references** follow the `backlog-reference-contract` skill — read it; never restate it here.

`$ARGUMENTS` carries the user's input. Parse it as `[--manual] [--manual-merge] <verb> [rest]`:

1. **Chain mode** — `--manual` is the only chain flag: present → CHAIN_MODE = `off` (run this one
   verb alone); absent → `auto`, the default. `--manual-merge` present → this run's merge mode
   is `manual` whatever `.specnaut/workflow.yml` says (`phases/auto-chain.md` reads it). It does not
   stop the chain anywhere else. Strip both.
2. **Verb** — the first remaining token. Everything after it is the verb's argument string.
3. **Nothing left** → render the **Overview** below: it is the whole answer. Do not pick a verb yourself.

## Verbs

| Verb | Reference | One-liner |
| :--- | :--- | :--- |
| `list` _(or empty)_ | `backlog.md` | Backlog overview |
| `next` | `backlog.md` | Count work in progress, then recommend the top 3 items, with workflow advice |
| `add <title>` | `backlog.md` | Create an item |
| `edit <id>` | `backlog.md` | Change an item's title, body, status or fields |
| `close <id> [--not-planned]` | `backlog.md` | Close an item — completed, or not planned |
| `estimate <id>` | `backlog.md` | Estimate complexity |
| `status` | `backlog.md` | Dashboard summary |
| `kanban [--no-open]` | `backlog.md` | Open the configured board in the browser — read-only |
| `brief <id>` | `backlog.md` | Product-owner business brief |
| `<id>` | `backlog.md` | Show that item |
| `groom` | `groom.md` | Full grooming pass |
| `resume <id>` _(or `continue <id>`)_ | `resume.md` | Rebuild where a stopped chain stood, from git, and re-enter it |
| `plan [<id>] [--full] [brief]` | `phases/plan.md` | The feature's brief — or the full plan — its architecture and security audit, then the report. |
| `implement` | `phases/implement.md` | Build it, ordering the work itself. Ends by invoking `review`. |
| `review` | `phases/review.md` | The quality battery on a frozen tree. Its verdict is the merge request. |
| `merge` | `phases/merge.md` | Pre-merge validation; merge, push, close the item. |
| `audit [--scan\|--security\|--archi\|--perf\|--a11y\|--deps]` | `phases/audit.md` | Read-only audit of a scope; every applicable axis with no flag; `--scan` the size map alone. |
| `constitution` | `phases/constitution.md` | Amend the project's constitution, on the user's explicit request only. |

These are **contract docs, not verbs** — naming one prints the verb table, nothing more:

| Contract doc | Loaded by |
| :--- | :--- |
| `phases/plan-reentry.md` | `plan <id>`, before its step 2 |
| `phases/merge-squash.md` | `merge`, on Exit 14 — standalone |
| `phases/epic-commits.md` | `implement`, on an epic |
| `phases/epic-fixups.md` | `merge`, before an epic merge |
| `phases/merge-close.md` | `merge`, after any push |
| `phases/epic-loop.md` | `implement`, on an epic |
| `phases/auto-chain.md` | this router, when it chains |
| `phases/orphan-specs.md` | `groom`, when specs are kept locally |
| `phases/review-seats.md` | `review`, before its first seat brief |

Unknown verb → look it up first in the `specnaut` skill's **Retired addresses** table: a verb
retired from this router, or one from before it existed, is answered with where it went. Any other
unknown verb → the verb table is the answer.

## Which skill owns what

| Skill | Owns |
| :--- | :--- |
| `/task` | one unit of work — from backlog item to merged branch, audits included |
| `/specnaut` | the framework itself — its documentation, what is installed, upgrading it |
| `/release` | production — getting a built thing out the door |

## All backlog writes go through the Product Owner

The product owner proposes; the session applies its plan line by line. Every create, edit, move
and close — including the ones `plan` makes — follows `backlog.md`'s "The session protocol"
(`read-items.sh`, the dispatch, the backend's commands), its one home;
`merge`'s close after a push is the one write it names itself (`phases/merge-close.md`). The
backend's **list** and **board** commands may be run directly. The product owner
decides what its "What you decide" section lists: the session neither asks the user those calls nor
makes them (`backlog.md`, step 2).

<!-- BEGIN: backend=project -->
## The acting agent, on the Specnaut Project board

The board credits the agent that acts, by its seat: `product-owner` for a line of its plan, and for
a phase its own — `architect-expert` for `plan`, `developer` for `implement` and `merge`,
`code-reviewer` for `review`. `<key>` is `project_key` (`backlog.md`). Best-effort, all of it:
`attribute.sh` always exits 0, and an `attribute.sh: not sent` line is reported, never retried.

- **Every write.** A `backlog.md` row that writes runs after `export SPECNAUT_AGENT=<seat>`, in
  the same Bash call (a variable does not outlive it).
- **Status.** A phase acting on an item `<n>` runs `SPECNAUT_AGENT=<seat> bash
  .specnaut/scripts/backlog/attribute.sh status <key> <n> working <phase>` when it starts and with
  each commit it makes (Specnaut Project forgets a working status after 30 minutes), and the same with `idle`
  in place of `working <phase>` when it ends, however it ends.
- **Verdicts.** When `review` reports, once per seat that reported, from that seat's own last
  `REVIEW SUMMARY`: `SPECNAUT_AGENT=<seat> bash .specnaut/scripts/backlog/attribute.sh verdict
  <key> <n> <REVIEW_VERDICT> <CRITICAL_COUNT> <HIGH_COUNT> <MEDIUM_COUNT> <LOW_COUNT>`.
<!-- END: backend=project -->

<!-- BEGIN: spec-autogen=on -->
## Auto-generate a task's spec at creation (project, opt-in)

This project has `spec_autogen: true` and stores its specs on Specnaut Project. After every
item `/task add` creates, also generate its spec — read `spec-autogen.md` and follow it.
<!-- END: spec-autogen=on -->

## Routing

1. **Read** the verb's reference file from the table, with the `Read` tool.
2. **Read the project addendum** `.specnaut/addenda/task/<verb>.md` if it exists, for `plan`,
   `implement`, `review`, `merge`, `audit`, `constitution` and `groom` — the project's own
   addition to that verb. It adds to the phase at the step it names and never replaces or skips a
   bundled step: where it contradicts one, the bundled step stands and you say so. No file means no
   addendum — say nothing about it. Contract docs take none; the parent verb's addendum names their
   step.
3. **Substitute** the stripped arguments for the reference's input.
4. **Execute** the procedure end-to-end, with the addendum applied.
5. **Decide whether to chain** (below).

## A refusal names its repair

A bundled script that refuses names its repair — a `Repair:` on its error line, its usage line for
a call it could not read, or the phase line that maps its exit. Apply it and run the script again,
in the same turn. Only the same refusal
after its repair, a second time, stops the run, reported with what each attempt tried.
An exit the phase's map does not list is the script failing, not refusing: run it once more, and
the same exit again is quoted, the work that needs its answer reported as not done.

## Chain decision

After the verb completes successfully:

- `CHAIN_MODE == off` → report the outcome; nothing chains.
- The verb is not chainable → report the outcome; nothing chains. Chainable verbs: `plan`, `implement`, `review`.
- Otherwise → read `phases/auto-chain.md` and follow it.

**Re-entry needs no flag.** Whether a verb invoked directly chains is decided by the re-entry table
in `phases/auto-chain.md`, from git and the item's state.

## Overview

```
/task add → /task plan <id> → implement → review → merge
                 ▲                         │        ▲
                 │                         └────────┘
                 └── discovery (if fuzzy) → the brief (or --full)
                     → architecture + security audit OF THE PLAN
                     → the plan report (no stop)
```

**Autopilot is the default: the end of `plan` is a report, never a stop.** An open product
question is decided by its most reasonable assumption, written in the plan and the final report;
only an irreversible or destructive part (deleting data, a spend) is set aside and named, and
everything else ships. Architecture, security and performance forks are settled by the expert
seats and reported, never asked. Then it runs to a merged, **pushed** base branch and a closed
backlog item without asking.

The one stop — the review verdict as the merge request, asked once — exists only when
`.specnaut/workflow.yml` says `merge: manual`, or the run says so (`--manual-merge`, "stop before
merging"). Every other boundary is crossed by invoking the next verb yourself, in the same turn.

To run a single verb only: `/task plan --manual "Add OAuth2 login"`. To see the board itself:
`/task kanban`.
