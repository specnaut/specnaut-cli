#!/bin/sh
# Starts the hook script $1, given the arguments after it, as settings.json registers every hook it
# runs with bash: `/bin/sh "$CLAUDE_PROJECT_DIR/.claude/hooks/run-hook.sh" "<script>" [args]`.
# Registered as `bash "<script>"`, bash itself would be looked up on the session's PATH as given,
# where an entry inside the repository could supply it before any line of the script ran. /bin/sh
# is the shell the harness runs every hook line with, so naming it adds no path a system may lack;
# bash is found on the PATH the hooks' rule keeps (_clean-path.sh), each link on the way followed:
# a link into the tree is refused. /bin/bash would not do: some systems keep bash elsewhere.
#
# This stage runs in /bin/sh, which is not privileged: a bash run as /bin/sh imports exported
# functions, so those named like a builtin this file or the rule may run go first, by `unset`,
# which no function can stand in for there (`[` through `command`, which keeps a refused name from
# ending the shell). The script then starts in bash privileged (`-p`): it reads no BASH_ENV,
# imports no exported function and ignores SHELLOPTS, so nothing of the environment runs before
# its first line. A newer bash ignores BASHOPTS, CDPATH and GLOBIGNORE there too; bash 3.2 still
# honours CDPATH, which no hook reaches: each `cd` is given an absolute folder or `.`. GLOBIGNORE,
# honoured here and there, reaches the one file name the rule expands, each work tree's `gitdir`:
# it can only hide work trees, so the rule drops no fewer entries than with none listed. The script
# is given the session's PATH back, and every hook cleans it itself, sourcing the same rule before
# its first lookup: a guard can then name an entry it drops, and the rest run as they did. With no
# bash left once the PATH is cleaned, the hook does not run.
#
# A launcher that cannot start the hook lets the call through (cli#859): it says why on one line
# and exits 0, never the 2 Claude Code stops a call on. Nothing an unattended agent can do repairs
# the PATH it was started with, and a refusal here stopped every edit and dispatch of the session.
# The bash it would not start still never runs; only the hook it starts may refuse.
unset -f cd pwd command test echo printf read true false local 2>/dev/null
command unset -f '[' 2>/dev/null || :
skip() {
  echo "run-hook: the hook did not run, the call goes ahead: $1" >&2
  exit 0
}
lib=${0%/*}
[ "$lib" != "$0" ] || lib=.
[ -f "$lib/_clean-path.sh" ] || skip "cannot read $lib/_clean-path.sh - run specnaut upgrade to restore it"
# shellcheck source-path=SCRIPTDIR source=_clean-path.sh
. "$lib/_clean-path.sh"
dir=$(cd "${CLAUDE_PROJECT_DIR:-.}" 2>/dev/null && pwd -P) || skip "cannot enter the project folder"
tree_top "$dir"
top=${top:-$dir}
given=${PATH-} had=${PATH+yes}
clean_path
if ! resolve_cmd bash; then
  [ -z "$why" ] || skip "PATH REFUSED: $why"
  [ -z "$dropped" ] ||
    skip "PATH REFUSED: $dropped - start the session from a shell without that entry"
  skip "no bash on the PATH"
fi
if [ "$had" = yes ]; then PATH=$given; else unset PATH; fi
exec "$cmd" -p "$@"
