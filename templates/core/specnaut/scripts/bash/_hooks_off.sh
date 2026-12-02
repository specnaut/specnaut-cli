# shellcheck shell=bash
# _hooks_off.sh <name> - the prologue land-feature.sh and lfs-push.sh share (cli#806). Sourced,
# never run, under the caller's `set -Eeuo pipefail`, and before the rest of the caller: an alias
# applies only to lines bash parses after it is defined, and land-feature.sh, lfs-push.sh and the
# _approvals.sh land-feature.sh sources call git. <name> is the caller's, into `me`: what it, the
# ERR trap and _verifier.sh print starts with it.

# Every git call of the caller runs no hook: the branch being landed could commit hooks and a
# repository-relative core.hooksPath naming them, and the caller fetches, checks out, merges and
# pushes for it. A project's own post-merge or pre-push hooks do not run here either. The value is
# the one the binary's own git wrapper passes on every platform (untrusted_git_flags.ts). An
# alias, not a function: bash 3.2 runs the ERR trap for a `command git` that fails inside an
# `if`, and a function's body escapes the caller's `if` under -E.
shopt -s expand_aliases
alias git='git -c core.hooksPath=/dev/null'
me=$1

# $1, a GODEBUG, less every comma-separated entry holding `http2debug=`, and every empty one.
without_http2debug() {
  local rest="$1," entry kept=""
  while [ -n "$rest" ]; do
    entry=${rest%%,*} rest=${rest#*,}
    case $entry in "" | *http2debug=*) ;; *) kept+=${kept:+,}$entry ;; esac
  done
  printf '%s' "$kept"
}

# Every git the caller starts, and the git-lfs it runs, runs with no trace or debug switch:
# GIT_CURL_VERBOSE and GIT_TRACE_CURL print the Authorization header, which no redaction sees, and
# every GIT_TRACE* goes by prefix, so a trace git adds later goes with them. LFS_DEBUG_HTTP makes
# git-lfs log its HTTP traffic. GODEBUG loses its http2debug entries: git-lfs's HTTP/2 transport
# (golang.org/x/net) logs every header it sends, Authorization included, when GODEBUG holds
# `http2debug=1` or `=2` anywhere - a substring test, so an entry merely containing it counts.
# A user's own trace during a landing goes too: the caller's git handles its credentials.
unset "${!GIT_TRACE@}" GIT_CURL_VERBOSE GIT_TRANSFER_TRACE LFS_DEBUG_HTTP
[ -z "${GODEBUG+set}" ] || GODEBUG=$(without_http2debug "$GODEBUG")

# `set -e` alone would exit with git's own code, which no exit table lists: 12 is the unexpected
# failure in each. In a command substitution the trap only passes the code out: the line that ran
# it decides, by its own `||` or by this trap, as it did before -E.
unexpected() {
  [ "$BASH_SUBSHELL" -eq 0 ] || exit "$1"
  echo "$me: unexpected failure (exit $1) of: $2 - nothing was pushed" >&2
  exit 12
}
trap 'unexpected $? "$BASH_COMMAND"' ERR
