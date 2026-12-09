#!/usr/bin/env bash
# One record per task, as JSON Lines — Specnaut Project. The fetch `read-items.sh`
# reads.
#
# This script FETCHES and NORMALISES; it decides nothing. The board's columns
# once per run, then one `GET /tasks?number=` per task, each through
# `request.sh` beside it. Where each part of the record comes from:
#   item         the task number, as a string
#   title, body  the task's `title` and `body`
#   created      the task's `createdAt`; null without one
#   url          the task's `url`, its web address; null without one
#   author, association, by_viewer
#                CANNOT be read: a task payload names no author. null.
#   sizes        the task's `size`, upper-cased (the API carries `m`, `xl`, …)
#   priorities   the task's `priority`, upper-cased (`p1` → `P1`)
#   status       the name of the task's column (`columnId` → `/columns`)
#   comments     CANNOT be read: the API accepts a comment (`POST /comments`) but serves none back. Passed as null, so a task the
#                groom left with a clarification reads "comments unreadable" —
#                the only outcome this backend can prove is the ready column.
#   state        closed when the task sits in the done column — the last by
#                `order`, as the **columns** row names it — open otherwise.
#                Columns with no number `order`, or none, name no done column:
#                the task is not read, never guessed open
#   closed_reason
#                the task's `closeReason` (`completed`, `not_planned`) on a
#                closed task; "" on an open one, even one carrying a reason a
#                caller sent without the move
#
# Usage: item-record.sh <number>...
# Output: one JSON object per line, in the order given — or nothing at all:
# exit 2 when an argument is not a task number or a task cannot be fetched
# (API error, no such task, not authenticated, columns naming no done column).
set -euo pipefail

here=$(dirname "$0")
# shellcheck source=../../../specnaut/scripts/bash/common.sh
. "$here/../bash/common.sh"

require_issue_number() {
  local n=${1:-}
  n=${n#"${n%%[!0]*}"}
  if [[ $n =~ ^[1-9][0-9]{0,9}$ ]]; then printf '%s\n' "$n"; return 0; fi
  printf '%s: not an issue number: %q\n' "${0##*/}" "${1:-}" >&2
  return 2
}

[ "$#" -gt 0 ] || { echo "usage: item-record.sh <number>..." >&2; exit 2; }
ITEMS=()
for a in "$@"; do
  n=$(require_issue_number "$a") || exit 2
  ITEMS+=("$n")
done

if ! COLS=$(bash "$here/request.sh" GET "/columns?projectKey={project}"); then
  echo "item-record.sh: could not read the board's columns" >&2
  exit 2
fi

# One task's record, from the columns answer and the task read, in that order.
# shellcheck disable=SC2016  # jq program.
RECORD='
  input as $cols | input as $resp
  | ([$cols.columns[]? | { (.id): .name }] | add // {}) as $names
  | ($cols.columns // [] | if length > 0 and all(.[]; (.order | type) == "number")
      then max_by(.order).id else error("no done column") end) as $done
  | ($resp.task // error("no such task")) as $t
  | ($t.columnId != null and $t.columnId == $done) as $closed
  | def one($v): [$v | select(. != null and . != "") | tostring | ascii_upcase];
  { item: $item,
    title: ($t.title // ""),
    created: ($t.createdAt // null),
    url: ($t.url // null),
    body: ($t.body // ""),
    author: null,
    association: null,
    by_viewer: null,
    sizes: one($t.size),
    priorities: one($t.priority),
    status: ($names[$t.columnId // ""] // ""),
    comments: null,
    state: (if $closed then "closed" else "open" end),
    closed_reason: (if $closed then $t.closeReason // "" else "" end) }
'

# One task → one record on stdout. Fails (non-zero) when it cannot be read.
record() {
  local resp
  resp=$(bash "$here/request.sh" GET "/tasks?projectKey={project}&number=$1") || return 1
  printf '%s\n%s\n' "$COLS" "$resp" | jq_lf -n -c -e --arg item "$1" "$RECORD"
}

RECORDS=""
for num in "${ITEMS[@]}"; do
  rec=$(record "$num") || { echo "item-record.sh: #$num could not be read from Specnaut Project" >&2; exit 2; }
  RECORDS+="$rec"$'\n'
done
printf '%s' "$RECORDS"
