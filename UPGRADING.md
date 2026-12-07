# Upgrading Specnaut

After it runs, `specnaut upgrade` shows the highlights of every release it crossed, oldest first,
each with a link to its full notes. They come from the binary itself and need no network.
`/specnaut upgrade` quotes them in its report. The sections below say what you must do by hand.

## Unreleased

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

## 10.1.0 → next release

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

## 8.0.1 → 9.0.0

Run `specnaut upgrade`. One word that used to work is now refused: `merge` no longer releases an
edit to `.claude/settings*.json`, `.specnaut/hooks/`, `.specnaut/workflow.yml` or the landing
scripts. Reply `approve the guard change` for those. On Codex, trust the hooks again with `/hooks`,
because they changed.

The guards also fire less: an unreadable line, or a command word that is only a variable, is held
only when the line names git or a listed command, and `ls`, `echo` and similar reads no longer count
as writes.

## 8.0.0 → 8.0.1

Run `specnaut upgrade` in every project: the backlog scripts reach a project only through it.
Nothing else needs a hand.

## 7.4.0 → 8.0.0

Run `specnaut upgrade`. Two Cloud inputs that used to work are now refused; if neither applies to
you, nothing else needs a hand.

### A headless token needs its deployment named

`SPECNAUT_CLOUD_TOKEN` now goes only to Specnaut Cloud itself or to the deployment named by
`SPECNAUT_CLOUD_API_URL`. If your CI or VM uses another deployment, set both variables. When the
token is refused, Specnaut warns on stderr and uses your own login for that deployment, if you have
one; otherwise the command fails as not authenticated.

### `api_url` must be the final address

No Cloud request follows a redirect any more. If your `api_url` or `--api-url` redirects, replace it
with the address it lands on. An `api_url` that is not a plain http(s) URL is reported as such, with
exit 1, instead of "not Cloud-linked".

### Also different

- The Cloud backlog scripts no longer read `~/.curlrc`: a `proxy` or `cacert` set there stops
  applying to them. The environment's proxy variables still do.
- Run `specnaut upgrade` in every project on the Cloud backend: the fixes in those scripts reach a
  project only through it.

## 7.3.1 → 7.4.0

Run `specnaut upgrade`. Codex projects gain `.specnaut/codex/session-lifecycle.md` and a pointer to
it in `AGENTS.md`. The hooks did not change, so there is nothing to trust again with `/hooks`.

## 7.3.0 → 7.3.1

Run `specnaut upgrade`. On Codex, then trust the hooks again with `/hooks`: their folder changed, so
Codex runs none of them (the merge hold, the release guard, the constitution protection) until you
do. Nothing else needs a hand.

## 7.2.x → 7.3.0

Run `specnaut upgrade`. On Codex, you then trust the hooks again. If upgrade refuses to move your
constitution, resolve it by hand as described below.

### The constitution is yours, at `docs/constitution.md`

The constitution moves out of Specnaut's tree to `docs/constitution.md`. It is a team document now:
no `init` or `upgrade` rewrites it once it exists, with or without `--force`. A new project gets a
short bootstrap with four principles (domain isolation, dependencies point inward, bounded contexts,
SOLID), each with a `Check:` line. Amend it with `/task constitution`; it is not a step you must run
before your first plan.

`upgrade`, and `init` in a project that already has one, move `.specnaut/memory/constitution.md` to
`docs/constitution.md` byte for byte. If both files exist and hold the same text, the old one is
removed. Upgrade **refuses** the move, and leaves both files as they are, when:

- both files exist and differ: merge them into `docs/constitution.md`, then delete the old one;
- the old file is a link: replace it with the file it points to, or move it yourself;
- the old file is not UTF-8: convert it, then run `upgrade` again.

`upgrade --dry-run` prints the move without making it. `upgrade` also names any default principle
your constitution lacks, and `specnaut check` and `upgrade` warn when the file is over its size
ceiling: every session loads it, so keep it short.

**If you publish `docs/` as a site**, your constitution is now published with it. Exclude
`docs/constitution.md` from the site if it must stay private.

`.specnaut/templates/constitution-template.md` is retired. Upgrade removes an untouched copy and
keeps one you edited, with a warning.

### Codex: trust the hooks again

The hooks changed, so Codex runs none of them until you trust them again: open Codex in the project,
run `/hooks`, and trust Specnaut's hooks. `upgrade` prints this note and the list of hooks.

### Fewer agents; review runs from your session

The agent roster goes from fifteen to nine. `review-coordinator`, `test-reviewer`,
`workflow-manager`, `qa-tester` and `devops-sre` are gone, and `ui-ux-designer` becomes the
`/design` skill. Review now dispatches its seats from your main session, at most four at a time.
`upgrade` names the successor of every retired agent a file of yours still mentions, and removes
nothing you wrote.

### `merge: manual` holds harder

Under `merge: manual`, a landing on the base branch now waits for the word `merge` in your own
prompt that turn: a click on a permission prompt no longer releases it, and neither does an edit to
`workflow.yml` or to the landing scripts. `land-feature.sh` and `remove-spec.sh` also hold
themselves (exit 13, naming what releases them), so a renamed copy or another spelling is held too.
After a `cd`, the hold reads the target project's mode as well as yours, and keeps the stricter one.

### Plans are briefs, and `tasks` is part of `implement`

`plan` writes a short brief by default, and `implement` derives the breakdown itself: there is no
separate `tasks` step to run. An addendum you wrote for `tasks` is carried to `implement` by
`upgrade`.

## 7.0.x → 7.1.0

Run `specnaut upgrade`. You act by hand only if you edited `.claude/CLAUDE.md`.

### One instruction file: `AGENTS.md`

`.claude/CLAUDE.md` and `.codex/AGENTS.md` are now relative symlinks to `../AGENTS.md`, so Claude
Code and Codex both load the project's root `AGENTS.md`. Where the system refuses symlinks, each is
a one-line pointer file instead (`@../AGENTS.md` on Claude Code). `init` and `upgrade` say which
form they wrote.

**If you edited `.claude/CLAUDE.md`, `upgrade` replaces it with the link** and backs your copy up to
`.claude/CLAUDE.md.specnaut.bak`. The report lists it under "replaced with a link to AGENTS.md".
Your old text is no longer loaded. Move whatever you still need into `AGENTS.md`, outside the
sections marked as owned by Specnaut. Do not copy the backup back over the link. To keep your old
file instead, list `.claude/CLAUDE.md` in `.specnaut/preserve.yml` before you upgrade.

On a clone made with `core.symlinks=false`, git checks the link out as a small text file, and
`upgrade` may show a type change there. Either form loads the same file, so you can commit whichever
git gives you.

### Codex: `goal.md` is retired, and agents are enabled

- `.codex/goal.md` is no longer shipped. Codex's `/goal <objective>` never read it. An untouched
  copy is removed. A copy you edited is kept, and the report names it.
- The `[agents]` block in `.codex/config.toml` gains `enabled = true`, so Codex can start the
  Specnaut agents by name. If you own the `[agents]` table yourself, it is left alone and the report
  lists the keys to add by hand.

## 6.x → 7.0.0

Run `specnaut upgrade`. Most projects need nothing else. You act by hand only if you edited one of
the retired files, or if your own docs or scripts invoke a retired command.

### The second, derived workflow is retired

Specnaut used to ship two workflows for the same job. 7.0.0 keeps only its own:
`plan → tasks → implement → review → merge`. These are no longer shipped:

- the skills `brainstorming`, `writing-plans`, `executing-plans`, `subagent-driven-development`,
  `requesting-code-review`, `verification-before-completion` and `using-specnaut`;
- `.specnaut/harness-tools.md`;
- the phases `/specnaut audit security|performance|accessibility|architecture|dependencies`.

`specnaut upgrade` deletes every copy you never edited and drops it from the lock. A copy you did
edit is kept and listed under "removed but customized (not touched without --force)". Delete it
yourself, or run `specnaut upgrade --force`, which moves it aside to `<file>.specnaut.bak` first.

### Audits: use the per-axis skills

`/specnaut audit <axis>` now answers with a notice instead of running. The same experts are reached
through `/sec-audit`, `/perf-audit`, `/a11y-audit`, `/arch-audit` and `/dep-audit`, or `/code-audit`
for every axis at once. These return their findings inline. `/code-audit` can still save a dated
report under `docs/specnaut/audits/`.

### Plugins inject nothing at session start

The Claude Code, Cursor and OpenCode plugins no longer inject a bootstrap skill when a session
starts. Skills and agents are still discovered from the plugin. Update the plugin the way your
harness does. On Cursor, updating also removes a session hook that ran a script by a path relative
to the working directory.

## 5.5.x → 6.0.0

Only projects installed for **Windsurf** need to act. Every other harness upgrades as usual.

### Windsurf is no longer supported

5.5.0 is the last release that installs Windsurf. From 6.0.0, `specnaut upgrade`, `diff`,
`reconcile` and `check` on a Windsurf project exit 1 with:

```
error: this project was installed for windsurf, which Specnaut no longer supports (5.5.0 was the last release to install it). Nothing was changed.
```

Nothing in the project is touched — not `.windsurf/`, not `.specnaut/installed.lock`, not your own
files. To keep using Specnaut, switch the project to a supported harness:

```bash
specnaut init --here --force --ai <claude|cursor|codex|copilot|opencode|antigravity>
```

`--force` is needed because the shared `.specnaut/` files the Windsurf install wrote are already
there. Every file it replaces is first backed up to `<file>.specnaut.bak`, so your `AGENTS.md` and
constitution edits are one copy away. `.windsurf/` is left in place; delete it when you no longer
need it.

## Older releases

- [7.1.x → 7.2.0](docs/upgrading/7.1-to-7.2.md)
- [5.2.x → 5.3.0](docs/upgrading/5.2-to-5.3.md)
- [5.0.x → 5.1.0](docs/upgrading/5.0-to-5.1.md)
- [4.6.x → 5.0.0](docs/upgrading/4.6-to-5.0.md)
- [4.0.x → 4.1.0 and 4.4.x → 4.5.0](docs/upgrading/4.0-to-4.5.md)
- [2.1.x → 3.0.0 and 3.2.x → 4.0.0](docs/upgrading/2.x-to-4.0.md)
- [1.x → 2.0.0 and 2.0.x → 2.1.0](docs/upgrading/1.x-to-2.1.md)
