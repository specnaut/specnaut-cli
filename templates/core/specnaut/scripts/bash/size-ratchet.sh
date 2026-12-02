#!/usr/bin/env bash
# Hold every changed file to the project's file size limits.
#
#   size-ratchet.sh [--report]                  staged changes (pre-commit)
#   size-ratchet.sh --since <ref> [--report]    committed changes, <ref> → HEAD
#   size-ratchet.sh --since <ref> --head <sha> [--objects <dir>] [--report]
#                                               <ref> → <sha>, read from objects
#                                               only (_explicit_head.sh)
#
# Reads the `file` and `constitution` units and the `exempt:` globs of
# `.specnaut/size-limits.yml` through `_config.sh` beside it, and leaves out
# what `_size_exempt.sh` exempts. A unit the file does not set — every unit,
# with no file — takes the defaults of `.specnaut/memory/size-limits.md`. That
# file states the rules; this script is their deterministic half, and the one
# measurer the review phase calls.
#
# "Before" is the size at the BASE OF THE CHANGE, not at the previous commit:
#
#   - staged:  the merge base of HEAD with the default branch (HEAD itself on
#              the default branch), compared with the index — what the commit
#              will contain, not the working tree;
#   - --since: <ref>, compared with HEAD or the head; with --objects, <ref> is
#              resolved in this repository's own objects, never in that folder.
#
# That is what lets rule 3 work commit by commit: an extraction commit shrinks
# a file, and the next commit may add back up to the size the file had when the
# branch began. Measured per commit, the second one would be refused.
#
#   - over the ceiling and did not shrink   → violation
#   - over the target at the base and grew  → violation
#   - crosses the target for the first time → note (MEDIUM in a review)
#   - anything that shrinks                 → passes
#
# Exempt without asking: `.specnaut/**` and every file `.specnaut/installed.lock`
# lists — Specnaut's own artefacts, which `specnaut upgrade` rewrites — plus
# binary files, the config's `exempt:` globs and generated code. Only generated
# code is named, as `generated:` (`_size_exempt.sh` says what counts); the rest
# is left out unnamed. Every line names a path through `c_quoted`, C-quoted
# as git quotes it, never raw. One file is the exception: `docs/constitution.md`, loaded into every session, is held to the
# `constitution` unit whenever it changes. No exemption reaches it; a project
# that wants no limit sets its `target` and `ceiling` to `none`.
#
# `--report` also prints every checked file, `path: before → after`.
#
# Run it by hand, from any pre-commit runner, or from the quality gates. It
# installs nothing: Specnaut never writes a git hook into a project.
#
# Exit codes:
#   0   every changed file is within its limits (or nothing changed)
#   1   at least one violation — each printed as
#       `path: before → after (target T, ceiling C)`
#   2   `.specnaut/size-limits.yml` cannot be read (see `_config.sh` for the
#       grammar). An unreadable config never passes silently, and never falls
#       back to the defaults.
#   3   not inside a git work tree, a bad <ref>, a missing `_config.sh`, or a
#       usage error
set -uo pipefail

# Sourced before the `cd` below: the script's own directory may be relative.
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=SCRIPTDIR/_config.sh disable=SC1091
{ . "$here/_config.sh" && . "$here/_c_quoted.sh" && . "$here/_explicit_head.sh" &&
  . "$here/_size_ratchet_args.sh" && . "$here/_size_exempt.sh"; } || {
  printf '%s\n' "size-ratchet: _config.sh, _c_quoted.sh, _explicit_head.sh, _size_ratchet_args.sh or _size_exempt.sh is missing beside the script" >&2
  exit 3
}
git() { explicit_head_git "$@"; } # every git call below: an --objects folder, read safely
size_ratchet_options "$@"

REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  printf '%s\n' "size-ratchet: not inside a git work tree" >&2
  exit 3
}
cd -- "$REPO_ROOT" || exit 3
explicit_head_from_options git || { printf '%s\n' "size-ratchet: --head: $EXPLICIT_REFUSAL" >&2; exit 3; }
size_ratchet_since_id # before explicit_head_env: from this repository's own objects
explicit_head_env
CONSTITUTION="$CONFIG_CONSTITUTION"
LOCK=".specnaut/installed.lock"

# The limits, defaults filled in: `<unit> <target> <ceiling> <source>` and
# `exempt <glob>` lines. Captured before it is split, so its exit 2 is seen.
limits="$(config_size_limits "$CONFIG_SIZE_LIMITS")" || {
  printf '%s\n' "size-ratchet: $CONFIG_SIZE_LIMITS: $limits" >&2
  exit 2
}
while read -r unit rest; do
  case "$unit" in
    file) read -r target ceiling source_label <<<"$rest" ;;
    constitution) read -r c_target c_ceiling c_source <<<"$rest" ;;
  esac
done <<<"$limits"

size_exempt_init "$limits" "$LOCK" # Specnaut's own files and the `exempt:` globs

count_at() { # <rev-spec> → line count, 0 when the blob does not exist
  git show "$1" 2>/dev/null | wc -l | tr -d ' '
}

default_branch_base() {
  local branch
  for branch in $(git symbolic-ref -q --short refs/remotes/origin/HEAD 2>/dev/null) main master; do
    if git rev-parse --verify -q "$branch^{commit}" >/dev/null; then
      git merge-base HEAD "$branch" 2>/dev/null && return 0
    fi
  done
  return 1
}

# --- walk the changed files ---------------------------------------------------
# `:0:` is the index entry; a bare `:` would read a name like `1:x` as stage 1.
if [ -n "$SINCE" ]; then
  tip="${EXPLICIT_HEAD:-HEAD}"
  base="$SINCE_ID" head_prefix="$tip:" diff_args=("$SINCE_ID" "$tip")
  scope="changed since $SINCE${EXPLICIT_HEAD:+ up to $EXPLICIT_HEAD}"
elif git rev-parse --verify -q HEAD >/dev/null; then
  base="$(default_branch_base || git rev-parse HEAD)"
  head_prefix=":0:" diff_args=(--cached "$base") scope="staged"
else
  base="" head_prefix=":0:" diff_args=(--cached) scope="staged"
fi

# The change list, NUL-delimited: `<status>\0<path>\0`, or
# `<status>\0<old>\0<new>\0` for a rename or copy. Without `-z` git C-quotes a
# name holding a non-ASCII byte, `"`, `\`, a tab or a newline, and the quoted
# string names no blob — the file measured `0 → 0` and passed at any size
# (cli#705). Every path below is the byte-exact name git stores.
changes() {
  git diff -z "${diff_args[@]}" --name-status -M --diff-filter=ACMR
}

checked=0
constitution_over=0
violations=()
notes=()
while IFS= read -r -d '' status; do
  [ -n "$status" ] || continue
  IFS= read -r -d '' old || break
  case "$status" in
    R* | C*) IFS= read -r -d '' path || break ;;
    *) path="$old" ;;
  esac
  if [ "$path" = "$CONSTITUTION" ]; then
    t="$c_target" c="$c_ceiling" label=" (unit constitution, source: $c_source)"
  else
    size_exempt "$path" && continue
    size_generated_by_path "$status" "$old" "$path" && continue
    t="$target" c="$ceiling" label=""
  fi
  # A literal pathspec: as a glob, `*.ts` also matches whichever file sorts first.
  numstat="$(git --literal-pathspecs diff "${diff_args[@]}" --numstat -- "$path" | head -n 1)"
  case "$numstat" in -$'\t'-*) continue ;; esac
  [ "$path" != "$CONSTITUTION" ] &&
    size_generated_by_marker "$status" "$old" "$path" "$head_prefix" "$base" && continue

  if [ -n "$base" ]; then before="$(count_at "$base:$old")"; else before=0; fi
  after="$(count_at "$head_prefix$path")"
  checked=$((checked + 1))
  shown="$(c_quoted "$path")"
  line="$shown: $before → $after (target $t, ceiling $c)$label"
  [ "$REPORT" = 1 ] && printf '%s\n' "  $shown: $before → $after"

  verdict=""
  if [ "$c" != "none" ] && [ "$after" -gt "$c" ]; then
    if [ "$after" -lt "$before" ]; then
      notes+=("$line — over the ceiling, shrinking")
    else
      verdict="over the ceiling"
    fi
  elif [ "$t" != "none" ] && [ "$after" -gt "$t" ]; then
    if [ "$before" -gt "$t" ] && [ "$after" -gt "$before" ]; then
      verdict="over the target and grew"
    elif [ "$before" -le "$t" ]; then
      notes+=("$line — crosses the target")
    fi
  fi
  if [ -n "$verdict" ]; then
    violations+=("$line — $verdict")
    [ "$path" = "$CONSTITUTION" ] && constitution_over=1
  fi
done < <(changes)

for n in ${notes[@]+"${notes[@]}"}; do printf '%s\n' "  note: $n"; done

if [ "${#violations[@]}" -gt 0 ]; then
  printf '%s\n' "size-ratchet: ${#violations[@]} of $checked $scope file(s) break the file limits (source: $source_label)" >&2
  for v in "${violations[@]}"; do printf '%s\n' "  $v" >&2; done
  printf '%s\n' "  extract before you add — .specnaut/memory/size-limits.md" >&2
  if [ "$constitution_over" = 1 ]; then
    printf '%s\n' "  the constitution keeps principles only: move delivery status, task and epic" >&2
    printf '%s\n' "  narratives, dated incident history and every Sync Impact Report but the" >&2
    printf '%s\n' "  latest out of it, and link the issue or spec instead" >&2
  fi
  exit 1
fi
printf '%s\n' "size-ratchet: $checked $scope file(s) within the file limits (target $target, ceiling $ceiling, source: $source_label)"
exit 0
