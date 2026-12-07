#!/usr/bin/env bash
# Puts the local base back on origin's when it holds commits origin lacks (cli#861) - the one home
# of that repair. land-feature.sh runs it before it fast-forwards the base, and the intake gate
# (phases/auto-chain.md) before new work starts: landed over, those commits would be pushed with
# another branch; built on, they would ride into new work. Nothing is lost and nothing is pushed:
# a local branch other than the base pointing at the base's tip keeps them, else a new branch,
# specnaut/unpushed-<sha12> (the full sha when that name holds another commit). A branch that only
# contains the tip is never chosen: it holds work of its own. Offline: origin/<base> is what was
# last fetched. No git hook runs (_hooks_off.sh).
#
# Prints `PARK none` when the local base holds nothing origin lacks, or there is no local base;
# else `PARKED <base> <sha12> <n> commit(s) on <branch> <class>`, <branch> the one that keeps them
# and <class> how it was chosen - the intake gate (phases/auto-chain.md) lands REFUSED-LANDING
# alone, and reports the others:
#   REFUSED-LANDING  the branch land-feature.sh fast-forwarded the base to and could not push: it
#                    recorded refs/specnaut/refused/<branch> at this tip
#   POINTS-AT        another branch pointing at the tip, with no such record
#   NEW              no branch pointed at it: specnaut/unpushed-<sha>, made here
#
# Exit:
#   0  parked, or nothing to park
#   2  usage
#   3  the base is unknown, or refs/remotes/origin/<base> is not here
#   4  HEAD is the base and the tree is dirty: uncommitted work may rest on those commits
#   6  they could not be put aside - the base is checked out in another worktree (its path
#      named on stderr), or both specnaut/unpushed- names hold other commits; the base unmoved
#   12 an unexpected git failure, named on stderr
#   13 PATH REFUSED (_hooks_off.sh)
#
# Usage: park-base.sh
set -Eeuo pipefail
export GIT_OPTIONAL_LOCKS=0
here=${BASH_SOURCE[0]}
# Git Bash runs a script by its Windows path too (C:\...\bash\<name>.sh): cut at the last `/` or `\`.
case $here in *[/\\]*) here=${here%[/\\]*} ;; *) here=. ;; esac
here=$(CDPATH="" cd "${here:-/}" && pwd)
# land-feature.sh's prologue, for its reason: every git call runs no hook, a failure is exit 12.
# shellcheck source=./_hooks_off.sh
. "$here/_hooks_off.sh" park-base
clean_unsafe_path moved

if [ $# -gt 0 ]; then
  echo "usage: park-base.sh" >&2
  exit 2
fi
base=$(bash "$here/base-branch.sh") || exit 3
origin=refs/remotes/origin/$base
if ! git rev-parse --verify --quiet "$origin^{commit}" >/dev/null; then
  echo "park-base: no $origin here - fetch it: git -c core.hooksPath=/dev/null fetch origin $base" >&2
  exit 3
fi
if ! tip=$(git rev-parse --verify --quiet "refs/heads/$base^{commit}"); then
  echo "PARK none"
  exit 0
fi
n=$(git rev-list --count "$origin..$tip")
if [ "$n" -eq 0 ]; then
  echo "PARK none"
  exit 0
fi
on=$(git symbolic-ref --quiet --short HEAD || true)
if [ "$on" = "$base" ]; then
  dirty=$(git status --porcelain)
  if [ -n "$dirty" ]; then
    echo "park-base: HEAD is $base and the tree is dirty - commit or stash that work, then run it again. Nothing moved" >&2
    exit 4
  fi
fi

# The branch that keeps them: one pointing at the tip, under a name a report can show - the one
# whose refused push was recorded first.
keeper="" class="" made=0
refs=$(git for-each-ref --points-at "$tip" --format='%(refname)' refs/heads)
while IFS= read -r ref; do
  [ -n "$ref" ] && [ "$ref" != "refs/heads/$base" ] || continue
  [[ $ref =~ ^refs/heads/[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] && [[ $ref != *..* ]] || continue
  name=${ref#refs/heads/}
  rec=$(git rev-parse --verify --quiet "refs/specnaut/refused/$name^{commit}" || true)
  if [ "$rec" = "$tip" ]; then
    keeper=$name class=REFUSED-LANDING
    break
  fi
  [ -n "$keeper" ] || keeper=$name class=POINTS-AT
done <<<"$refs"
if [ -z "$keeper" ]; then
  class=NEW
  for keeper in "specnaut/unpushed-${tip:0:12}" "specnaut/unpushed-$tip"; do
    have=$(git rev-parse --verify --quiet "refs/heads/$keeper^{commit}" || true)
    if [ -z "$have" ]; then
      git branch --quiet "$keeper" "$tip"
      made=1
      break
    fi
    [ "$have" != "$tip" ] || break
    keeper=""
  done
  if [ -z "$keeper" ]; then
    echo "park-base: specnaut/unpushed-${tip:0:12} and specnaut/unpushed-$tip both hold other commits - nothing moved" >&2
    exit 6
  fi
fi

# reset --keep on the checked-out base: its tree is clean, and the commits are on the keeper.
if [ "$on" = "$base" ]; then
  moved=$(git reset --quiet --keep "$origin" 2>&1) && ok=1 || ok=0
else
  moved=$(git branch --quiet -f "$base" "$origin" 2>&1) && ok=1 || ok=0
fi
if [ "$ok" = 0 ]; then
  printf '%s\n' "$moved" >&2
  [ "$made" = 0 ] || git branch --quiet -D "$keeper"
  # Another worktree's checkout is never touched: its path is named for the report.
  wt=$(git worktree list --porcelain 2>/dev/null |
    awk -v b="branch refs/heads/$base" '/^worktree / { w = substr($0, 10) } $0 == b { print w; exit }' || true)
  echo "park-base: $base could not be moved to $origin${wt:+ - the worktree at $wt holds it}. It is left as it is, and so is that worktree. Nothing moved" >&2
  exit 6
fi
printf 'PARKED %s %s %s commit(s) on %s %s\n' "$base" "${tip:0:12}" "$n" "$keeper" "$class"
