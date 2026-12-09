#!/usr/bin/env bash
# The check every backlog write runs first, on every backend. A title, a body or
# a comment is written to a file, judged here, then sent as that same file
# (`--body-file`, `--title "$(cat …)"` of the judged title file, `-F body=@…`,
# `--data-binary @…`): the bytes sent are the bytes judged. Shared: installed
# beside each backend's own scripts, run as `.specnaut/scripts/backlog/secret-scan.sh`.
#
# Usage: secret-scan.sh [--no-clean] <file>
# Cleaned in the file, then judged as cleaned, each class named on stderr as `CLEANED <class>`:
#   hidden        an HTML comment, an invisible or control character and a CR (CRLF line
#                 ending or bare) are removed; a link-reference definition is escaped
#   quick-action  a line opening with `/` and a letter gets a `\` before the slash, unless
#                 `.specnaut/installed.lock` names the backend as github, local or project:
#                 GitLab runs such a line as a command with the writer's token
# The agent can clean both itself, so neither stops a write (cli#866). `--no-clean` judges
# and changes nothing — an append's old body is not the agent's to rewrite — and refuses them.
# A cleaned file is written whole, before it is judged: a new file beside it moved over it, never
# through a link. So after a `CLEANED` line any exit may follow, 1 and 2 included.
# Refused, named on stderr as `REFUSED <class>` with what to fix, never with the text:
#   secret        a credential-like value, with the lines it is on: `scan_hard` of
#                 `../bash/_report_text.sh`, its patterns `../bash/_secret_patterns.txt`
# Clean: exit 0 and `CLEAN`, the last line on stdout, printed only once every
# check has returned. A caller sends on that line, never on the exit alone: an
# exit status of 0 by itself does not show that the checks ran.
# Exit: 0 clean · 1 refused · 2 usage, an unreadable file, or a scan that could
# not run — no verdict, neither clean nor refused. Never 0 unscanned.
set -uo pipefail

clean=1
[ "${1-}" != --no-clean ] || { clean=0; shift; }
[ "$#" -eq 1 ] && [ -f "$1" ] || { echo "usage: secret-scan.sh [--no-clean] <file>" >&2; exit 2; }
file=$1
here=$(CDPATH="" cd "$(dirname "$0")" && pwd)
LOCK="$here/../../installed.lock"
QUICK_RE='^[[:blank:]]*/[A-Za-z]'

# The scans end the run through this: `error` as the second word is a grep that
# could not run, which is no verdict.
# shellcheck disable=SC2329
refuse() {
  [ "${2-}" != error ] || { echo "secret-scan.sh: the scan could not run" >&2; exit 2; }
  case $1 in
    secret) echo "REFUSED secret$(secret_lines): a credential-like value. Delete it and keep no form of it (never encode, split or mask it), or reword a line that only names a credential header; then scan the file again and send it on CLEAN." ;;
    hidden) echo "REFUSED hidden: an HTML comment, a link-reference definition, an invisible or control character or a CR. Remove it, then scan the file again." ;;
    *) echo "REFUSED quick-action: a line opens with / and a letter, which GitLab runs as a command. Put a \\ before that slash, then scan the file again." ;;
  esac >&2
  exit 1
}

# ` on line N` / ` on lines N, M`: the lines of $text that `scan_hard` refuses, found by halving.
# Every check it makes is line by line (grep, and an environment value one line of it at a time),
# so a part that passes holds none. Runs only once the whole text was refused.
secret_lines() {
  local all=() line found
  while IFS= read -r line; do all[${#all[@]}]=$line; done < <(printf '%s\n' "$text")
  found=$(halve 0 $((${#all[@]} - 1)))
  found=${found% }
  case $found in
    '') ;;
    *' '*) printf ' on lines %s' "${found// /, }" ;;
    *) printf ' on line %s' "$found" ;;
  esac
}
# halve <first> <last>: each refused line of the range, 1-based, followed by a space.
halve() {
  local a=$1 b=$2 i chunk="" m
  for ((i = a; i <= b; i++)); do chunk+=${all[i]}$NL; done
  # shellcheck disable=SC2329 # called by scan_hard, in this subshell only
  (refuse() { exit 1; }; scan_hard "$chunk"; exit 0) && return 0
  if [ "$a" -eq "$b" ]; then printf '%s ' $((a + 1)); return 0; fi
  m=$(((a + b) / 2))
  halve "$a" "$m"
  halve $((m + 1)) "$b"
}

# Fails closed: a lock that cannot be read leaves the quick-action check on.
quick_actions_on() {
  [ -r "$LOCK" ] || return 0
  # A trailing CR (a CRLF checkout) is blank space to [[:space:]]; no pipe, so
  # no early exit of grep can turn a match into a failure under pipefail.
  ! LC_ALL=C grep -Eq "^backlog_backend:[[:space:]]*[\"']?(github|local|project)[\"']?[[:space:]]*\$" "$LOCK"
}

# shellcheck source=../../../specnaut/scripts/bash/_report_text.sh
if ! . "$here/../bash/_report_text.sh" 2>/dev/null || ! declare -F scan_hard >/dev/null; then
  echo "secret-scan.sh: the secret scan is missing" >&2
  exit 2
fi
# The cleaning removes what HIDDEN_RE refuses, read from its parts: the characters, the comment
# opener, the link-reference definition. A HIDDEN_RE of another shape is no scan to clean by.
[ -n "${LABEL_OPEN_RE-}" ] && [ "${INVISIBLE_RE-}|<!--|${LINKREF_RE-}" = "$HIDDEN_RE" ] || { echo "secret-scan.sh: the secret scan is missing" >&2; exit 2; }
quick=0
! quick_actions_on || quick=1

# A CR is folded to \001 as it is read, a control character the hidden scan refuses: the
# one mechanism that sees it on every OS (see read_bytes).
read_text() {
  bytes=$(read_bytes cr <"$file") || { echo "secret-scan.sh: the file could not be read" >&2; exit 2; }
  text=${bytes%x}
}

# $text through `sed -E <script>`, which may add a last newline: in with one more, out without it.
sed_text() {
  local out
  out=$(printf '%s\n' "$text" | sed -E "$1" && printf x) || refuse hidden error
  out=${out%x}
  text=${out%"$NL"}
}

# One pass: the characters first, so one inside `<!--` or before a `/` cannot hide it, then the
# comments, then a line's opening. A removed comment can close up the bytes of a character around
# it, so the passes run until one changes nothing. The trailing continuation bytes take the rest of
# a character HIDDEN_RE names by its first bytes alone. $1 is what each removed span becomes.
clean_text() {
  local before was head tail
  while :; do
    before=$text
    sed_text "s/($INVISIBLE_RE)[$(printf '\200-\277')]*/$1/g"
    while :; do
      case $text in *'<!--'*) ;; *) break ;; esac
      head=${text%%'<!--'*} tail=${text#*'<!--'}
      case $tail in *'-->'*) tail=${tail#*'-->'} ;; esac
      text=$head$1$tail
    done
    sed_text "\\%$LINKREF_RE%s%\\[%\\\\[%"
    case $text in *']:'*) sed_text "\\%$LABEL_OPEN_RE%s%\\[%\\\\[%" ;; esac
    [ "$text" = "$before" ] || hidden_cleaned=1
    if [ "$quick" = 1 ]; then
      was=$text
      sed_text "\\%$QUICK_RE%s%/%\\\\/%"
      [ "$text" = "$was" ] || quick_cleaned=1
    fi
    [ "$text" != "$before" ] || break
  done
}

# The cleaned text written whole: a new file beside it, moved over it. A link is not rewritten.
write_text() {
  local tmp
  [ ! -L "$file" ] || { echo "secret-scan.sh: $file is a link; scan the file it names" >&2; exit 2; }
  tmp=$(mktemp "$(dirname "$file")/.secret-scan.XXXXXX") && printf '%s' "$text" >"$tmp" &&
    mv -f "$tmp" "$file" || { rm -f "${tmp-}"; echo "secret-scan.sh: the file could not be written" >&2; exit 2; }
}

read_text
spaced=$text
if [ "$clean" = 1 ]; then
  hidden_cleaned=0 quick_cleaned=0
  original=$text
  # Also judged with each removed span a space, so a value it kept apart stays apart.
  clean_text " "
  spaced=$text text=$original
  clean_text ""
  if [ "$text" != "$original" ]; then
    write_text
    [ "$hidden_cleaned" = 0 ] ||
      echo "CLEANED hidden: HTML comments, invisible or control characters and CRs removed, link-reference definitions escaped" >&2
    [ "$quick_cleaned" = 0 ] ||
      echo "CLEANED quick-action: a \\ put before the slash of each line that opened with a command" >&2
    read_text # judged as written: the bytes sent are the bytes judged
  fi
fi

# hit (_report_text.sh) counts: a grep that did not run is no verdict. A quick action behind a
# CR is refused as hidden below: the CR is \001 by now.
if [ "$quick" = 1 ] && hit quick-action "$text" -E -- "$QUICK_RE"; then refuse quick-action; fi
scan_hard "$text"
[ "$spaced" = "$text" ] || { text=$spaced; scan_hard "$text"; }
echo CLEAN
exit 0
