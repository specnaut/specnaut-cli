# Closing and reconciling after a merge

Loaded by `phases/merge.md` at its step 5, **only when the push happened** and `--no-close` was
not passed, and by `resume.md` through **Re-entry**, below. If nothing was pushed, nothing here
runs: a repository that has not published the work cannot corroborate a board that says it is done.
No git hook runs here: every git command that writes is `git -c core.hooksPath=/dev/null <subcommand> …`
(`phases/merge.md` § Steps says why), and `remove-spec.sh` runs its own the same way.

## Order matters: close the issue first, then move the card

A card in `Done` over an **open** issue is drift; moving the card first manufactures exactly that
state. Each backend's **close** in `backlog.md` closes first and moves second.

## The procedure

Run these only while `HEAD` is the commit `LANDED` ends at, once `phases/merge.md` step 5 has
chosen this file. Re-entry differs only where it says.

1. **What shipped.** Standalone: the item `phases/merge.md` step 5 settled — the `linked_issue`
   it read and checked there, never read again from the tree (none → skip this file). Epic: the children are the `CHILD` lines, and the
   epic the `EPIC` line, that `epic-status.sh` printed at `phases/merge.md` step 1, before the landing
   — or at its re-run after a clean rebase (step 4, exit 5), whose lines replace the first. Never
   re-run it now: its range is empty after the landing. A child whose commit is not on the
   branch did not ship, and is not closed.
2. **Close each one — one order, on every backend, on the first run and on re-entry.**
   **Do not ask.** The push was the authorisation. Children first, the epic last. Yours, no
   `product-owner` dispatch: it is mechanical. For each item, with the commands of `backlog.md`'s
   backend section:
   - **Open children** first: any number printed → name them; the item stays open, and step 4
     removes nothing — its spec serves the children still to ship.
   - An item already closed: skip its close; its card still moves to `Done`.
   - Otherwise, on github and gitlab, a **comment** from a scanned file, then **close**
     `completed`:

     ```bash
     d=$(mktemp -d) && chmod 700 "$d" && printf 'Shipped in %s.\n' "<shipped>" >"$d/close.md"
     [ "$(bash .specnaut/scripts/backlog/secret-scan.sh "$d/close.md")" = CLEAN ]
     ```

     `<shipped>` is `<first>..<last>` from `land-feature.sh`'s `LANDED` line, matching
     `^[0-9a-f]{7,40}\.\.[0-9a-f]{7,40}$`; on re-entry, the `<sha>` of § Re-entry step 2, matching
     `^[0-9a-f]{40}$`. No other text reaches it. On local and Specnaut Project the close is the move to
     `Done`, so an epic's check sees the children this closeout closed.
3. **A close or a move that fails** is tried once more; failing again, the card is reported as
   drift for groom and the loop goes on with the next item — an epic whose child did not close
   stays open. The closes before it stand, and the merge has still happened: report it.
4. **Remove the spec directory, or the marker alone — once, for the whole epic too, and only after
   every close of step 2 succeeded.**
   A close that failed or was held back: remove nothing. `.specnaut/feature.json` stays
   on the base, so the item stays unsettled until the next run's intake gate settles it
   (`phases/auto-chain.md`). With a feature
   directory, the removal takes it too; without one (project), the file goes alone:
   `bash .specnaut/scripts/bash/remove-spec.sh --marker-only <n>`. Otherwise:

   ```
   bash .specnaut/scripts/bash/remove-spec.sh <branch> <n>
   ```

   `<branch>` is the feature branch `land-feature.sh` just landed — the one you merged, not one read
   back from `feature.json`; on re-entry, the last segment of § Re-entry step 2's `<dir>`. `<n>` is
   the `linked_issue` `phases/merge.md` step 5 read; on re-entry, `<id>`. What it removes,
   and when it refuses, is the script's header; this list maps every exit that header lists — an
   exit it does not list is a failure: report it verbatim. A repair below that fails a second time
   stops here, reported with both attempts (`SKILL.md` § A refusal names its repair).
   Never run it before the close succeeded: nobody authorised a removal then.
   - **0** — removed and pushed: report its line.
   - **26** — no repair could ever let it take the directory (missing, a link, in no commit), which
     stays; the marker alone is removed and pushed, so nothing holds the next task. Report why.
   - **22** — skipped, nothing changed: its line names the reason and the `Repair:`. Apply the
     repair, then run the script again; `Repair: none` means nothing of this item's is left to hold
     the next task — report it and go on.
   - **24** — the tracked files are removed and pushed; the files it lists are in no commit and were
     kept. Report them by name and never delete them: they are someone's only copy.
   - **7** — the push was rejected; the removal commit is on the local base, and `feature.json` with
     it — so never re-run the script (it would skip, 22).
     `git -c core.hooksPath=/dev/null pull --rebase --no-autostash origin <base>`, then
     `git -c core.hooksPath=/dev/null push --no-follow-tags origin refs/heads/<base>:refs/heads/<base>`;
     a conflict: `git -c core.hooksPath=/dev/null rebase --abort`, drop the removal commit —
     `git -c core.hooksPath=/dev/null reset --keep refs/remotes/origin/<base>`, the base the pull
     fetched — and run the script again.
   - **23** — something else was staged while it ran: the removal is undone, nothing committed.
     That staged work is someone else's: run the script again, and its 22 names how to set it aside.
   - **25** — the removal commit failed (signing, or another git error; hooks are off, as in
     `land-feature.sh`): the removal is undone, nothing committed. Run it again once: a signing
     agent that timed out answers the second time. Quote the failure.
   - **2 · 3** — usage: run it as written above; the base branch is unknown: apply the repair
     `base-branch.sh` printed, then run it again. Nothing changed.

## Re-entry — finishing a closeout an earlier run left

The intake gate (`phases/auto-chain.md`), and `resume.md` through it, come here when its closeout read finds the
published `.specnaut/feature.json` linking the item `<id>`: the landing pushed, and its closeout,
whose last step removes that file, did not finish.

1. **The base.** Switch to it (`git -c core.hooksPath=/dev/null checkout <base>`); when it is strictly behind
   `refs/remotes/origin/<base>`, fast-forward it there
   (`git -c core.hooksPath=/dev/null merge --ff-only refs/remotes/origin/<base>`). Run the steps there.
2. **The item, the directory and the sha.** The item is `<id>`. `<dir>` is the `feature_directory`
   of `git -c core.hooksPath=/dev/null show refs/remotes/origin/<base>:.specnaut/feature.json`,
   matching `^\.specnaut/specs/[A-Za-z0-9._-]+$` (none: the marker goes alone, step 4's
   `--marker-only`). `<sha>` is the last landing on the base that touched it: `git -c
   core.hooksPath=/dev/null log -1 --format=%H refs/remotes/origin/<base> -- <dir>` (no `<dir>`:
   `-- .specnaut/feature.json`). Anything else in the file is not read; a `<dir>` outside its
   shape, or one no landing touched, is read as none, and the report quotes it.
3. **What shipped.** An epic is an item `bash .specnaut/scripts/bash/epic-status.sh --landed
   <n>@<epoch>` (`<epoch>`, its creation time) prints a `CHILD` line for. Its children are those
   that both that call and the backend's **open children** list; any other child did not ship and
   is not closed, so the epic stays open and its spec is kept. Its exit 2 is a call to fix; 3 and
   15 are repaired as `phases/merge.md` step 1 repairs them, the base re-read from origin and the
   call run once more. Failing again, the epic is not closed and its marker stays, for the next
   run's intake gate to try again; the report quotes the exit and both tries.
4. **Steps 2 to 4, as written above.** A step that already ran answers the same way again: a
   closed issue is skipped, a removed marker is no closeout at all.

A partial delivery over a closed item (`resume.md`'s `"delivery": "partial"` row) runs 1 and 2,
then step 4 alone: nothing closes.

## The report names every item, one line each

Not a count: one line per issue closed and per card moved, each named per the
`backlog-reference-contract` skill, including every item that could not be settled and why, and the spec removal or its reason. A feature delivered across several branches passes `--no-close` on every
branch but the last.
