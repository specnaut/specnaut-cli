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

# The top of the tree $1 is in, into `top`: the nearest folder at or above it holding a `.git`
# folder laid out as git's own (`HEAD` a file, `objects/` and `refs/` folders), found without git;
# any other `.git` folder is walked past. A `.git` file (a submodule's, a linked work tree's) is
# walked through, as the superproject's folders are the same checkout's; with no folder above one,
# the outermost holding a file. Empty with neither.
tree_top() {
  tt_d="$1"
  top=""
  while :; do
    if [ -f "$tt_d/.git/HEAD" ] && [ -d "$tt_d/.git/objects" ] && [ -d "$tt_d/.git/refs" ]; then
      top=${tt_d:-/}
      return 0
    fi
    [ ! -f "$tt_d/.git" ] || top=${tt_d:-/}
    [ -n "$tt_d" ] || return 0
    tt_d=${tt_d%/*}
  done
}

# Whether PATH entry $1 can supply a command from the tree, its reason into `why`: empty, not
# absolute, a `.` or `..` component, or in the tree under `top`.
entry_unsafe() {
  why=""
  case $1 in "") why="is empty" ;; /*) ;; *) why="is not an absolute path" ;; esac
  case /$1/ in */./* | */../*) [ -n "$why" ] || why="has a . or .. component" ;; esac
  [ -n "$why" ] || entry_in_tree "$1"
}

# Whether $1, or a folder above it as it is spelled, is the top: `-ef` compares device and inode,
# so neither case nor a spelling hides it.
under_top() {
  ut_a="$1"
  while [ "$ut_a" != / ] && ! [ "$ut_a" -ef "$top" ]; do ut_a=${ut_a%/*}; ut_a=${ut_a:-/}; done
  [ "$ut_a" -ef "$top" ]
}

# Whether the absolute entry $1 is in the tree, `why` naming how. Spelled in the tree, it is in it:
# a link there points where the branch says. Else its longest part that is there is entered with
# `cd -P`, every link on it followed - a link to a folder of the tree is in the tree - and walked
# up the same way. A part that is there and cannot be entered (a file, a dangling link) could be
# made one: it counts in.
entry_in_tree() {
  ei_a="$1"
  why="is inside the repository"
  under_top "$ei_a" && return 0
  while ! [ -e "$ei_a" ] && ! [ -L "$ei_a" ]; do ei_a=${ei_a%/*}; ei_a=${ei_a:-/}; done
  ei_o=$PWD
  if ! cd -P "$ei_a" 2>/dev/null; then
    why="names a folder that cannot be entered"
    return 0
  fi
  ei_a=$PWD
  if ! cd "$ei_o" 2>/dev/null; then
    why="leaves a working folder that cannot be entered again"
    return 0
  fi
  under_top "$ei_a" && return 0
  why=""
  return 1
}

# The command $1 (`bash`), into `cmd`: the physical file, each link followed one hop at a time,
# neither its folder nor a link on the way in the tree. A refusal leaves `why` naming the path and
# the reason; no such command on the PATH leaves it empty. The same function as _clean-path.sh's.
resolve_cmd() {
  rc_n=0
  cmd="" why=""
  rc_p=$(command -v "$1") || return 1
  case $rc_p in /*) ;; *) why="is not an absolute path" ;; esac
  while [ -z "$why" ]; do
    if ! rc_d=$(cd -P "${rc_p%/*}/" && pwd); then
      why="names a folder that cannot be entered"
      break
    fi
    rc_p="$rc_d/${rc_p##*/}"
    if under_top "$rc_d"; then why="is inside the repository"; break; fi
    # shellcheck disable=SC2034 # cmd: read by the file that sources this one
    if ! [ -L "$rc_p" ]; then cmd=$rc_p; return 0; fi
    rc_n=$((rc_n + 1)); if [ "$rc_n" -gt 40 ]; then why="links more than 40 times"; break; fi
    if ! rc_t=$(readlink "$rc_p"); then why="is a link that cannot be read"; break; fi
    case $rc_t in /*) rc_p=$rc_t ;; *) rc_p="$rc_d/$rc_t" ;; esac
  done
  why="$rc_p $why"
  return 1
}
