# Upgrading Specnaut

After it runs, `specnaut upgrade` shows the highlights of every release it crossed, oldest first,
each with a link to its full notes. They come from the binary itself and need no network.
`/specnaut upgrade` quotes them in its report. The sections below say what you must do by hand.

## 10.x → 11.0.0

### Specnaut Cloud is now Specnaut Project

The hosted board is renamed Specnaut Project, and the CLI follows it everywhere. The hosts
(`api.specnaut.com`, `app.specnaut.com`) are unchanged, and so is your login.

What you do by hand:

- **Replace `specnaut cloud` with `specnaut project`** in your own scripts and CI: `login`,
  `logout`, `orgs`, `board` and `token` behave as before. `specnaut cloud …` now exits non-zero with
  one line naming its replacement. `specnaut login` still works.
- **Run `specnaut upgrade` in each project.** It rewrites `backend: cloud` in
  `.specnaut/backlog-config.yml`, and `cloud` in `.specnaut/installed.lock`, to `project`, keeps
  every other byte of both files, says what it rewrote, and brings the scripts that call
  `specnaut project token`. Until you run it, the binary reads `cloud` as `project`, but the
  project's scaffolded scripts still call `specnaut cloud token` and stop there, naming
  `specnaut upgrade`.
- **Pass `project`, not `cloud`,** to `--backlog` and `--spec-backend`. `cloud` is refused with a
  message naming `project`.
- **CI variables:** set `SPECNAUT_PROJECT_TOKEN` and `SPECNAUT_PROJECT_API_URL`. The former
  `SPECNAUT_CLOUD_TOKEN` and `SPECNAUT_CLOUD_API_URL` are still read when the new ones are unset.

You are not asked to log in again: the keychain item moves to its new name (`specnaut-project`) the
first time the CLI reads it.

## 10.1.0 → 10.2.0

### Hooks let the call through when they cannot run

The generated-file and model guards now refuse only a real violation: an edit of
`.specnaut/installed.lock`, or a model override on a Specnaut agent, each with a message that says
what to do instead. When a hook cannot run (`jq` missing, a payload it cannot read, a check that
crashed, a helper file gone, or on Claude Code no `bash` the launcher may start), the call goes
ahead and one line on stderr names the cause. On Codex, a `.specnaut/hooks/` folder that no longer
matches its `SHA256SUMS` runs nothing and lets the call through, naming the first file that does not
match; `specnaut upgrade` restores it, with `--force` if you edited it.

On Codex, run `specnaut upgrade`, then trust Specnaut's hooks again in `/hooks`: every command in
`.codex/hooks.json` changed, and Codex runs none of them until you do. The upgrade replaces the old
entries in place. Claude Code needs nothing beyond `specnaut upgrade`.

### The backlog write check cleans what it used to refuse

Run `specnaut upgrade`. `secret-scan.sh`, the check every backlog write runs, no longer stops a
write for text the agent can clean: in the file it judges, it removes an HTML comment, an invisible
or control character and a CR, escapes a link-reference definition and, on GitLab, a line opening
with a slash command, names each on a `CLEANED <class>` line, then judges what it wrote and prints
`CLEAN`. A credential-like value is still refused, now as `REFUSED secret on line <n>: …` with the
repair. `--no-clean` judges without changing anything: the append rows of `backlog.md` use it, so an
issue's existing body is never rewritten. A copy of `secret-scan.sh` or `backlog.md` you customised
is not upgraded: merge the new one into it by hand.

### A size or boundary check that could not run no longer blocks the merge

Nothing to do by hand; `specnaut upgrade` brings the new phase text and scripts. When
`size-ratchet.sh` or `boundary-check.sh` cannot run — an unreadable `.specnaut/size-limits.yml` or
`.specnaut/boundaries.yml`, a helper script missing beside it — the review used to rate that a HIGH
finding and start a fix cycle with nothing to fix. Now each refusal prints a `repair:` line for its
own cause. A config repair is tried once in the work tree, the check runs again, and the file is
restored: the review commits nothing. The report lists what was tried under `NOT MEASURED`, a check
that still cannot run is never a finding, and the repair is left for after the merge. A real
violation is still a HIGH finding and is still fixed.

### A review seat that does not report no longer stops the run

Nothing to do by hand; `specnaut upgrade` brings the new phase text. A review seat that times out or
returns no report is resumed or re-dispatched once. If it still has not reported, your session
reviews that seat's part itself and labels it `session review`; the review's `SESSION_REVIEW` line
names the seat, and its verdict is `needs_followup` at best, never `pass`. The merge proceeds on the
combined findings. Before, a missing seat stopped an unattended run before the merge.

### A spec-folder script that refuses names its repair

Run `specnaut upgrade`; nothing else is needed. `create-new-feature.sh`, `check-prerequisites.sh`
and `remove-spec.sh` now print a `Repair:` with each refusal, and `/task plan`, `implement` and the
merge's closeout apply it and run the script again instead of stopping. Only the same refusal after
its repair, a second time, stops the run. `remove-spec.sh <branch> <n>` takes the closed item's
number: when no repair could ever let it remove the spec directory (missing, a link, in no commit),
it keeps it and removes `.specnaut/feature.json` alone (exit 26), so that cleanup no longer holds
the next task; a stale or malformed marker is still a skip that names its repair. A refusal line it
prints reads `remove-spec: skipped - <reason>. Repair: <what to do>`; a script of yours that matched
the old `skipped —` text needs the ASCII hyphen. On a Cloud spec backend, `implement` reads the
pulled plan and no longer runs `check-prerequisites.sh`, which always failed there.

### The plan decides its open questions instead of stopping

Run `specnaut upgrade`: it rewrites the "The Specnaut chain runs on autopilot after the plan"
section of your `AGENTS.md`, and leaves the rest of the file as you wrote it. The end of
`/task plan` is now a report, not a stop. An open product question takes the most reasonable
assumption, recorded in the plan as `assumed: <answer>` with its date and repeated in the final
report. Only an irreversible or destructive part (deleting data, a spend) is set aside: it is not
built, the report names it, and everything else ships. To review the assumptions before anything
lands, set `merge: manual` in `.specnaut/workflow.yml`, or pass `--manual-merge` for one run: the
review verdict lists them and asks once. A project addendum that told `plan` to stop and ask
(`.specnaut/addenda/task/plan.md`) now conflicts with the bundled step; delete that instruction.

### `merge: auto` asks nothing before landing

Run `specnaut upgrade`; nothing else needs a hand. Under `merge: auto`, a branch that changes agent
instruction files, the gates or `.specnaut/workflow.yml` now lands without a question, and the merge
report lists each changed file. `merge: manual` asks as before. The mode comes from the base's
`workflow.yml`, so a branch cannot change it for its own merge. If either the base the branch
started from or origin's current base says `manual`, the merge asks. A branch that changes
`.specnaut/scripts/` always asks.

### Every landing refusal comes with a repair

Run `specnaut upgrade`; nothing else needs a hand. Each refusal from `land-feature.sh` now names a
repair: the merge applies it and lands again, and it stops only when the same repair has failed
twice. Some repairs happen inside the scripts. An unsafe `PATH` entry is dropped instead of refused.
A failed fetch or upload is retried once. Commits on your local base that origin lacks are moved to
a branch (`specnaut/unpushed-<sha>`, or a branch that points at them), and are never pushed with
another branch's landing.

### An unsettled earlier landing is finished, not pointed at

Run `specnaut upgrade`; nothing else needs a hand. When new work finds an earlier landing that was
not pushed or not closed, the agent now finishes it in the same turn and then continues, instead of
telling you to run `/task resume <n>`. A landing whose push was refused is moved off the base and
landed again. Other commits found on the base are kept on a branch and reported, never landed. If
finishing fails twice, the report says so and the new work starts from origin's base. `/task resume`
is unchanged.

### An epic merge no longer stops when the branch history can't be read

Run `specnaut upgrade`; nothing else needs a hand. When `epic-status.sh` cannot find the base
(exit 3) or read the branch history (exit 15), the merge now reloads the base from origin and tries
once more. When the epic already landed (exit 16), it moves on to closing the epic instead of
stopping.

### No bundled phase leaves the agent stopped

Run `specnaut upgrade`; nothing else needs a hand. Every remaining "stop" in the bundled `/task`,
`/specnaut` and `/release` documents now names a repair, or reports what is blocked and goes on with
the rest. A dirty tree at landing is committed, a push a rule refused goes through a pull request, a
failed fold is reset and folded again, a failed close no longer halts the others, and `/task resume`
plans the next slice of an open item whose work landed. Only `merge: manual`, a quota hold and the
irreversible publish of a release still wait.

## 9.x → 10.0.0

10.0.0 keeps the Markdown Specnaut writes for your harness, `init`, `upgrade`, `scan`,
`self-update`, the Cloud client and the four backlog backends, and removes the enforcement machinery
around them. Run `specnaut upgrade` once; the sections below say what it removes and what replaces
it.

### Gates, PowerShell scripts and the merge's instruction check

Run `specnaut upgrade`. The PowerShell copies of the bundled scripts under
`.specnaut/scripts/powershell/` are gone: run the bash scripts under `.specnaut/scripts/bash/`, from
Git Bash or WSL on Windows. `upgrade` deletes the copies you never edited and lists the ones you
did, so you can delete them yourself.

The gate runner is gone: `run-gate.sh`, `gate-impact.sh` and its `_gate_*.sh` modules, the
`wip-audit.sh --gate` intake check and `phases/quality-gates.md`, `review-gates.md` and
`remote-gates.md`. `.specnaut/gates.yml` stays: the agent reads its `fast_gate` and `full_gate`
lists and runs each command itself (`phases/review.md` § Run the gates). `.specnaut/impact.json` is
no longer read, and the `toolchain:` key of `gates.yml` means nothing: delete both. The size ratchet
and the boundary check stay.

The helper-script check and the untrusted-branch review are gone from the bundled phases:
`phases/script-gate.md`, `skill-approvals.md` and `review-untrusted.md`, and the scripts
`git-read.sh`, `_git_untrusted.sh`, `_verifier.sh`, `_approvals.sh`, `_explicit_head.sh`,
`_git_manifests.sh` and `_scope_globs.sh`. Instead, the merge phase lists the agent instruction
files the branch changed (skills, agents, hooks, harness settings, `.specnaut/`, `AGENTS.md`,
`CLAUDE.md`), shows their diff and asks once before it lands, in either merge mode.
`land-feature.sh` takes no digest flags any more. `size-ratchet.sh` and `boundary-check.sh` no
longer take `--head` or `--objects`, and `collect-audit-scope.sh` no longer takes `--base`, `--head`
or `--objects`. Review a contributor's branch with your forge and your harness.

### Removed commands

- `specnaut gate` is gone and answers as an unknown command. Specnaut Cloud's remote-control gates
  went with it: the `remote:` block of a Cloud `backlog-config.yml` and `SPECNAUT_REMOTE` are no
  longer read, so delete the block if you wrote one. `specnaut cloud`, `specnaut spec` and the Cloud
  backlog backend are unchanged. A decision the agent needs from you is asked in the session.
- `specnaut review gate`, `guard`, `start`, `trust` and `end` are gone: Specnaut no longer fetches
  and reviews a branch it cannot trust. Review an outside contribution with your harness and your
  forge. `specnaut upgrade` removes `.claude/hooks/review-gate.sh` and `review-lock.sh` and their
  `settings.json` entries; a copy you changed is kept and reported.
- `specnaut sandbox probe` and `specnaut sandbox exec` are gone, with Specnaut's own sandbox
  (bubblewrap, Seatbelt, container). Gates run as plain commands; the sandbox your harness provides
  is the one that applies.
- `specnaut verify-scripts`, `record-approvals` and `record-checkout` are gone, with the instruction
  check behind them. A merge now shows the diff of any changed agent instruction file and asks once.
  `specnaut upgrade` removes `.claude/hooks/record-checkout.sh` and its `SessionStart` entry and
  reports `.specnaut/approved-skills.txt` as no longer read; delete that file yourself.

### `/ship` is `/release`, and upgrades start from 9.x

Run `specnaut upgrade`. The `/ship` skill is `/release` now: Claude Code's built-in `/ship` shadows
it. Its phases keep their names, so `/ship tag` is `/release tag` and `/ship release` is
`/release release`. `upgrade` moves `skills/ship/` to `skills/release/` and an addendum under
`.specnaut/addenda/ship/` to `.specnaut/addenda/release/`; a customised copy moves too and is named
in the report. Update any instruction of your own that tells someone to run `/ship`.

`specnaut upgrade` now upgrades from 9.0.0 or later only. A project an older release wrote is
refused before anything is written: install specnaut 9.x, run `specnaut upgrade`, then upgrade again
with 10.0.0. The migrations for older layouts are gone with it: the move of
`.specnaut/memory/constitution.md` to `docs/constitution.md` and the settings it carried, the
`.specflow/` folder rename, the moves of phases and addenda from `/specnaut` to `/task`, the warning
about a `/specnaut` router customised before that move, the notice about addenda naming the agents
7.3 retired, and the rewrite of the two hooks 7.1 registered under `.claude/hooks/`.

The binary no longer warns when it runs under its old name, `specflow`: install it as `specnaut`
(`specnaut self-update` or the installer does).

### The backlog runs from `backlog.md`

Run `specnaut upgrade`. The backlog's per-operation scripts are gone from
`.specnaut/scripts/backlog/` — `add.sh`, `edit.sh`, `move.sh`, `close.sh`, `list.sh`, `view.sh`,
`apply-plan.sh`, `cascade-check.sh`, `parent-of.sh`, `sweep-closed.sh`, `groom-columns.sh`,
`groom-verify.sh`, `detect-fields.sh`, `set-field.sh`, `ensure-labels.sh`, `kanban.sh`,
`reconcile.sh`, `close-shipped.sh` and their helpers — and so is
`.specnaut/scripts/bash/groom-rules.sh`. `upgrade` deletes the copies you never edited and lists the
ones you did, which it keeps. The `/task` skill's `backlog.md` now names the `gh`, `glab` or
`request.sh` command, or the file edit, for every operation on each of the four backends, and the
session applies the product owner's plan line by line with them. Five scripts stay: `secret-scan.sh`
(every text is a file judged before it is sent), `read-items.sh` with `_issue_text.sh` and the
backend's `item-record.sh` (tracker text reaches the product owner as data), `set-status.sh` on
GitHub (a single-select option by name) and `request.sh` on Cloud (the token never on a command
line). A script of your own that called a removed one runs the command `backlog.md` gives instead.
`create-new-feature.sh` no longer looks the epic up or moves the card: pass `--epic <id>`, and move
the card with the backend's **move**; the bundled `/task plan` does both.

### GitLab `project_id`

`project_id` in `.specnaut/backlog-config.yml` is the project's `group/project` path, never its
numeric id: `glab --repo` reads a path. A numeric id is now refused with a message; replace it with
the path the project's URL shows.

## 9.1.0 → 9.2.0

Run `specnaut upgrade`. The default size limits become file 200 / 500 lines, function 20 / 50 and
class 100 / 200. If your `.specnaut/size-limits.yml` sets no units, review and the ratchet now judge
your code by these numbers, so they may report files and functions that passed before: a file over
its target may stay but must not grow. To keep other limits, set them in that file; `class` is a new
optional unit. `specnaut scan` shows where your code stands against them.

## 9.0.0 → 9.1.0

Run `specnaut upgrade`. The approval hooks are gone: nothing waits on a typed word any more, for a
merge, a release or an edit of the constitution, the settings or the hooks. `upgrade` removes the
scripts, their registrations and the release `permissions.ask` rules it added. `merge: manual` still
asks once before a landing, and a yes is enough. On Codex, trust the hooks again with `/hooks`,
because they changed.

## Older releases

- [7.2.x → 7.3.0 through 8.0.1 → 9.0.0](docs/upgrading/7.2-to-9.0.md)
- [7.1.x → 7.2.0](docs/upgrading/7.1-to-7.2.md)
- [7.0.x → 7.1.0](docs/upgrading/7.0-to-7.1.md)
- [5.5.x → 6.0.0 and 6.x → 7.0.0](docs/upgrading/5.5-to-7.0.md)
- [5.2.x → 5.3.0](docs/upgrading/5.2-to-5.3.md)
- [5.0.x → 5.1.0](docs/upgrading/5.0-to-5.1.md)
- [4.6.x → 5.0.0](docs/upgrading/4.6-to-5.0.md)
- [4.0.x → 4.1.0 and 4.4.x → 4.5.0](docs/upgrading/4.0-to-4.5.md)
- [2.1.x → 3.0.0 and 3.2.x → 4.0.0](docs/upgrading/2.x-to-4.0.md)
- [1.x → 2.0.0 and 2.0.x → 2.1.0](docs/upgrading/1.x-to-2.1.md)
