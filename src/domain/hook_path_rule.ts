/**
 * The hooks' PATH rule (`templates/harness-specific/shared/hooks/_clean-path.sh`) as the Codex
 * hook command carries it inline: the file's lines with its comments, blank lines and indentation
 * left out. The command looks up the tools that verify `.specnaut/hooks` before anything in that
 * folder may run, so it cannot source the file; a test holds this text to the file's.
 *
 * Pure — no IO, no Deno globals.
 */
export const HOOK_PATH_RULE = `tree_top() {
tt_d="$1"
top=""
while :; do
if [ -f "$tt_d/.git/HEAD" ] && [ -d "$tt_d/.git/objects" ] && [ -d "$tt_d/.git/refs" ]; then
top=\${tt_d:-/}
return 0
fi
[ ! -f "$tt_d/.git" ] || top=\${tt_d:-/}
[ -n "$tt_d" ] || return 0
tt_d=\${tt_d%/*}
done
}
entry_unsafe() {
why=""
case $1 in "") why="is empty" ;; /*) ;; *) why="is not an absolute path" ;; esac
case /$1/ in */./* | */../*) [ -n "$why" ] || why="has a . or .. component" ;; esac
[ -n "$why" ] || entry_in_tree "$1"
}
under_top() {
ut_a="$1"
while [ "$ut_a" != / ] && ! [ "$ut_a" -ef "$top" ]; do ut_a=\${ut_a%/*}; ut_a=\${ut_a:-/}; done
[ "$ut_a" -ef "$top" ]
}
entry_in_tree() {
ei_a="$1"
why="is inside the repository"
under_top "$ei_a" && return 0
while ! [ -e "$ei_a" ] && ! [ -L "$ei_a" ]; do ei_a=\${ei_a%/*}; ei_a=\${ei_a:-/}; done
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
clean_path() {
cp_rest="\${PATH-}:" cp_kept=""
dropped=""
while [ -n "$cp_rest" ]; do
cp_e=\${cp_rest%%:*}
cp_rest=\${cp_rest#*:}
if ! entry_unsafe "$cp_e"; then
cp_kept=\${cp_kept:+$cp_kept:}$cp_e
elif [ -z "$dropped" ]; then
dropped="entry '$cp_e' $why"
fi
done
export PATH="\${cp_kept:-/dev/null}"
}
resolve_cmd() {
rc_n=0
cmd="" why=""
rc_p=$(command -v "$1") || return 1
case $rc_p in /*) ;; *) why="is not an absolute path" ;; esac
while [ -z "$why" ]; do
if ! rc_d=$(cd -P "\${rc_p%/*}/" && pwd); then
why="names a folder that cannot be entered"
break
fi
rc_p="$rc_d/\${rc_p##*/}"
if under_top "$rc_d"; then why="is inside the repository"; break; fi
if ! [ -L "$rc_p" ]; then cmd=$rc_p; return 0; fi
rc_n=$((rc_n + 1)); if [ "$rc_n" -gt 40 ]; then why="links more than 40 times"; break; fi
if ! rc_t=$(readlink "$rc_p"); then why="is a link that cannot be read"; break; fi
case $rc_t in /*) rc_p=$rc_t ;; *) rc_p="$rc_d/$rc_t" ;; esac
done
why="$rc_p $why"
return 1
}`;
