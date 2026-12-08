# shellcheck shell=sh
# Sourced, never run: the rule that cleans the PATH. Three copies ship, the same text (a test holds
# them): beside run-hook.sh, the launcher of every hook; in `.specnaut/hooks/`, read by _guard.sh;
# and in `.specnaut/scripts/bash/`, read by _hooks_off.sh for the landing. The Codex hook command
# carries its lines inline, as it looks up the tools that verify that folder. An empty or relative
# entry is searched from the working folder, and an entry in the tree finds what a branch put
# there: either could supply a command, so it is dropped, which the rule can do on every call.
# Builtins only until PATH is exported: a command looked up before could come from a dropped entry.
# POSIX sh, as the launcher's /bin/sh reads it; no `local`: each function's names lead with its
# initials. An assignment is quoted, as a shell that splits `export`'s arguments reads it the same.
# No subshell is spawned per PATH entry: a folder is entered and left again in this shell.

# The top of the tree $1 is in, into `top`: the nearest folder at or above it holding a `.git`
# folder laid out as git's own (`HEAD` a file, `objects/` and `refs/` folders), found without git.
# A `.git` file (a submodule's, a linked work tree's) is walked through; with no folder above one,
# the outermost holding a file. Empty with neither. The other checkouts of the repository are the
# tree too (linked_tops, common_tops): into `tops`, each ended by `nl`, a newline.
tree_top() {
  tt_d="$1"
  top="" tops="" nl="
"
  while :; do
    if [ -f "$tt_d/.git/HEAD" ] && [ -d "$tt_d/.git/objects" ] && [ -d "$tt_d/.git/refs" ]; then
      top=${tt_d:-/}
      common_tops "$tt_d/.git"
      return 0
    fi
    if [ -f "$tt_d/.git" ]; then top=${tt_d:-/}; linked_tops "$tt_d"; fi
    [ -n "$tt_d" ] || return 0
    tt_d=${tt_d%/*}
  done
}

# The checkouts of the repository whose `.git` file is in folder $1 (common_tops), read with
# builtins, as git is the program being looked up. `gitdir:` is relative to $1, `commondir` to that
# folder, without which it is the common one. A file missing, unreadable or malformed adds none.
linked_tops() {
  git_line "$1/.git" || return 0
  case $gl in "gitdir: "?*) rel_to "$1" "${gl#gitdir: }" ;; *) return 0 ;; esac
  lt_g=$rt
  if [ -e "$lt_g/commondir" ]; then
    git_line "$lt_g/commondir" || return 0
    rel_to "$lt_g" "$gl"
  fi
  lt_c=$(cd -P "$rt" 2>/dev/null && pwd) || return 0
  common_tops "$lt_c"
}

# The checkouts of common git folder $1, laid out as git's own, added to `tops`: its main checkout
# (none for a submodule's, in `.git/modules/`) and each work tree its `worktrees/` lists. They are
# listed in a subshell, expansion on: a caller's `set -f` (a guard's) stays its own, and a shell
# refusing a pattern that matches nothing (zsh, bash's failglob) ends that subshell alone.
common_tops() {
  [ -f "$1/HEAD" ] && [ -d "$1/objects" ] && [ -d "$1/refs" ] || return 0
  case $1 in ?*/.git) add_top "${1%/.git}" ;; esac
  [ -d "$1/worktrees" ] || return 0
  ct_l=$( {
    set +f
    for ct_w in "$1"/worktrees/*/gitdir; do work_tree "${ct_w%/gitdir}"; done
  } 2>/dev/null) || :
  while [ -n "$ct_l" ]; do
    ct_a=${ct_l%%"$nl"*}
    ct_l=${ct_l#"$ct_a"}
    ct_l=${ct_l#"$nl"}
    add_top "$ct_a"
  done
}

# In common_tops' subshell: the real path of the work tree git folder $1 lists, printed when its
# `gitdir` names `<folder>/.git` and that `.git` file names $1 back, as git checks it. A stale entry
# prints nothing; nor does a path holding a newline, which would read as two.
work_tree() {
  git_line "$1/gitdir" || return 0
  rel_to "$1" "$gl"
  case $rt in ?*/.git) cd -P "${rt%/.git}" || return 0 ;; *) return 0 ;; esac
  case $PWD in *"$nl"*) return 0 ;; esac
  git_line "$PWD/.git" || return 0
  case $gl in "gitdir: "?*) rel_to "$PWD" "${gl#gitdir: }" ;; *) return 0 ;; esac
  [ "$rt" -ef "$1" ] || return 0
  pwd
}

# The first line of file $1 into `gl`, the CR of a CRLF end and every trailing `/` cut; false when
# it is not a file this shell can read, or the line is empty.
git_line() {
  gl=""
  [ -f "$1" ] && [ -r "$1" ] || return 1
  IFS= read -r gl 2>/dev/null <"$1" || [ -n "$gl" ] || return 1
  gl=${gl%[[:cntrl:]]}
  while [ "${gl%/}" != "$gl" ]; do gl=${gl%/}; done
  [ -n "$gl" ]
}

# Path $2, relative to folder $1 unless it is absolute, into `rt`.
rel_to() { case $2 in /*) rt=$2 ;; *) rt="$1/$2" ;; esac; }

# Folder $1 added to `tops`, unless it is the root: every folder would then be in the tree.
add_top() { [ "$1" -ef / ] || tops="$tops$1$nl"; }

# Whether PATH entry $1 can supply a command from the tree, its reason into `why`: empty, not
# absolute, a `.` or `..` component, or in the tree under a top.
entry_unsafe() {
  why=""
  case $1 in "") why="is empty" ;; /*) ;; *) why="is not an absolute path" ;; esac
  case /$1/ in */./* | */../*) [ -n "$why" ] || why="has a . or .. component" ;; esac
  [ -n "$why" ] || entry_in_tree "$1"
}

# Whether $1, or a folder above it as it is spelled, is a top (is_top).
under_top() {
  ut_a="$1"
  until is_top "$ut_a"; do
    [ "$ut_a" != / ] || return 1
    ut_a=${ut_a%/*}; ut_a=${ut_a:-/}
  done
}

# Whether folder $1 is `top` or one of `tops`, by device and inode (`-ef`), however it is spelled.
is_top() {
  [ "$1" -ef "$top" ] && return 0
  it_r=$tops
  while [ -n "$it_r" ]; do
    it_t=${it_r%%"$nl"*}
    it_r=${it_r#*"$nl"}
    [ "$1" -ef "$it_t" ] && return 0
  done
  return 1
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
