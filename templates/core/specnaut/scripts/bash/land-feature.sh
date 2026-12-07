#!/usr/bin/env bash
# Lands the current feature branch on the base branch — the one home of the
# mechanical merge (phases/merge.md, spec 042). The squash, or the epic's
# fixup fold, has already run: this rewrites no history.
#
# In order: HEAD is a branch other than the base, and the tree is clean;
# `origin/<base>` is fetched, origin confirms <base> is its default branch,
# and the branch contains it and holds at least one commit origin lacks; HEAD's
# git-lfs objects are pushed (lfs-push.sh); a local base holding commits origin
# lacks is put back on origin's, those commits kept on a branch (park-base.sh);
# the base is checked out and fast-forwarded to HEAD's commit; the base is pushed with an
# explicit refspec and never its tags; the merged branch is deleted with `-d`;
# HEAD is verified to be the base. No git hook runs at any step. The base is
# base-branch.sh's — local-only, so origin is asked here, on the path that
# already talks to it — never an argument. Reaching it is the instruction to
# land: it reads no mode.
#
# Prints `LANDED <base> <first>..<last> <n> commit(s)` once the push landed,
# after park-base.sh's `PARKED ...` line when it put commits aside.
#
# A repair that is mechanical and safe is applied here, never left to a stop
# (cli#861): a fetch or an ls-remote that fails is asked once more; a PATH entry
# that could supply a command from the tree is dropped (_hooks_off.sh); the
# local base's own commits are parked. phases/merge.md maps the repair of every
# exit that is left.
#
# Exit — the full table; phases/merge.md maps each one:
#   0  landed and pushed
#   2  usage, or not on a feature branch
#   3  base unknown, or origin does not confirm it: the fetch failed twice,
#      or `ls-remote --symref origin HEAD` failed twice or names anything but
#      exactly refs/heads/<base>
#   4  the tree is dirty
#   5  behind origin/<base>
#   6  the local <base> has commits origin/<base> lacks and park-base.sh could
#      not put them aside (its line names why), or the base still would not
#      fast-forward; nothing rebased, nothing pushed
#   7  the push was rejected (the merge stays on the local base; nothing is
#      retried, never forced), recorded as refs/specnaut/refused/<branch> at
#      the commit, which park-base.sh reads; a landing that pushes deletes it
#   9  HEAD is not the base afterwards
#   10 nothing to land: the branch has no commit origin/<base> lacks
#   11 landed and pushed, but the branch would not delete with -d (it stays)
#   12 an unexpected git failure before the push, named on stderr
#   13 no repository holds the working folder, or no git or bash is left on
#      the PATH once its unsafe entries are dropped (PATH REFUSED). Nothing
#      moved
#   17 HEAD's git-lfs objects could not be pushed first (lfs-push.sh: its LFS
#      line names why). Nothing moved; the git push never ran
# (8 is retired: a branch that will not delete after the push is 11, never
# read as a failed landing.)
#
# Usage: land-feature.sh
# -E: the ERR trap _hooks_off.sh sets reaches functions and command substitutions too, so a failure
# there is exit 12, never the raw code of the command that failed.
set -Eeuo pipefail
export GIT_OPTIONAL_LOCKS=0
# This script's folder, read with builtins: the PATH is judged before any command it names runs.
here=${BASH_SOURCE[0]}
# Git Bash runs a script by its Windows path too (C:\...\bash\<name>.sh): cut at the last `/` or `\`.
case $here in *[/\\]*) here=${here%[/\\]*} ;; *) here=. ;; esac
here=$(CDPATH="" cd "${here:-/}" && pwd)
# Every git call runs no hook, and an unexpected failure is exit 12: _hooks_off.sh says why.
# shellcheck source=./_hooks_off.sh
. "$here/_hooks_off.sh" land-feature
# Before the first command looked up on the PATH: `bash` below is one.
clean_unsafe_path landed

if [ $# -gt 0 ]; then
  echo "usage: land-feature.sh" >&2
  exit 2
fi
base=$(bash "$here/base-branch.sh") || exit 3
branch=$(git symbolic-ref --quiet --short HEAD) || {
  echo "land-feature: HEAD is detached — check out the feature branch" >&2
  exit 2
}
if [ "$branch" = "$base" ]; then
  echo "land-feature: already on $base — check out the feature branch" >&2
  exit 2
fi
# Captured first: a status that fails is the ERR trap's 12, never a clean tree.
dirty=$(git status --porcelain)
if [ -n "$dirty" ]; then
  git status --short >&2
  echo "land-feature: the tree is dirty — commit, or stop whoever holds it" >&2
  exit 4
fi

# Each read of origin is asked twice before it is exit 3: a dropped connection is the usual cause,
# and asking again changes nothing else.
fetched=0
for _ in 1 2; do
  if GIT_TERMINAL_PROMPT=0 git fetch --quiet origin "refs/heads/$base:refs/remotes/origin/$base"; then
    fetched=1
    break
  fi
done
if [ "$fetched" = 0 ]; then
  echo "land-feature: could not fetch $base from origin, twice - offline, or origin has no $base" >&2
  exit 3
fi
# An exact match, never a tail one: `main` must not pass for `refs/heads/team/main`.
asked=0
for _ in 1 2; do
  if answer=$(GIT_TERMINAL_PROMPT=0 git ls-remote --symref origin HEAD); then
    asked=1
    break
  fi
done
if [ "$asked" = 0 ]; then
  echo "land-feature: origin could not be asked for its default branch, twice (git ls-remote --symref origin HEAD failed)" >&2
  exit 3
fi
default=$(printf '%s\n' "$answer" | awk '$1 == "ref:" && $3 == "HEAD" { print $2; exit }')
if [ "$default" != "refs/heads/$base" ]; then
  [[ $default =~ ^refs/heads/[A-Za-z0-9._/-]+$ ]] || default="<no readable default>"
  echo "land-feature: origin's default branch is $default, not refs/heads/$base - refusing to land. Run: git -c core.hooksPath=/dev/null remote set-head origin --auto" >&2
  exit 3
fi
if ! git merge-base --is-ancestor "refs/remotes/origin/$base" HEAD; then
  echo "land-feature: $branch is behind origin/$base — rebase it, re-run the gates, then land" >&2
  exit 5
fi
count=$(git rev-list --count "refs/remotes/origin/$base..HEAD")
if [ "$count" -eq 0 ]; then
  echo "land-feature: nothing to land — $branch has no commit origin/$base lacks" >&2
  exit 10
fi
# sed, not head: head closing the pipe early would fail rev-list under pipefail.
first=$(git rev-list --reverse "refs/remotes/origin/$base..HEAD" | sed -n 1p)
last=$(git rev-parse HEAD)
land=$last
# The commit's git-lfs objects first, while nothing has moved: the push below runs no hook,
# so git-lfs's pre-push upload never does. Its 17 is its own refusal; anything else is 12.
rc=0
bash "$here/lfs-push.sh" "$last" >&2 || rc=$?
case $rc in
  0) ;;
  17) exit 17 ;;
  *)
    echo "land-feature: lfs-push.sh failed (exit $rc) - nothing was pushed" >&2
    exit 12
    ;;
esac

# The local base's own commits go aside before it moves: fast-forwarded over, they would be
# pushed with this branch; left, the fast-forward is refused. Kept on a branch, never pushed.
# A branch that already contains the local base carries them in its own range, which was judged
# with it: nothing to put aside then.
rc=0 parked="PARK none"
if ! git merge-base --is-ancestor "refs/heads/$base" HEAD 2>/dev/null; then
  parked=$(bash "$here/park-base.sh") || rc=$?
fi
case $rc in
  0) ;;
  12) exit 12 ;;
  *)
    echo "land-feature: the local $base holds commits origin/$base lacks, and park-base.sh could not put them aside (exit $rc) - nothing was pushed" >&2
    exit 6
    ;;
esac
[ "$parked" = "PARK none" ] || printf '%s\n' "$parked"

git checkout --quiet "$base"
# The commit read above, never the branch's name: a ref that moved since would land unchecked. A base that already contained it and more stays where it is: it holds
# commits origin lacks.
if ! git merge --quiet --ff-only "$land" || [ "$(git rev-parse HEAD)" != "$land" ]; then
  git checkout --quiet "$branch"
  echo "land-feature: the local $base has commits origin/$base lacks (origin/$base..$base):" >&2
  git --no-pager log --format='  %h %s' "refs/remotes/origin/$base..refs/heads/$base" >&2
  echo "land-feature: $base cannot fast-forward to $branch. Nothing was rebased or pushed - park-base.sh puts those commits aside; land again" >&2
  exit 6
fi
if ! out=$(git -c push.followTags=false push --quiet --no-follow-tags origin "refs/heads/$base:refs/heads/$base" 2>&1); then
  printf '%s\n' "$out" >&2
  # Recorded, so the intake gate tells this landing from any branch that holds the same commits
  # (park-base.sh's REFUSED-LANDING): a ref under refs/specnaut/, which no push sends.
  git update-ref "refs/specnaut/refused/$branch" "$land" ||
    echo "land-feature: could not record refs/specnaut/refused/$branch" >&2
  echo "land-feature: the push was rejected - the merge stays on the local $base - never --force; phases/merge.md maps the recovery" >&2
  exit 7
fi
# The push landed: from here on nothing reads as a failed landing.
trap - ERR
# A record of an earlier refusal of this branch's push is spent.
git update-ref -d "refs/specnaut/refused/$branch" 2>/dev/null || true
deleted=1
git branch --quiet -d "$branch" || deleted=0
now=$(git symbolic-ref --quiet --short HEAD || true)
if [ "$now" != "$base" ]; then
  echo "land-feature: HEAD is on '$now', not $base" >&2
  exit 9
fi
printf 'LANDED %s %s..%s %s commit(s)\n' "$base" "${first:0:12}" "${land:0:12}" "$count"
if [ "$deleted" = 0 ]; then
  echo "land-feature: landed and pushed, but $branch would not delete with -d — the landing stands; the branch stays" >&2
  exit 11
fi
