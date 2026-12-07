/**
 * The hooks' PATH rule (`templates/harness-specific/shared/hooks/_clean-path.sh`) as the Codex
 * hook command carries it inline: the file's lines with its comments, blank lines and indentation
 * left out. The command looks up the tools that verify `.specnaut/hooks` before anything in that
 * folder may run, so it cannot source the file; a test holds this text to the file's.
 *
 * Pure — no IO, no Deno globals.
 */
export const HOOK_PATH_RULE = `tree_top() {
local d="$1"
top=""
while :; do
if [ -f "$d/.git/HEAD" ] && [ -d "$d/.git/objects" ] && [ -d "$d/.git/refs" ]; then
top=\${d:-/}
return 0
fi
[ ! -f "$d/.git" ] || top=\${d:-/}
[ -n "$d" ] || return 0
d=\${d%/*}
done
}
entry_unsafe() {
why=""
case $1 in "") why="is empty" ;; /*) ;; *) why="is not an absolute path" ;; esac
case /$1/ in */./* | */../*) [ -n "$why" ] || why="has a . or .. component" ;; esac
[ -n "$why" ] || entry_in_tree "$1"
}
under_top() {
local a="$1"
while [ "$a" != / ] && ! [ "$a" -ef "$top" ]; do a=\${a%/*}; a=\${a:-/}; done
[ "$a" -ef "$top" ]
}
entry_in_tree() {
local a="$1"
why="is inside the repository"
under_top "$a" && return 0
while ! [ -e "$a" ] && ! [ -L "$a" ]; do a=\${a%/*}; a=\${a:-/}; done
if ! a=$(cd -P "$a" 2>/dev/null && pwd); then
why="names a folder that cannot be entered"
return 0
fi
under_top "$a" && return 0
why=""
return 1
}
clean_path() {
local rest="\${PATH-}:" e kept=""
dropped=""
while [ -n "$rest" ]; do
e=\${rest%%:*}
rest=\${rest#*:}
if ! entry_unsafe "$e"; then
kept=\${kept:+$kept:}$e
elif [ -z "$dropped" ]; then
dropped="entry '$e' $why"
fi
done
export PATH="\${kept:-/dev/null}"
}
resolve_cmd() {
local p d t n=0
cmd="" why=""
p=$(command -v "$1") || return 1
case $p in /*) ;; *) why="is not an absolute path" ;; esac
while [ -z "$why" ]; do
if ! d=$(cd -P "\${p%/*}/" && pwd); then why="names a folder that cannot be entered"; break; fi
p="$d/\${p##*/}"
if under_top "$d"; then why="is inside the repository"; break; fi
if ! [ -L "$p" ]; then cmd=$p; return 0; fi
n=$((n + 1)); if [ "$n" -gt 40 ]; then why="links more than 40 times"; break; fi
if ! t=$(readlink "$p"); then why="is a link that cannot be read"; break; fi
case $t in /*) p=$t ;; *) p="$d/$t" ;; esac
done
why="$p $why"
return 1
}`;
