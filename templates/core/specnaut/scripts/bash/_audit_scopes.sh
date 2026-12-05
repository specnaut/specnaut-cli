# shellcheck shell=bash
# _audit_scopes.sh - the one home of how each scope of collect-audit-scope.sh resolves:
# each scope_<kind> sets SCOPE, SCOPE_LABEL, COMMITS and FILES. Sourced, never run, by
# collect-audit-scope.sh. Reads TIP (HEAD), and the script's PATH_ARG, RANGE_ARG and LAST_N.
# shellcheck disable=SC2034  # SCOPE, SCOPE_LABEL, COMMITS and FILES are the script's

# scope_rev <text> - a revision: ref-name characters only, the whole string, never an
# option or a range. `+` is there for a tag carrying SemVer build metadata (v1.0.0+build.7).
scope_rev() {
  local re='^[A-Za-z0-9._/@^~+-]+$'
  case "$1" in -* | *..*) return 1 ;; esac
  [[ "$1" =~ $re ]]
}

# scope_range_ok <text> - a two-dot range of two revisions.
scope_range_ok() {
  case "$1" in
    *...*) return 1 ;;
    *..*) scope_rev "${1%%..*}" && scope_rev "${1#*..}" ;;
    *) return 1 ;;
  esac
}

# scope_path_ok <text> - a path: relative, inside the tree, forward slashes, one line.
scope_path_ok() {
  case "$1" in
    '' | /* | [A-Za-z]:* | *\\* | .. | ../* | */../* | */.. | *$'\n'* | *$'\r'*) return 1 ;;
  esac
}

# scope_git <args...> - git, reading only: no pager, no lock, no hook, no fsmonitor, no
# signature check, and pathspecs taken literally; the forms below add no textconv or external diff.
scope_git() {
  git --no-pager --no-optional-locks --literal-pathspecs -c core.fsmonitor=false \
    -c core.hooksPath=/dev/null -c diff.relative=false -c log.showSignature=false "$@"
}

_scope_refuse() { echo "audit-scope: refused: $1" >&2 && return 2; }
# scope_names <a> <b> - the paths that differ between two revisions.
scope_names() {
  local r
  for r in "$1" "$2"; do scope_rev "$r" || { _scope_refuse "not a revision: $r"; return 2; }; done
  scope_git diff --name-only --no-textconv --no-ext-diff --no-color --no-renames \
    --end-of-options "$1" "$2" --
}

# scope_log <a>..<b> | <rev> [<n>] - one line per commit: short sha and subject.
scope_log() {
  case "$1" in
    *..*) scope_range_ok "$1" || { _scope_refuse "not a two-dot range of revisions: $1"; return 2; } ;;
    *) scope_rev "$1" || { _scope_refuse "not a revision: $1"; return 2; } ;;
  esac
  local max=()
  [ $# -lt 2 ] || max=("--max-count=$2")
  scope_git log ${max[@]+"${max[@]}"} --format='%h %s' --no-notes --end-of-options "$1" --
}

# scope_files [<path>] - the tracked files, under <path> when given.
scope_files() {
  [ $# -eq 0 ] || scope_path_ok "$1" || { _scope_refuse "not a relative path inside the tree: $1"; return 2; }
  scope_git ls-files -- "$@"
}

# scope_read <form> <args...> - the form's output. A refusal stops the audit with its message:
# an argument refused is an error, not an empty scope. Any other failure reads as empty.
scope_read() { _scope_run "" "$@"; }

# _scope_run <none or ""> <form> <args...> - the reader. Without a temporary file to
# hold the form's errors, a refusal could not be told from an empty answer: it stops.
_scope_run() {
  local none="$1" out rc=0 err
  shift
  err="$(mktemp)" && [ -n "$err" ] || { echo "error: cannot create a temporary file" >&2; exit 2; }
  out="$("$@" 2>"$err")" || rc=$?
  if [ "$rc" -eq 2 ] && grep -q '^audit-scope: refused' "$err"; then
    :
  elif [ -z "$none" ] || [ "$rc" -eq 0 ] || [ "$rc" -eq "$none" ]; then
    rm -f "$err"
    printf '%s' "$out"
    return 0
  else
    echo "error: git failed (exit $rc):" >&2
  fi
  cat "$err" >&2
  rm -f "$err"
  exit 2
}

# scope_path - the tracked files under the subtree; no commit list for a path scope.
scope_path() {
  SCOPE="path"
  SCOPE_LABEL="$PATH_ARG"
  FILES="$(scope_read scope_files "$PATH_ARG")"
  COMMITS=""
  if [ -z "$FILES" ]; then
    echo "warning: --path '$PATH_ARG' matched no tracked files (empty scope)" >&2
  fi
}

# scope_range - an explicit range; the library takes the two endpoints apart, and
# validates each again there.
scope_range() {
  SCOPE="range"
  SCOPE_LABEL="$RANGE_ARG"
  FILES="$(scope_read scope_names "${RANGE_ARG%%..*}" "${RANGE_ARG#*..}")"
  COMMITS="$(scope_read scope_log "$RANGE_ARG")"
}

# scope_unpushed_count - prints how many commits TIP holds that origin/main does not;
# false when there is no origin/main or none.
scope_unpushed_count() {
  local count
  scope_git rev-parse --verify --quiet origin/main >/dev/null 2>&1 || return 1
  count="$(scope_git rev-list --count "origin/main..$TIP" 2>/dev/null || echo 0)"
  [ "$count" -gt 0 ] && echo "$count"
}

# scope_unpushed <count> - what origin/main does not hold yet (count: scope_unpushed_count).
scope_unpushed() {
  SCOPE="unpushed"
  SCOPE_LABEL="origin/main..$TIP ($1 commits)"
  FILES="$(scope_read scope_names origin/main "$TIP")"
  COMMITS="$(scope_read scope_log "origin/main..$TIP")"
}

# scope_latest_tag - prints the latest tag TIP reaches; false when there is none.
scope_latest_tag() {
  local tag
  tag="$(scope_git describe --tags --abbrev=0 "$TIP" 2>/dev/null)" && [ -n "$tag" ] && echo "$tag"
}

# scope_since_tag <tag> - every commit since that tag.
scope_since_tag() {
  SCOPE="since-tag"
  SCOPE_LABEL="$1..$TIP"
  FILES="$(scope_read scope_names "$1" "$TIP")"
  COMMITS="$(scope_read scope_log "$1..$TIP")"
}

# scope_last_n - the last LAST_N commits, clamped to the available history so TIP~N
# never points before the root.
scope_last_n() {
  local avail n="$LAST_N" empty
  SCOPE="last-N"
  avail="$(scope_git rev-list --count "$TIP" 2>/dev/null || echo 1)"
  [ "$n" -le "$avail" ] || n="$avail"
  SCOPE_LABEL="last ${n} commits"
  if [ "$n" -ge "$avail" ]; then
    # The window covers all of history; TIP~N would precede the root, so diff
    # against the empty tree to surface every file the history touched.
    empty="$(scope_git hash-object -t tree /dev/null)"
    FILES="$(scope_read scope_names "$empty" "$TIP")"
  else
    FILES="$(scope_read scope_names "$TIP~${n}" "$TIP")"
  fi
  COMMITS="$(scope_read scope_log "$TIP" "$n")"
}

# Which paths count as front-end, test, dependency-manifest and infrastructure files: the
# CATEGORY SIGNALS. The globs are heuristic: good enough to pick which expert seats run.
SCOPE_FRONTEND_GLOBS=('*.tsx' '*.jsx' '*.vue' '*.svelte' '*.css' '*.scss' '*inertia*' '*frontend*'
  '*components*')
SCOPE_TEST_GLOBS=('*_test.*' '*.test.*' '*.spec.*' 'tests/*' '*/tests/*' 'test/*' '*/test/*'
  '*__tests__*')
SCOPE_DEP_GLOBS=('package.json' '*/package.json' 'deno.json' '*/deno.json' 'deno.jsonc' '*.lock'
  'Cargo.toml' 'pyproject.toml' 'go.mod' 'composer.json' 'Gemfile' 'requirements.txt')
SCOPE_INFRA_GLOBS=('Dockerfile' '*/Dockerfile' '*.tf' '*.pulumi.*' 'k8s/*' '*/k8s/*'
  '.github/workflows/*' '*.yaml' '*.yml')

# matches_any <file> <glob...> - 0 if the file matches any of the globs.
matches_any() {
  local f="$1" pat
  shift
  for pat in "$@"; do
    # shellcheck disable=SC2254
    case "$f" in
      $pat) return 0 ;;
    esac
  done
  return 1
}

# scope_classify <newline-separated files> - sets FRONTEND_COUNT, TEST_COUNT, DEP_COUNT and
# INFRA_COUNT in one pass; one file can count toward several (a front-end test). It relies on
# `set -e` not aborting on a failed `&&` list: bash semantics.
scope_classify() {
  local f
  FRONTEND_COUNT=0 TEST_COUNT=0 DEP_COUNT=0 INFRA_COUNT=0
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    matches_any "$f" "${SCOPE_FRONTEND_GLOBS[@]}" && FRONTEND_COUNT=$((FRONTEND_COUNT + 1))
    matches_any "$f" "${SCOPE_TEST_GLOBS[@]}" && TEST_COUNT=$((TEST_COUNT + 1))
    matches_any "$f" "${SCOPE_DEP_GLOBS[@]}" && DEP_COUNT=$((DEP_COUNT + 1))
    matches_any "$f" "${SCOPE_INFRA_GLOBS[@]}" && INFRA_COUNT=$((INFRA_COUNT + 1))
  done <<EOF
$1
EOF
  # A trailing non-match leaves $? non-zero; the job is the counters, not a status.
  return 0
}
