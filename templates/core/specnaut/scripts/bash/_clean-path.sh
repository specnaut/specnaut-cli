# shellcheck shell=sh
# Sourced, never run: the rule that cleans the PATH. Three copies ship, the same byte for byte (a
# test holds them): one beside run-hook.sh, the launcher that starts every hook the harness runs
# with bash; one in `.specnaut/hooks/`, read by _guard.sh before a guard looks up its first
# command; and one in `.specnaut/scripts/bash/`, read by _hooks_off.sh, whose clean_unsafe_path
# judges the landing's PATH with these functions. The Codex hook command carries the same lines
# inline, as it looks up the tools that verify that folder before anything in it may run. An empty
# or a relative entry is searched from the working folder, and an entry in the tree finds what a
# branch put there, so either could supply a command. Such entries are dropped rather than refused:
# the rule runs before every call of every session, and removal gives the same guarantee.
# Builtins only until PATH is exported: a command looked up before could come from a dropped entry.
# POSIX sh, so the /bin/sh that runs the launcher reads it as bash does, and no `local`, which POSIX
# does not name: each function keeps its own names, led by its initials. An assignment is quoted,
# as a shell that splits the arguments of `export` reads it the same. No subshell is spawned per
# PATH entry: a folder is entered and left again in this shell.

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
# up the same way, then the folder this shell was in is entered again. A part that is there and
# cannot be entered (a file, a dangling link) could be made one: it counts in; so does a folder
# this shell cannot get back to, which leaves it nowhere it can judge from.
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

# PATH rebuilt from the entries the rule keeps, in order, and exported, so the launcher finds bash
# on it; the first entry dropped, and why, into `dropped`.
# With none kept, `/dev/null`: an empty PATH is searched from the working folder.
clean_path() {
  cp_rest="${PATH-}:" cp_kept=""
  dropped=""
  while [ -n "$cp_rest" ]; do
    cp_e=${cp_rest%%:*}
    cp_rest=${cp_rest#*:}
    if ! entry_unsafe "$cp_e"; then
      cp_kept=${cp_kept:+$cp_kept:}$cp_e
    elif [ -z "$dropped" ]; then
      dropped="entry '$cp_e' $why"
    fi
  done
  export PATH="${cp_kept:-/dev/null}"
}

# The command $1 (`bash`), into `cmd`: the physical file, each link followed one hop at a time,
# neither its folder nor a link on the way in the tree. A refusal leaves `why` naming the path and
# the reason; no such command on the PATH leaves it empty.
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
