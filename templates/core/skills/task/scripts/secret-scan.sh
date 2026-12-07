#!/usr/bin/env bash
# The check every backlog write runs first, on every backend. A title, a body or
# a comment is written to a file, judged here, then sent as that same file
# (`--body-file`, `--title "$(cat …)"` of the judged title file, `-F body=@…`,
# `--data-binary @…`): the bytes sent are the bytes judged. Shared: installed
# beside each backend's own scripts, run as `.specnaut/scripts/backlog/secret-scan.sh`.
#
# Usage: secret-scan.sh <file>
# Refused, named on stderr as `REFUSED <class>`, never with the text:
#   secret        a credential-like value: `scan_hard` of `../bash/_report_text.sh`,
#                 its patterns `../bash/_secret_patterns.txt`
#   hidden        an HTML comment, a link-reference definition, an invisible or
#                 control character, a CRLF line ending
#   quick-action  a line opening with `/` and a letter, unless `.specnaut/installed.lock`
#                 names the backend as github, local or cloud: GitLab runs such a
#                 line as a command with the writer's token
# Clean: exit 0 and `CLEAN`, the last line on stdout, printed only once every
# check has returned. A caller sends on that line, never on the exit alone: an
# exit status of 0 by itself does not show that the checks ran.
# Exit: 0 clean · 1 refused · 2 usage, an unreadable file, or a scan that could
# not run — no verdict, neither clean nor refused. Never 0 unscanned.
set -uo pipefail

[ "$#" -eq 1 ] && [ -f "$1" ] || { echo "usage: secret-scan.sh <file>" >&2; exit 2; }
here=$(CDPATH="" cd "$(dirname "$0")" && pwd)
LOCK="$here/../../installed.lock"

# The scans end the run through this: `error` as the second word is a grep that
# could not run, which is no verdict.
# shellcheck disable=SC2329
refuse() {
  [ "${2-}" != error ] || { echo "secret-scan.sh: the scan could not run" >&2; exit 2; }
  echo "REFUSED $1" >&2
  exit 1
}

# Fails closed: a lock that cannot be read leaves the quick-action check on.
quick_actions_on() {
  [ -r "$LOCK" ] || return 0
  # A trailing CR (a CRLF checkout) is blank space to [[:space:]]; no pipe, so
  # no early exit of grep can turn a match into a failure under pipefail.
  ! LC_ALL=C grep -Eq "^backlog_backend:[[:space:]]*[\"']?(github|local|cloud)[\"']?[[:space:]]*\$" "$LOCK"
}

# shellcheck source=../../../specnaut/scripts/bash/_report_text.sh
if ! . "$here/../bash/_report_text.sh" 2>/dev/null || ! declare -F scan_hard >/dev/null; then
  echo "secret-scan.sh: the secret scan is missing" >&2
  exit 2
fi
bytes=$(read_bytes <"$1") || { echo "secret-scan.sh: the file could not be read" >&2; exit 2; }
text=${bytes%x}

if quick_actions_on; then
  rc=0
  # A CR ends a line too. No pipe: grep stops at its first match, and an early
  # exit under pipefail would read as a scan that could not run.
  LC_ALL=C grep -Eq '^[[:blank:]]*/[A-Za-z]' <<<"${text//$'\r'/$'\n'}" || rc=$?
  case $rc in
    0) refuse quick-action ;;
    1) ;;
    *) refuse quick-action error ;;
  esac
fi
# Git for Windows' bash drops the CR of a CRLF inside a command substitution, so
# `text` can hold none there: the CRs are counted from the file itself.
crs=$(LC_ALL=C tr -cd '\r' <"$1" | wc -c) || { echo "secret-scan.sh: the CR count could not run" >&2; exit 2; }
[ "${crs//[[:space:]]/}" = 0 ] || refuse hidden
scan_hard "$text"
echo CLEAN
exit 0
