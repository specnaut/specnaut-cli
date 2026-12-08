# shellcheck shell=bash
# _hooks_off.sh <name> - the prologue land-feature.sh and lfs-push.sh share (cli#806). Sourced,
# never run, under the caller's `set -Eeuo pipefail`, and before the rest of the caller: an alias
# applies only to lines bash parses after it is defined, and both callers call git. <name> is the
# caller's, into `me`: what it, the ERR trap and clean_unsafe_path print starts with it.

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

# The functions of the PATH rule, from the copy of _clean-path.sh beside this file: the hooks' own,
# the same text, so the landing and the hooks judge an entry alike.
# Its folder is cut at the last `/` or `\`, as land-feature.sh finds its own: on Windows the path
# can come spelled with backslashes.
ho_dir=${BASH_SOURCE[0]}
case $ho_dir in *[/\\]*) ho_dir=${ho_dir%[/\\]*} ;; *) ho_dir=. ;; esac
# shellcheck source=./_clean-path.sh
. "${ho_dir:-/}/_clean-path.sh"

# The PATH, judged before the first command it names runs - `bash`, `git` and `specnaut` are all
# looked up on it. An empty or a relative entry is searched from the working folder, and an entry
# in the tree finds what the branch put there, so either can supply any command: each one is
# dropped from this run's PATH, named on stderr (cli#861). Dropping it gives the guarantee a
# refusal gave, and the landing goes on: the launcher of the Claude Code hooks drops the same
# entries (_clean-path.sh). Builtins only, git included: it is one of those commands. With no
# repository holding the working folder there is nothing to judge an entry against, and with no
# git or no bash left on the kept entries nothing can run: both are refused (13). The git and the
# bash the kept entries supply are then followed to the files they run as (resolve_cmd): one that
# is, or links to, a file of the tree, or a link that cannot be read, is refused too; git's alias
# then names the file found, so the git checked is the git every later call runs.
# $1 is what the caller did not do when it refuses: `landed`, `pushed`.
clean_unsafe_path() {
  local rest=${PATH-}: e top why kept=""
  tree_top "$(pwd -P)"
  if [ -z "$top" ]; then
    echo "$me: PATH REFUSED: no repository holds the working folder, so its PATH cannot be judged against one - run it from the project's folder. Nothing was $1" >&2
    exit 13
  fi
  while [ -n "$rest" ]; do
    e=${rest%%:*}
    rest=${rest#*:}
    if entry_unsafe "$e"; then
      echo "$me: PATH CLEANED: entry '$e' $why - dropped from this run's PATH" >&2
      continue
    fi
    kept=${kept:+$kept:}$e
  done
  # An empty PATH is searched from the working folder: with nothing kept, one that finds nothing.
  PATH=${kept:-/dev/null}
  hash -r
  for e in git bash; do
    # In a shell of its own with no alias: `command -v` names git's alias, not the file it runs.
    # The `.` keeps a file name's last newline from the command substitution.
    why=$(unalias -a; if resolve_cmd "$e"; then printf '=%s.' "$cmd"; else printf '!%s' "$why"; fi)
    case $why in
      =*)
        why=${why#=}
        # The git checked is the git that runs: every later call names the file found.
        # shellcheck disable=SC2139 # expanded once, here: the path found now is the one to run
        [ "$e" != git ] || alias git="$(printf '%q' "${why%.}") -c core.hooksPath=/dev/null" ;;
      !)
        echo "$me: PATH REFUSED: no git or no bash is left on the PATH once its unsafe entries are dropped - nothing was $1" >&2
        exit 13 ;;
      *)
        echo "$me: PATH REFUSED: ${why#!} - nothing was $1" >&2
        exit 13 ;;
    esac
  done
}
