#!/usr/bin/env bash
# Every task of the project, every page of `GET /tasks` read — Specnaut Project.
# The read behind the **list**, **column** and **open children** rows.
#
# One answer of `GET /tasks` holds at most 200 tasks: `{ ok, tasks, truncated,
# cursor, hasMore }`. The next page is read with `&cursor=<cursor>` while
# `hasMore` is true, each through `request.sh` beside this script, so a board of
# 201 tasks is not read as one of 200. A deployment that predates paging sends
# no `hasMore`: its one answer is the list, unless it says it cut it
# (`truncated: true`), which fails: it cannot say where the rest is.
#
# Usage: tasks.sh [<name>=<value>]...
#   each argument a filter the API takes, sent on every page:
#   `tasks.sh parentNumber=42`, `tasks.sh includeArchived=true`. `projectKey`
#   and `cursor` are this script's own and are refused.
# Output: `{"tasks": [...]}`, every page's tasks in the order the API gave
# them — the shape of one answer, so a row reads `.tasks[]` either way.
# Exit: 0 · 2 a filter that is not `<name>=<value>`, or one the script owns,
# or request.sh's own refusal (configuration, no token) · 22 a page that
# cannot be read (an HTTP error — a stale cursor is a 422), an answer that is
# not one JSON document with a task list, a list cut by a deployment that cannot
# page, a page naming more without a cursor,
# a cursor the API already gave, or more than MAX_PAGES pages. stderr says
# which page and why. Any failure prints no task: a partial list is never
# printed as if it were the board.
set -euo pipefail

here=$(dirname "$0")
# shellcheck source=../../../specnaut/scripts/bash/common.sh
. "$here/../bash/common.sh"

# The bound on one read: 100 pages of up to 200 tasks. A deployment that keeps
# answering `hasMore` past it is looping, not listing a board; the read stops
# and says so rather than run without end.
MAX_PAGES=100

QUERY=""
for a in "$@"; do
  # A name and a plain, non-empty value: nothing that adds a parameter, or
  # reads as more than one word in a query string.
  if ! [[ $a =~ ^([A-Za-z][A-Za-z0-9]*)=[A-Za-z0-9._~-]+$ ]]; then
    printf 'tasks.sh: not a <name>=<value> filter: %q\n' "$a" >&2
    exit 2
  fi
  case ${BASH_REMATCH[1]} in projectKey | cursor)
    echo "tasks.sh: '${BASH_REMATCH[1]}' is set by tasks.sh itself, never by a filter" >&2
    exit 2 ;;
  esac
  QUERY+="&$a"
done

# One answer -> `end`, `more <cursor, percent-encoded>`, or `refused <why>` when
# it is no page: no task list, a `hasMore` neither true, false nor absent, or
# more to read with no cursor. `@uri` keeps an opaque cursor one query value: a
# `+` in it is not read as a space, a `&` not as another parameter. `strict`
# encodes the `!*'()` jq 1.6's `@uri` leaves as they are, which request.sh
# refuses in a path; project_tasks.ts's encodeCursor sends the same bytes.
# shellcheck disable=SC2016  # jq program.
NEXT='
  def strict: gsub("!"; "%21") | gsub("[*]"; "%2A") | gsub("\u0027"; "%27")
    | gsub("[(]"; "%28") | gsub("[)]"; "%29");
  if (.tasks | type) != "array" then "refused no task list"
  elif .hasMore == true then
    if (.cursor | type) == "string" and .cursor != "" then "more \(.cursor | @uri | strict)"
    else "refused more pages and no cursor" end
  elif .hasMore == false then "end"
  elif .hasMore == null then
    if .truncated == true then "refused cannot page past its cap, where this deployment cut the list"
    else "end" end
  else "refused hasMore is not true or false" end'

PAGES=""
SEEN=$'\n'
cursor=""
page=0
while :; do
  page=$((page + 1))
  path="/tasks?projectKey={project}$QUERY"
  [ -z "$cursor" ] || path+="&cursor=$cursor"
  rc=0
  answer=$(bash "$here/request.sh" GET "$path") || rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "tasks.sh: page $page of the task list could not be read; no task is printed" >&2
    # request.sh's 2 (configuration, token) is kept; anything else is a failed read.
    [ "$rc" -eq 2 ] && exit 2
    exit 22
  fi
  # Exactly one JSON document is a page: a 200 with no body reaches here as
  # nothing, and two documents would be read as two pages of one answer.
  if ! next=$(printf '%s' "$answer" |
    jq_lf -r -n "[inputs] | if length == 1 then .[0] | ($NEXT) else \"refused is not a page of tasks\" end"); then
    echo "tasks.sh: page $page could not be judged; no task is printed" >&2
    exit 22
  fi
  case $next in
    end) PAGES+="$answer"$'\n'; break ;;
    "more "?*) PAGES+="$answer"$'\n'; cursor=${next#more } ;;
    "refused "*) echo "tasks.sh: page $page: ${next#refused }; no task is printed" >&2; exit 22 ;;
    *) echo "tasks.sh: page $page could not be judged; no task is printed" >&2; exit 22 ;;
  esac
  case $SEEN in *$'\n'"$cursor"$'\n'*)
    echo "tasks.sh: page $page: repeated a cursor the API already gave; no task is printed" >&2
    exit 22 ;;
  esac
  SEEN+="$cursor"$'\n'
  if [ "$page" -ge "$MAX_PAGES" ]; then
    echo "tasks.sh: the task list runs past $MAX_PAGES pages; no task is printed" >&2
    exit 22
  fi
done

printf '%s' "$PAGES" | jq_lf -c -n '{tasks: [inputs | .tasks[]]}'
