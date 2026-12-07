#!/usr/bin/env bash
# Removes a shipped feature's spec directory, in its own commit, pushed
# (phases/merge-close.md, spec 042). Run on the base branch after the merge
# landed and the backlog item closed. Two forms:
#
#   remove-spec.sh <landed-branch> [<n>]  the directory and .specnaut/feature.json
#   remove-spec.sh --marker-only <n>      .specnaut/feature.json alone (cli#760):
#                                         its linked_issue must be <n>, else 22
#
# With <n>, the item the closeout closed, a directory no repair can ever let
# this script take - none named, missing, a link, resolving elsewhere, in no
# commit - is kept and the marker goes alone, as --marker-only <n> (exit 26):
# such a cleanup never leaves the marker the next task's intake gate reads as
# an unsettled landing (cli#867). A directory a repair can still take (a
# stale or malformed feature_directory) is a 22: removing the marker then
# would lose its cleanup for good.
#
# The directory form, below. The marker form checks the same HEAD, index,
# tracking and staged-path rules over that one path, and never touches a
# directory: one the file names is left in place, tracked. merge-close.md
# runs it for a marker that names none; the directory form takes both.
#
# Five conditions, all required, else nothing is touched (but <n>'s marker,
# above): HEAD is the base;
# `.specnaut/feature.json` names a `feature_directory`; it exists; it is in
# git history (so the removal is lossless — `git log --all -- <dir>` brings
# it back); and it is the landed feature's directory: relative, no `..`, not
# a link, resolving — every link on the path followed, `.specnaut/specs`
# itself included — directly under this repository's `.specnaut/specs/`, its
# basename the branch that landed (a stale feature.json names another).
# Nothing else may be staged, nor edited under it. Then `git rm -r` of it and
# of feature.json, a check that every staged path is one of those deletions,
# a commit, and a push with an explicit refspec and never its tags - with no
# git-lfs upload: a commit of deletions adds no pointer (lfs-push.sh). Files
# under it that git does not track (ignored ones included) are in no commit:
# they are listed, quoted, and kept — never deleted.
#
# Every skip (22) prints its reason and its repair on one line.
#
# Exit — the full table; phases/merge-close.md maps each one:
#   0  removed and pushed: nothing is left under the directory
#   2  usage
#   3  the base branch is unknown
#   7  the push was rejected (the commit stays on the local base)
#   22 skipped — the condition that failed is printed, with its repair, and
#      nothing changed
#   23 something else was staged after the check (the removal undone, the
#      rest left staged, nothing committed)
#   24 the tracked files are removed and pushed, but files git does not
#      track remain under the directory, listed and kept
#   25 a git step between the removal and its commit failed — the commit
#      itself, refused by a signing key (no hook runs): the removal undone
#      (`git restore` of this script's two paths), nothing committed
#   26 given <n>: no repair can let it take the directory (the reason is
#      printed), which stays; .specnaut/feature.json alone is removed and pushed
#
# Usage: remove-spec.sh <landed-branch> [<n>]   (the feature branch just landed)
#        remove-spec.sh --marker-only <n>
set -euo pipefail
export GIT_OPTIONAL_LOCKS=0
# Every git call runs no hook: the branch can commit a hook a hook manager runs, and
# nothing judges hooks (phases/merge.md § Steps; the same alias as land-feature.sh).
shopt -s expand_aliases
alias git='git -c core.hooksPath=/dev/null'
here=$(CDPATH="" cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# skip <reason> <repair> - nothing changed; the repair is what to do before running it again.
skip() { echo "remove-spec: skipped - $1. Repair: $2" >&2; exit 22; }

item="" landed="" dir="" kept="" why="" fix=""
number='^[1-9][0-9]{0,9}$'
if [ $# -eq 2 ] && [ "$1" = --marker-only ] && [[ $2 =~ $number ]]; then
  item=$2
elif { [ $# -eq 1 ] || { [ $# -eq 2 ] && [[ $2 =~ $number ]]; }; } && [[ $1 =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
  landed=$1 item=${2-}
else
  echo "usage: remove-spec.sh <landed-branch> [<n>] | remove-spec.sh --marker-only <n>" >&2
  exit 2
fi

# take_dir - sets $dir to the landed feature's directory when every directory
# condition holds. Else the failed condition is in $why: status 1 when a
# repair ($fix) can still make it hold, 2 when none ever can.
take_dir() {
  local d name
  fix="name the landed feature's directory as feature_directory in .specnaut/feature.json, then run this again"
  d=$(sed -n 's/.*"feature_directory"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' .specnaut/feature.json | sed -n 1p)
  [ -n "$d" ] || { why="feature.json names no feature_directory"; return 2; }
  d=${d%/}
  case $d in
    .specnaut/specs/*) ;;
    *) why="'$d' is not under .specnaut/specs/"; return 1 ;;
  esac
  name=${d#.specnaut/specs/}
  [[ $name =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || { why="'$d' is not one feature directory directly under .specnaut/specs/"; return 1; }
  if [ "$name" != "$landed" ]; then
    why="'$d' is not the spec of $landed, the branch that landed - feature.json is stale"
    fix="when '$d' is #${item:-<n>}'s spec, run this again as remove-spec.sh $name ${item:-<n>}; else $fix"
    return 1
  fi
  [ ! -L "$d" ] || { why="'$d' is a link"; return 2; }
  [ -d "$d" ] || { why="'$d' does not exist"; return 2; }
  # Compared with the physical root, not with `cd -P .specnaut/specs`: a linked
  # `.specnaut/specs` resolves both sides to the same place elsewhere.
  [ "$(cd -P "$d" && pwd)" = "$(pwd -P)/.specnaut/specs/$name" ] || { why="'$d' resolves outside .specnaut/specs/ - a link on its path"; return 2; }
  [ -n "$(git log --all --oneline -1 -- "$d")" ] || { why="'$d' is in no commit - deleting it would destroy the only copy"; return 2; }
  dir=$d
}
base=$(bash "$here/base-branch.sh") || exit 3
root=$(git rev-parse --show-toplevel)
cd "$root"
[ "$(git symbolic-ref --quiet --short HEAD || true)" = "$base" ] || skip "HEAD is not $base" "check out $base, then run this again"
[ -f .specnaut/feature.json ] || skip "no .specnaut/feature.json" "none - no marker is left to hold the next task"
id=$(sed -n 's/.*"linked_issue"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' .specnaut/feature.json | sed -n 1p)
if [ -n "$landed" ]; then
  took=0
  take_dir || took=$?
  [ "$took" != 1 ] || skip "$why" "$fix"
  if [ "$took" = 2 ]; then
    [ -n "$item" ] || skip "$why" "run this again with the closed item's number, remove-spec.sh $landed <n>: the marker goes alone"
    kept=$why
  fi
fi
if [ -z "$dir" ]; then
  [ "$id" = "$item" ] || skip "feature.json does not link #$item" "none for #$item - the marker is another item's closeout, and stays"
fi
# The paths this run removes: its pathspecs, its staged-path check and its
# undo. The marker form's is the file alone — never a directory.
paths=(.specnaut/feature.json)
[ -z "$dir" ] || paths=("$dir" .specnaut/feature.json)

# The commit takes the whole index, so it must hold the removal alone: work
# someone else staged is theirs, never swept into this commit or unstaged.
git diff --cached --quiet || skip "the index already holds staged changes" "set them aside with git stash push --staged, run this again, then git stash pop --index"
if ! git diff --quiet -- "${paths[@]}"; then
  keep="keep the edits in a stash, git stash push -- ${paths[*]}, then run this again"
  [ -z "$dir" ] || skip "'$dir' or feature.json has uncommitted changes" "$keep"
  skip "feature.json has uncommitted changes" "$keep"
fi
git ls-files --error-unmatch -- .specnaut/feature.json >/dev/null 2>&1 || skip "feature.json is not tracked" "none - a marker in no commit holds no task"
# From the removal to its commit, a failure undoes this script's own paths
# and exits by the table — never with git's code, the deletion left staged.
undo() {
  local rc=$? cmd=$BASH_COMMAND undone="the removal is undone"
  git restore --staged --worktree --source=HEAD -- "${paths[@]}" ||
    undone="the removal could not be undone - run: git -c core.hooksPath=/dev/null restore --staged --worktree --source=HEAD -- ${paths[*]}"
  echo "remove-spec: '$cmd' failed (exit $rc) — $undone, nothing committed" >&2
  exit 25
}
trap undo ERR
git rm -r --quiet -- "${paths[@]}"
# -z: a name git would quote (core.quotePath) is still compared as written.
while IFS= read -r -d '' status && IFS= read -r -d '' path; do
  ok=0
  [ "$status:$path" != D:.specnaut/feature.json ] || ok=1
  if [ -n "$dir" ]; then case $status:$path in D:"$dir"/*) ok=1 ;; esac; fi
  case $ok in
    1) ;;
    *)
      # Something staged after the check: restore this script's own paths only.
      git restore --staged --worktree --source=HEAD -- "${paths[@]}"
      echo "remove-spec: the staged change held '$path' — the removal is undone, nothing committed" >&2
      exit 23 ;;
  esac
done < <(git diff --cached --no-renames --name-status -z)
if [ -n "$dir" ]; then
  git commit --quiet -m "chore(${id:-spec}): remove the spec directory for the shipped feature"
else
  git commit --quiet -m "chore($item): remove the feature marker for the shipped item"
fi
trap - ERR
# No --exclude-standard: an ignored file is in no commit either. -z, then %q,
# so a name with a space or a newline still reads as one path.
left=""
[ -z "$dir" ] || left=$(git ls-files -o -z -- "$dir" | while IFS= read -r -d '' p; do printf '  %q\n' "$p"; done)
if ! out=$(git -c push.followTags=false push --quiet --no-follow-tags origin "refs/heads/$base:refs/heads/$base" 2>&1); then
  printf '%s\n' "$out" >&2
  echo "remove-spec: the push was rejected — the commit stays on the local $base" >&2
  [ -z "$kept" ] || echo "remove-spec: the directory stays - $kept" >&2
  [ -z "$left" ] || printf 'remove-spec: kept on disk, in no commit:\n%s\n' "$left" >&2
  exit 7
fi
if [ -n "$left" ]; then
  echo "remove-spec: $dir is out of git and pushed, but these files are in no commit and were kept on disk:" >&2
  printf '%s\n' "$left" >&2
  exit 24
fi
if [ -n "$kept" ]; then
  echo "remove-spec: removed .specnaut/feature.json alone and pushed; the directory stays - $kept" >&2
  exit 26
elif [ -n "$dir" ]; then
  echo "remove-spec: removed $dir — restore with: git log --all -- $dir"
else
  echo "remove-spec: removed .specnaut/feature.json - restore with: git log --all -- .specnaut/feature.json"
fi
