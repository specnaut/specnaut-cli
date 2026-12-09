#!/usr/bin/env bash
# One request to Specnaut Project — every Specnaut Project script reaches it through this one.
# `backlog.md` names every call the backend makes; this script keeps the token
# where prose cannot: it comes from `specnaut project token` and reaches curl on
# stdin, never on a command line and never on stdout.
#
# Usage: request.sh <method> <path> [< body.json]
#   <method>  GET, POST, PATCH, PUT or DELETE
#   <path>    under the API base (`<api_url>/api/v1`), starting with `/`; every
#             `{project}` in it is replaced by the configured project key:
#             `request.sh GET '/tasks?projectKey={project}&number=42'`
#   stdin     the JSON body of a POST, PATCH or PUT, sent from a private file; its
#             `projectKey` must be the configured key, and a PUT's `agent` the seat below
# SPECNAUT_AGENT: the acting agent's seat (`developer`). A POST, PATCH or DELETE carries it as
# X-Specnaut-Agent; one that is not a seat is said on stderr and left off, never fatal.
# SPECNAUT_REQUEST_ONCE=1: one attempt of at most 5s, nothing resent (best-effort callers).
# Output: the answer's JSON, each string kept printable (a body keeps its lines), per `_issue_text.sh`.
# Exit: 0 · 2 usage, configuration, no token, no body or one naming another
# project or agent · 22 an HTTP error (a 429 or 503 once its retries are spent), a
# redirect (no request follows one), or an answer that is not JSON.
#
# Configuration: `api_url` and `project_key` in `.specnaut/backlog-config.yml`.
# No credential is stored there: `specnaut project login` keeps it in the OS
# keychain; CI sets SPECNAUT_PROJECT_TOKEN. `specnaut project token` decides which
# deployment may receive it, never the repository alone.
set -euo pipefail
set +o xtrace # The token is in this script's variables: never in a trace, under `bash -x` too.

usage() { echo "usage: request.sh <GET|POST|PATCH|PUT|DELETE> <path> [< body.json]" >&2; exit 2; }
[ "$#" -eq 2 ] || usage
METHOD=$1
case $METHOD in GET | POST | PATCH | PUT | DELETE) ;; *) usage ;; esac
here=$(CDPATH="" cd "$(dirname "$0")" && pwd)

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

CONFIG="$here/../../backlog-config.yml"
[ -f "$CONFIG" ] || { echo "error: .specnaut/backlog-config.yml not found. Run \`specnaut init --backlog project\` first." >&2; exit 2; }

# A YAML scalar: a quoted value up to its closing quote, or a bare one up to an
# inline `# comment` — the shape renderProjectConfig writes. A CRLF checkout's \r
# is dropped first.
extract() {
  awk -v key="$1" '
    $0 ~ "^"key":" {
      sub(/\r$/, "")
      sub("^"key":[[:space:]]*", "")
      if ($0 ~ /^"/) { sub(/^"/, ""); sub(/".*$/, "") }
      else if ($0 ~ /^'"'"'/) { sub(/^'"'"'/, ""); sub(/'"'"'.*$/, "") }
      else { sub(/[[:space:]]+#.*$/, ""); sub(/[[:space:]]+$/, "") }
      print
      exit
    }
  ' "$CONFIG"
}
API_URL=$(extract api_url)
PROJECT_KEY=$(extract project_key)
for _f in "api_url:$API_URL" "project_key:$PROJECT_KEY"; do
  [ -n "${_f#*:}" ] || { echo "error: backlog-config.yml is missing '${_f%%:*}'." >&2
    echo "Run \`specnaut project login\` to authenticate and link a project." >&2; exit 2; }
done

# The key reaches a query string: letters, digits, `_` and `-`, nothing a URL
# reads as more than a name.
if ! printf '%s\n' "$PROJECT_KEY" | LC_ALL=C grep -Eq '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'; then
  echo "error: backlog-config.yml project_key is not a plain key." >&2
  exit 2
fi

# curl is handed this string, and is not the parser `specnaut project token` judged
# it with: only a plain http(s) base passes, and plain http only to a loopback
# host -- the rule normalizeApiUrl holds (tests/scripts/project_request_config_test.ts
# keeps the two equal). LC_ALL=C keeps the classes ASCII whatever the locale.
if ! printf '%s\n' "$API_URL" |
  LC_ALL=C grep -Eq '^https?://([A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*|\[::1\])(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$'; then
  echo "error: backlog-config.yml api_url is not a plain http(s) URL." >&2
  exit 2
fi
# The token would cross the network in clear over plain http; loopback stays.
case $API_URL in http://*)
  LC_ALL=C grep -Eiq '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/|$)' <<<"$API_URL" || {
    echo "error: backlog-config.yml api_url is plain http; use https (http only to localhost)." >&2
    exit 2
  } ;;
esac

# The path joins the API base as it is: a plain path and query, nothing that
# names another host or carries a space. grep judges a line at a time, so a
# control character (a newline among them) is refused first, anywhere in it.
REQ_PATH=${2//\{project\}/$PROJECT_KEY}
if [[ $REQ_PATH == *[[:cntrl:]]* ]] ||
  ! printf '%s\n' "$REQ_PATH" | LC_ALL=C grep -Eq '^/[A-Za-z0-9._~/?&=%:,+-]*$'; then
  echo "request.sh: not a plain API path: $(printf '%q' "$2")" >&2
  exit 2
fi

# A seat, as the API takes it: lowercase words of letters and digits joined by `-`, a letter
# first, 40 characters at most. Judged byte by byte (LC_ALL=C), as a whole string. A PUT is an
# attribution: its body names the agent, and must name this one.
AGENT=${SPECNAUT_AGENT:-} seat='^[a-z][a-z0-9]*(-[a-z0-9]+)*$'
if [ -n "$AGENT" ] && ! (LC_ALL=C; [ "${#AGENT}" -le 40 ] && [[ $AGENT =~ $seat ]]); then
  [ "$METHOD" != PUT ] || { echo "request.sh: SPECNAUT_AGENT is not a seat; nothing was sent" >&2; exit 2; }
  echo "request.sh: SPECNAUT_AGENT is not a seat; it is left off." >&2; AGENT=""
fi

# The body is read before the token is asked for: no body, no request.
dir=$(mktemp -d "${TMPDIR:-/tmp}/project-body.XXXXXXXX") || { echo "request.sh: no temporary directory" >&2; exit 2; }
trap 'rm -rf -- "$dir"' EXIT
chmod 700 "$dir"
# A native Windows curl opens a Windows path, not the one MSYS shows bash.
cdir=$dir; if command -v cygpath >/dev/null 2>&1; then cdir=$(cygpath -m "$dir"); fi
REQ_ARGS=()
case $METHOD in POST | PATCH | PUT)
  cat >"$dir/body.json" || { echo "request.sh: could not read the request body" >&2; exit 2; }
  [ -s "$dir/body.json" ] || { echo "request.sh: no request body on stdin; nothing was sent" >&2; exit 2; }
  # A read names its project through {project}, the configured key; a write names it in the
  # body, which a row fills from the key the session typed. Held to the same key here, so no
  # write reaches another project. The body is never echoed: it may hold issue text.
  jq_lf -e --arg k "$PROJECT_KEY" '.projectKey == $k' <"$dir/body.json" >/dev/null 2>&1 ||
    { echo "request.sh: the request body names another project than project_key; nothing was sent" >&2; exit 2; }
  [ "$METHOD" != PUT ] || jq_lf -e --arg a "$AGENT" '$a != "" and .agent == $a' <"$dir/body.json" >/dev/null 2>&1 ||
    { echo "request.sh: the request body names another agent than SPECNAUT_AGENT; nothing was sent" >&2; exit 2; }
  REQ_ARGS=(-H "Content-Type: application/json" --data-binary "@$cdir/body.json") ;;
esac
case $METHOD in POST | PATCH | DELETE) [ -z "$AGENT" ] || REQ_ARGS+=(-H "X-Specnaut-Agent: $AGENT") ;; esac

# A fresh access token (refreshed transparently; SPECNAUT_PROJECT_TOKEN for CI).
# A failure has said why on stderr: logged out, Specnaut Project unavailable, or a redirect.
unset API_TOKEN
API_TOKEN=$(specnaut project token --api-url "$API_URL") || exit 2
case "$API_TOKEN" in
  '' | *[[:cntrl:]]*) echo "error: \`specnaut project token\` returned an unusable token." >&2; exit 2 ;;
esac

# shellcheck source=./_issue_text.sh
. "$here/_issue_text.sh"
# Every `url` (a task's, a board's) is kept only as a plain web address, else null: the
# session links to it, and `/task kanban` opens the board's. A key is judged once cleaned:
# `url\u0001` is `url` to every reader after this, and must not pass unchecked.
PROJECT_JSON="$ISSUE_TEXT_JQ"'
  def clean:
    if type == "object" then
      with_entries((.key |= text) | .key as $k
        | .value |= (if $k == "body" and type == "string" then body elif $k == "url" then web_url else clean end))
    elif type == "array" then map(clean)
    elif type == "string" then text
    else . end;
  clean'

# retry_wait: whether a 429 or a 503 is sent again, and after how long.
# shellcheck source=./_retry_wait.sh
. "$here/_retry_wait.sh"

# curl reads no config file (`-q`); the Authorization header comes on stdin, anew per attempt;
# a connection gets 10s, a request in flight no limit (a cut write ends in doubt), both 5s under
# SPECNAUT_REQUEST_ONCE. No `-f`: a status but 2xx exits 22, a 3xx too; retry_wait's are resent.
attempt=1 waited=0 once=${SPECNAUT_REQUEST_ONCE:-} limit=(--connect-timeout 10)
[ "$once" != 1 ] || limit=(--connect-timeout 5 --max-time 5)
while :; do
  rm -f -- "$dir/headers"; rc=0
  out=$(printf 'Authorization: Bearer %s\n' "$API_TOKEN" |
    curl -q -H @- -sS "${limit[@]}" -D "$cdir/headers" -w '\n%{http_code}' -X "$METHOD" \
      "${API_URL%/}/api/v1$REQ_PATH" ${REQ_ARGS[@]+"${REQ_ARGS[@]}"}) || rc=$?
  [ "$rc" -eq 0 ] || exit "$rc"
  code=${out##*$'\n'}
  case $code in
    2??) break ;;
    3*) echo "error: Specnaut Project redirected the request, and the CLI follows no redirect: check the API URL." >&2; exit 22 ;;
    429 | 503) [ "$once" != 1 ] || { echo "error: Specnaut Project answered HTTP $code; not sent again." >&2; exit 22; }
      delay=$(retry_wait "$code" "$METHOD" "$attempt" "$waited" "$dir/headers") || exit 22 ;;
    *) echo "error: Specnaut Project answered HTTP $code." >&2; exit 22 ;;
  esac
  sleep "$delay"
  attempt=$((attempt + 1)) waited=$((waited + delay))
done
out=${out%$'\n'*}
[ -n "$out" ] || exit 0
if ! printf '%s' "$out" | jq_lf "$PROJECT_JSON" 2>/dev/null; then
  if ! jq_lf -n "\"\" | $PROJECT_JSON" >/dev/null 2>&1; then
    echo "error: the Specnaut Project scripts cannot run on this version of jq; install 1.6 or later." >&2; exit 22
  fi
  echo "error: Specnaut Project answered with something other than JSON." >&2; exit 22
fi
