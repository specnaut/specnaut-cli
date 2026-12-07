#!/usr/bin/env bash
# The merge mode of this project — its one reader (spec 036, plan § 5, FR-002).
#
# Prints exactly `auto` or `manual` on stdout; a one-line note on stderr says
# why. The Specnaut chain (phases/auto-chain.md) applies a per-run instruction
# first and asks this script only when there is none.
#
# Reads the first top-level `merge:` line of .specnaut/workflow.yml. No file or
# no key → auto. An unrecognised value → manual: a setting that cannot be read
# resolves to the reading that asks.
#
# --at <sha> reads the file as commit <sha> holds it, not the working tree's
# (cli#860): a branch that edits it does not choose its own mode, so the chain
# passes the merge base and the base's copy decides. A <sha> that names no
# commit here is manual, said why: the copy that decides could not be read.
# --at repeats, and the strictest copy wins: one that says manual is manual,
# so a base switched to manual since the branch forked still asks.
#
# Usage: merge-mode.sh [--at <sha>]...
set -euo pipefail
export GIT_OPTIONAL_LOCKS=0
# Git Bash rewrites an argument shaped like a path list, which `<sha>:./<path>` is.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
ats=()
while [ "$#" -gt 0 ]; do
  if [ "$#" -ge 2 ] && [ "$1" = --at ] && [[ $2 =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]]; then
    ats+=("$2")
    shift 2
  else
    echo "usage: merge-mode.sh [--at <sha>]..." >&2
    exit 2
  fi
done

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
# The project this script is installed in, not the git toplevel: a project
# without its own .git inside another repository reads its own workflow.yml.
case $here in
  */.specnaut/scripts/bash) root=${here%/.specnaut/scripts/bash} ;;
  *) if ! root=$(git --no-pager -c core.fsmonitor=false rev-parse --show-toplevel 2>/dev/null); then root=$PWD; fi ;;
esac
rel=.specnaut/workflow.yml
where=$rel

# merge_key - the value of the first top-level `merge:` line on stdin.
merge_key() {
  awk '/^merge:/ { v = $0; sub(/^merge:[[:space:]]*/, "", v); sub(/[[:space:]#].*$/, "", v); print v; exit }'
}

# decide <value> - sets mode and note from one copy's `merge:` value.
decide() {
  case "$1" in
    "") mode=auto note="auto (no merge: key in $where)" ;;
    auto) mode=auto note="auto ($where)" ;;
    manual) mode=manual note="manual ($where)" ;;
    *) mode=manual note="manual (unrecognised: $1)" ;;
  esac
}

# git runs from the project's folder, never with -C: under MSYS_NO_PATHCONV, Git Bash would hand
# git.exe the POSIX spelling of $root (/c/...), a path it cannot open.
cd "$root"
g() { git --no-pager -c core.fsmonitor=false "$@"; }
mode="" note=""
if [ "${#ats[@]}" -eq 0 ]; then
  v=""
  [ ! -f "$root/$rel" ] || v=$(merge_key <"$root/$rel")
  decide "$v"
fi
for at in "${ats[@]+"${ats[@]}"}"; do
  where="$rel at ${at:0:12}"
  if ! g cat-file -e "$at^{commit}" 2>/dev/null; then
    mode=manual note="manual (unreadable: no commit ${at:0:12} here)"
    break
  fi
  v=""
  # `./` reads the path from the project's own folder, which need not be the toplevel.
  if g cat-file -e "$at:./$rel" 2>/dev/null; then
    v=$(g show "$at:./$rel" | merge_key)
  fi
  decide "$v"
  [ "$mode" = auto ] || break
done
echo "merge-mode: $note" >&2
echo "$mode"
