#!/usr/bin/env bash
# Helper: read host + project_id from .specnaut/backlog-config.yml.
# Sourced by `item-record.sh`, the read `read-items.sh` runs.
set -euo pipefail

# jq_lf <jq args…> — jq, for every call in this script family (cli#701). A
# native Windows jq.exe writes stdout in text mode, every \n as \r\n, so a
# value read with `$(jq -r …)` kept a \r: a path that opens nothing, an id the
# tracker does not know, a count `[ -gt ]` refuses. The \r\n is undone only
# when the jq on PATH was measured writing it, once, as this file is sourced —
# exact, never "drop every \r": a \r a value carries itself survives. jq's
# exit status and its trailing newline are kept. Every copy of this helper is
# the same text (tests/scripts/jq_crlf_test.ts).
JQ_CRLF=0
case $(jq -n 1 2>/dev/null; printf .) in *$'\r\n.') JQ_CRLF=1 ;; esac
jq_lf() {
  local _o _rc=0
  _o=$(_r=0; jq "$@" || _r=$?; printf .; exit "$_r") || _rc=$?
  _o=${_o%.}
  if [ "$JQ_CRLF" = 1 ]; then _o=${_o//$'\r\n'/$'\n'}; fi
  printf '%s' "$_o"
  return "$_rc"
}

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
CONFIG="$ROOT/.specnaut/backlog-config.yml"

if [ ! -f "$CONFIG" ]; then
  echo "error: $CONFIG not found. Fill in host + project_id first." >&2
  exit 2
fi

# Extract a YAML scalar: a quoted value up to its closing quote, or a bare one
# up to an inline `# comment`, the shape `specnaut init` writes. A CRLF
# checkout's \r goes with what follows the quote, or with the trailing blanks.
extract() {
  awk -v key="$1" '
    $0 ~ "^"key":" {
      sub("^"key":[[:space:]]*", "")
      if ($0 ~ /^"/) { sub(/^"/, ""); sub(/".*$/, "") }
      else if ($0 ~ /^'"'"'/) { sub(/^'"'"'/, ""); sub(/'"'"'.*$/, "") }
      else { sub(/(^|[[:space:]]+)#.*$/, ""); sub(/[[:space:]]+$/, "") }
      print
      exit
    }
  ' "$CONFIG"
}

HOST=$(extract host)
PROJECT_ID=$(extract project_id)

for _f in "host:$HOST" "project_id:$PROJECT_ID"; do
  [ -n "${_f#*:}" ] || { echo "error: backlog-config.yml is missing '${_f%%:*}'." >&2
    echo "Edit $CONFIG before running this command." >&2; exit 2; }
done

# glab is handed this host as GITLAB_HOST and signs its requests for it, so
# it is reached over https only: a bare host (glab's default scheme is https) or an
# https URL, with a port and a path at most -- plain http only to a loopback
# host, as for the Specnaut Project backend's api_url. LC_ALL=C keeps the classes ASCII
# whatever the locale.
if ! printf '%s\n' "$HOST" |
  LC_ALL=C grep -Eq '^(https?://)?([A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*|\[::1\])(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$'; then
  echo "error: backlog-config.yml host is not a plain host or https URL." >&2
  exit 2
fi
case $HOST in http://*)
  LC_ALL=C grep -Eq '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/|$)' <<<"$HOST" || {
    echo "error: backlog-config.yml host is plain http; use https (http only to localhost)." >&2
    exit 2
  } ;;
esac

# glab is handed project_id as --repo, which reads a group/project path and
# never a numeric id, and also reads a URL, a Git URL or HOST/GROUP/PROJECT,
# any of them naming a host of its own. So it is a group/project path and
# nothing else, and a path of three segments or more does not open with a
# dotted one, which glab may take for a host.
if ! printf '%s\n' "$PROJECT_ID" | LC_ALL=C grep -Eq \
  '^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)+$' ||
  printf '%s\n' "$PROJECT_ID" | LC_ALL=C grep -Eq '^[^/]*\.[^/]*/[^/]+/'; then
  echo "error: backlog-config.yml project_id is not a group/project path (a numeric id: write the project's path)." >&2
  exit 2
fi

# `glab` reads the host from the GITLAB_HOST env var; --repo takes the
# "group/project" path.
export GITLAB_HOST="$HOST"
export PROJECT_ID

# project_path -- project_id as one API path segment: the `group/project` path
# URL-encoded. `-j`, never `-r`: no newline is written,
# so a native Windows jq.exe has none to turn into CRLF.
project_path() { jq_lf -jn --arg p "$PROJECT_ID" '$p | @uri'; }

# require_issue_number <id> — <id> as a bare decimal issue number on stdout, or
# a refusal on stderr and status 2. Every script that takes an id runs it first:
# the id reaches a URL path, a query variable or a file glob, so it is digits
# and nothing else — never a URL, an `@file` or query text. Zero padding is
# dropped (`042` is 42, never octal). Every copy is the same text
# (tests/scripts/backlog_issue_number_test.ts).
require_issue_number() {
  local n=${1:-}
  n=${n#"${n%%[!0]*}"}
  if [[ $n =~ ^[1-9][0-9]{0,9}$ ]]; then printf '%s\n' "$n"; return 0; fi
  printf '%s: not an issue number: %q\n' "${0##*/}" "${1:-}" >&2
  return 2
}
