# Upgrading Specnaut

After it runs, `specnaut upgrade` shows the highlights of every release it crossed, oldest first,
each with a link to its full notes. They come from the binary itself and need no network.
`/specnaut upgrade` quotes them in its report. The sections below say what you must do by hand.

## 9.x → 10.0.0

### Lane B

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

### Lane A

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

### Lane D

Run `specnaut upgrade`. The `/ship` skill is `/release` now: Claude Code's built-in `/ship` shadows
it. Its phases keep their names, so `/ship tag` is `/release tag` and `/ship release` is
`/release release`. `upgrade` moves `skills/ship/` to `skills/release/` and an addendum under
`.specnaut/addenda/ship/` to `.specnaut/addenda/release/`; a customised copy moves too and is named
in the report. Update any instruction of your own that tells someone to run `/ship`.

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

## 7.1.x → 7.2.0

Run `specnaut upgrade`. On Codex, you then trust the hooks once. On Claude Code you have nothing to
do by hand.

### Rules that must hold are now hooks

Specnaut used to state these rules as instructions. They are now hooks that run before the tool
call, on Claude Code and on Codex:

- **`merge: manual` really stops.** Under `merge: manual` in `.specnaut/workflow.yml`, a merge into
  or a push of the base branch needs your go-ahead. Claude Code shows its own permission prompt.
  Codex refuses the command until your own message in that turn says to merge (`merge`,
  `/task merge`, `$specnaut-task merge`). A bare "yes" is not enough.
- **A Specnaut agent runs on the model its definition declares.** A dispatch that overrides the
  model, or on Codex the reasoning effort, is refused. Your own agents are not affected.
- **`.specnaut/installed.lock` cannot be hand-edited.** The edit is refused rather than warned
  about. Edits to `.specnaut/workflow.yml`, to `.specnaut/hooks/` and to the files that register the
  hooks ask first.
- **On Codex, publishing a release needs your go-ahead in the same turn** (`release it`,
  `$specnaut-ship release`).

The hook scripts moved from `.claude/hooks/` to `.specnaut/hooks/`, so both harnesses use one copy.
`upgrade` removes the old copies and rewrites their entries in `.claude/settings.json` in place.
Your own hooks there are left as they are. If you had edited one of the old copies, `upgrade` keeps
it and warns, but nothing runs it any more: carry your change over to `.specnaut/hooks/`, then
delete the old file (or run `upgrade --force`, which backs it up first).

### `/board` and the pipeline are now `/task`

The skills are regrouped by what you are doing:

| Before                                                                    | Now                                                                            |
| :------------------------------------------------------------------------ | :----------------------------------------------------------------------------- |
| `/board …`                                                                | `/task …` (`/board update` is `/task edit`; `/task close <id>` closes an item) |
| `/specnaut plan`, `tasks`, `implement`, `review`, `merge`, `constitution` | `/task plan`, …                                                                |
| `/code-audit`                                                             | `/task audit`                                                                  |
| `/sec-audit`, `/arch-audit`, `/perf-audit`, `/a11y-audit`, `/dep-audit`   | `/task audit --security`, `--archi`, `--perf`, `--a11y`, `--deps`              |
| `/specnaut`                                                               | the framework only: `/specnaut doc`, `/specnaut list`, `/specnaut upgrade`     |

On harnesses that prefix their skills, `specnaut-board` is now `specnaut-task`. `/specnaut plan` and
the other moved verbs print the new address and stop; there are no aliases.

`upgrade` does the move:

- **Phase documents you edited travel with you.** An edited `plan.md`, `groom.md`, … is carried to
  its new address under `task/` and stays in the `customized` bucket.
- **Addenda move too.** `.specnaut/addenda/specnaut/plan.md` becomes
  `.specnaut/addenda/task/plan.md`, for every moved verb — and an addendum still left at
  `specnaut/tag-version.md` or `release-version.md` moves to `ship/tag.md` / `ship/release.md`. If a
  file already exists at the new address, nothing moves and `upgrade` (and `check --project`) warn.
  A symbolic link is never followed: it stays where it is, with a warning.
- **Retired skills you edited are kept** (`board/SKILL.md`, `code-audit`, the `*-audit` skills) with
  a warning until `upgrade --force`, which backs them up first. Nothing reads them any more: carry a
  rule you need into an addendum under `.specnaut/addenda/task/`.
- **An edited `specnaut/SKILL.md`** is kept as it is, but it no longer routes the pipeline;
  `check --project` names it until you take the new one.
- The audit scope script moved from `.specnaut/scripts/code-audit/` to `.specnaut/scripts/audit/`.

**Update the Claude Code plugin with the binary.** An older `specnaut-plugin` still serves
`/specnaut plan`, which reads the old addenda folder.

Saved prompts, your own skills and your `AGENTS.md` prose that name `/board`, `/specnaut plan` or an
`*-audit` skill are yours to update.

### Codex: trust the hooks once

Codex runs a project's hooks only after you trust them. Open Codex in the project, run `/hooks`, and
trust Specnaut's hooks. Until you do, none of the rules above holds on Codex. `init` and `upgrade`
print this whenever a hook changed. Every release that changes a hook asks again, because each
registration carries the hash of `.specnaut/hooks/SHA256SUMS`.

If you edit a file in `.specnaut/hooks/`, Codex refuses to run any Specnaut hook until the folder
matches `SHA256SUMS` again. `specnaut upgrade --force` restores the shipped files.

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

- [5.2.x → 5.3.0](docs/upgrading/5.2-to-5.3.md)
- [5.0.x → 5.1.0](docs/upgrading/5.0-to-5.1.md)
- [4.6.x → 5.0.0](docs/upgrading/4.6-to-5.0.md)
- [4.0.x → 4.1.0 and 4.4.x → 4.5.0](docs/upgrading/4.0-to-4.5.md)
- [2.1.x → 3.0.0 and 3.2.x → 4.0.0](docs/upgrading/2.x-to-4.0.md)
- [1.x → 2.0.0 and 2.0.x → 2.1.0](docs/upgrading/1.x-to-2.1.md)
