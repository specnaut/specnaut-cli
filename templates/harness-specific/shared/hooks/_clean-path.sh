# shellcheck shell=sh disable=SC3043 # `local`: every sh that runs a hook has it
# Sourced, never run: the rule that cleans the PATH. Two copies ship, the same byte for byte (a
# test holds them): `.claude/hooks/`, read by run-hook.sh, which starts every hook settings.json
# runs with bash; and `.specnaut/hooks/`, read by _guard.sh before a guard looks up its first
# command. The Codex hook command carries the same lines inline, as it looks up the tools that
# verify that folder before anything in it may run. An empty or a relative entry is searched from
# the working folder, and an entry in the tree finds what a branch put there, so either could
# supply a command. Such entries are dropped rather than refused: the rule runs before every call
# of every session, and removal gives the same guarantee. The rule of clean_unsafe_path in
# _hooks_off.sh; one test holds both to the same functions.
# Builtins only until PATH is exported: a command looked up before could come from a dropped entry.
# POSIX sh and `local`, so the /bin/sh that runs the launcher reads it as bash does; an assignment
# is quoted, as a shell that splits the arguments of `local` and `export` reads it the same.

# The top of the tree $1 is in, into `top`: the nearest folder at or above it holding a `.git`
# folder laid out as git's own (`HEAD` a file, `objects/` and `refs/` folders), found without git;
# any other `.git` folder is walked past. A `.git` file (a submodule's, a linked work tree's) is
# walked through, as the superproject's folders are the same checkout's; with no folder above one,
# the outermost holding a file. Empty with neither.
tree_top() {
  local d="$1"
  top=""
  while :; do
    if [ -f "$d/.git/HEAD" ] && [ -d "$d/.git/objects" ] && [ -d "$d/.git/refs" ]; then
      top=${d:-/}
      return 0
    fi
    [ ! -f "$d/.git" ] || top=${d:-/}
    [ -n "$d" ] || return 0
    d=${d%/*}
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
  local a="$1"
  while [ "$a" != / ] && ! [ "$a" -ef "$top" ]; do a=${a%/*}; a=${a:-/}; done
  [ "$a" -ef "$top" ]
}

# Whether the absolute entry $1 is in the tree, `why` naming how. Spelled in the tree, it is in it:
# a link there points where the branch says. Else its longest part that is there is entered with
# `cd -P`, every link on it followed - a link to a folder of the tree is in the tree - and walked
# up the same way. A part that is there and cannot be entered (a file, a dangling link) could be
# made one: it counts in.
entry_in_tree() {
  local a="$1"
  why="is inside the repository"
  under_top "$a" && return 0
  while ! [ -e "$a" ] && ! [ -L "$a" ]; do a=${a%/*}; a=${a:-/}; done
  if ! a=$(cd -P "$a" 2>/dev/null && pwd); then
    why="names a folder that cannot be entered"
    return 0
  fi
  under_top "$a" && return 0
  why=""
  return 1
}

# PATH rebuilt from the entries the rule keeps, in order, and exported, so the launcher finds bash
# on it; the first entry dropped, and why, into `dropped`.
# With none kept, `/dev/null`: an empty PATH is searched from the working folder.
clean_path() {
  local rest="${PATH-}:" e kept=""
  dropped=""
  while [ -n "$rest" ]; do
    e=${rest%%:*}
    rest=${rest#*:}
    if ! entry_unsafe "$e"; then
      kept=${kept:+$kept:}$e
    elif [ -z "$dropped" ]; then
      dropped="entry '$e' $why"
    fi
  done
  export PATH="${kept:-/dev/null}"
}

# The command $1 (`bash`), into `cmd`: the physical file, each link followed one hop at a time,
# neither its folder nor a link on the way in the tree. A refusal leaves `why` naming the path and the reason; no such command on
# the PATH leaves it empty.
resolve_cmd() {
  local p d t n=0
  cmd="" why=""
  p=$(command -v "$1") || return 1
  case $p in /*) ;; *) why="is not an absolute path" ;; esac
  while [ -z "$why" ]; do
    if ! d=$(cd -P "${p%/*}/" && pwd); then why="names a folder that cannot be entered"; break; fi
    p="$d/${p##*/}"
    if under_top "$d"; then why="is inside the repository"; break; fi
    # shellcheck disable=SC2034 # cmd: read by the file that sources this one
    if ! [ -L "$p" ]; then cmd=$p; return 0; fi
    n=$((n + 1)); if [ "$n" -gt 40 ]; then why="links more than 40 times"; break; fi
    if ! t=$(readlink "$p"); then why="is a link that cannot be read"; break; fi
    case $t in /*) p=$t ;; *) p="$d/$t" ;; esac
  done
  why="$p $why"
  return 1
}
