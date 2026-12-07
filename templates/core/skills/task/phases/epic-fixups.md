# Folding an epic's fixups — one commit per child, still

Loaded by `phases/merge.md` on the epic path, before the merge.

A child fixed after its commit is written — its fast gate failed as the loop moved on, or the full
gate failed at the end and the fault was traced to it — must fold back into **its own child's**
commit, so the default branch still reads one commit per child.

No git hook runs here: every git command that writes is `git -c core.hooksPath=/dev/null <subcommand> …` (`phases/merge.md`
§ Steps says why), and `fold-fixups.sh` runs its own the same way.

## Write the fixup so it already knows where it goes

```
git -c core.hooksPath=/dev/null commit --fixup=<sha-of-that-child's-commit>
```

The commit is titled `fixup! <that child's subject>`: attributed to the child at fault by
construction, with no id of its own (no `T<NN>`, no `(#N)`, no `Epic:` trailer), and unable to
inherit a sibling's, because its target is a sha you named. A fixup matched to a child by reading
it is a match that can be wrong.

## The fold

```
bash .specnaut/scripts/bash/fold-fixups.sh
```

It prints `PRE <sha>`, folds each fixup into the commit it names (`rebase --autosquash
--keep-base`), and runs three checks: the tree is the one recorded before the fold, the worktree is
clean, and `epic-status.sh` reads one commit per child in order with no `fixup!` left.

This table maps every exit `fold-fixups.sh`'s header lists; an exit it does not list is run once
more, then quoted (`SKILL.md` § A refusal names its repair).

| Exit | Meaning | What you do |
| :--- | :--- | :--- |
| 0 | folded | merge |
| 2 | usage, or `--verify` given a sha that is not the `PRE` the stopped fold printed | re-run `--verify` with that `PRE` sha — never `HEAD`, never another |
| 3 | the base is unknown, `epic-status.sh` could not read the branch, or the rebase failed without stopping (nothing folded, nothing recorded) | run `epic-status.sh` alone for its exit. `epic-status.sh` 16: the closeout, as `phases/merge.md` step 1 maps it. Otherwise re-read the base from origin (`git -c core.hooksPath=/dev/null fetch origin <base>`, then `git -c core.hooksPath=/dev/null remote set-head origin --auto`) and fold once more: nothing was folded or recorded; a second exit 3 stops, the report naming what was tried and its result |
| 13 | the rebase stopped on a conflict — or, on `--verify`, is still in progress — or, on a plain run, a stopped fold awaits `--verify <pre>` (it names the sha) | resolve it, `git -c core.hooksPath=/dev/null rebase --continue` (check it exits 0), then `fold-fixups.sh --verify <PRE sha>` — the checks run against the tree recorded before the fold. Never a plain re-run: only a passing `--verify` spends the record |
| 10 | the tree moved | a fold that changes the tree is a rewrite, never merged, and never retried over the moved tree: `git -c core.hooksPath=/dev/null reset --keep <PRE sha>` puts the branch back (a plain run then drops the record), and the fold runs again, each conflict resolved to what its child and its fixup wrote, nothing more. A second exit 10 keeps the branch unmerged, the report naming both folds (`phases/auto-chain.md` § Failure) |
| 11 | the worktree is not clean | untracked output belongs in the child's commit or `.gitignore`; a modified file means something still holds the tree — `phases/merge.md` step 4's exit-4 rule applies: this run's agents are closed, anyone else's change is reported and left untouched — then fold again |
| 12 | not one commit per child | a surviving `fixup!` lost its target or was written by hand; attribute it by sha |
| 14 | not an epic branch | this file does not apply |

**Do not merge past a failed fold**, and say which check failed: a history nobody can read back to
the board is the thing the epic loop exists to prevent.
