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
top="" tops="" nl="
"
while :; do
if [ -f "$tt_d/.git/HEAD" ] && [ -d "$tt_d/.git/objects" ] && [ -d "$tt_d/.git/refs" ]; then
top=\${tt_d:-/}
common_tops "$tt_d/.git"
return 0
fi
if [ -f "$tt_d/.git" ]; then top=\${tt_d:-/}; linked_tops "$tt_d"; fi
[ -n "$tt_d" ] || return 0
tt_d=\${tt_d%/*}
done
}
linked_tops() {
git_line "$1/.git" || return 0
case $gl in "gitdir: "?*) rel_to "$1" "\${gl#gitdir: }" ;; *) return 0 ;; esac
lt_g=$rt
if [ -e "$lt_g/commondir" ]; then
git_line "$lt_g/commondir" || return 0
rel_to "$lt_g" "$gl"
fi
lt_c=$(cd -P "$rt" 2>/dev/null && pwd) || return 0
common_tops "$lt_c"
}
common_tops() {
[ -f "$1/HEAD" ] && [ -d "$1/objects" ] && [ -d "$1/refs" ] || return 0
case $1 in ?*/.git) add_top "\${1%/.git}" ;; esac
[ -d "$1/worktrees" ] || return 0
ct_l=$( {
set +f
for ct_w in "$1"/worktrees/*/gitdir; do work_tree "\${ct_w%/gitdir}"; done
} 2>/dev/null) || :
while [ -n "$ct_l" ]; do
ct_a=\${ct_l%%"$nl"*}
ct_l=\${ct_l#"$ct_a"}
ct_l=\${ct_l#"$nl"}
add_top "$ct_a"
done
}
work_tree() {
git_line "$1/gitdir" || return 0
rel_to "$1" "$gl"
case $rt in ?*/.git) cd -P "\${rt%/.git}" || return 0 ;; *) return 0 ;; esac
case $PWD in *"$nl"*) return 0 ;; esac
git_line "$PWD/.git" || return 0
case $gl in "gitdir: "?*) rel_to "$PWD" "\${gl#gitdir: }" ;; *) return 0 ;; esac
[ "$rt" -ef "$1" ] || return 0
pwd
}
git_line() {
gl=""
[ -f "$1" ] && [ -r "$1" ] || return 1
IFS= read -r gl 2>/dev/null <"$1" || [ -n "$gl" ] || return 1
gl=\${gl%[[:cntrl:]]}
while [ "\${gl%/}" != "$gl" ]; do gl=\${gl%/}; done
[ -n "$gl" ]
}
rel_to() { case $2 in /*) rt=$2 ;; *) rt="$1/$2" ;; esac; }
add_top() { [ "$1" -ef / ] || tops="$tops$1$nl"; }
entry_unsafe() {
why=""
case $1 in "") why="is empty" ;; /*) ;; *) why="is not an absolute path" ;; esac
case /$1/ in */./* | */../*) [ -n "$why" ] || why="has a . or .. component" ;; esac
[ -n "$why" ] || entry_in_tree "$1"
}
under_top() {
ut_a="$1"
until is_top "$ut_a"; do
[ "$ut_a" != / ] || return 1
ut_a=\${ut_a%/*}; ut_a=\${ut_a:-/}
done
}
is_top() {
[ "$1" -ef "$top" ] && return 0
it_r=$tops
while [ -n "$it_r" ]; do
it_t=\${it_r%%"$nl"*}
it_r=\${it_r#*"$nl"}
[ "$1" -ef "$it_t" ] && return 0
done
return 1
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
