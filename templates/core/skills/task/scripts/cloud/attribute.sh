#!/usr/bin/env bash
# Agent attribution on a Specnaut Cloud board, through `request.sh` beside it: the acting
# agent's live status on a task, or a review seat's verdict. The agent is the seat
# SPECNAUT_AGENT names, the one every write `request.sh` sends carries.
#
# Usage: attribute.sh status <key> <number> <working|idle> [<line>]
#        attribute.sh verdict <key> <number> <pass|fail|needs_followup> [<critical> <high> <medium> <low>]
#   <key>     `project_key`, as every Cloud row names it; `request.sh` holds it to the config
#   <line>    shown beside a working status: control characters become spaces, then it is cut to
#             120 characters. Cloud drops a working status not sent again within 30 minutes.
#   counts    all four or none, each 0 to 10000
#
# Best-effort, always: attribution never fails what it reports on. Exit 0, whatever happens;
# anything not sent is one `attribute.sh: not sent: <why>` line on stderr, after `request.sh`'s
# own error when it is the one that refused.
set -uo pipefail

skip() { echo "attribute.sh: not sent: $*" >&2; exit 0; }
here=$(CDPATH="" cd "$(dirname "$0")" && pwd) || skip "the script's directory cannot be read"
# shellcheck source=../../../specnaut/scripts/bash/common.sh
. "$here/../bash/common.sh" || skip "the shared helpers cannot be read"
[ "$#" -ge 4 ] || skip "usage: attribute.sh <status|verdict> <key> <number> <state|verdict> [...]"
kind=$1 key=$2 number=$3 value=$4
shift 4
[ -n "${SPECNAUT_AGENT:-}" ] || skip "SPECNAUT_AGENT names no agent"
nat='^[1-9][0-9]{0,8}$' count='^(0|[1-9][0-9]{0,4})$'
[[ $number =~ $nat ]] || skip "not a task number: $(printf '%q' "$number")"

case $kind:$value in
  status:working | status:idle)
    [ "$#" -le 1 ] || skip "a status takes one line at most"
    path=/tasks/agent-status
    # A control character or a line or paragraph separator is a space; the cut counts a
    # character beyond U+FFFF twice, as a UTF-16 reader does, so no reader counts past 120.
    body=$(jq_lf -n --arg k "$key" --argjson n "$number" --arg a "$SPECNAUT_AGENT" --arg s "$value" \
      --arg l "${1-}" --argjson has "$#" '{projectKey: $k, number: $n, agent: $a, state: $s}
        + if $has == 0 then {} else {line: ([foreach ($l | explode[] | if . < 32 or (. >= 127
          and . < 160) or . == 8232 or . == 8233 then 32 else . end) as $c
          (0; . + (if $c > 65535 then 2 else 1 end); select(. <= 120) | $c)] | implode)} end') ;;
  verdict:pass | verdict:fail | verdict:needs_followup)
    [ "$#" -eq 0 ] || [ "$#" -eq 4 ] || skip "a verdict takes all four counts or none"
    for c in "$@"; do
      [[ $c =~ $count ]] && [ "$c" -le 10000 ] || skip "not a count from 0 to 10000: $(printf '%q' "$c")"
    done
    path=/tasks/review-verdict
    body=$(jq_lf -n --arg k "$key" --argjson n "$number" --arg a "$SPECNAUT_AGENT" --arg v "$value" \
      --arg c "$*" '{projectKey: $k, number: $n, agent: $a, verdict: $v}
        + if $c == "" then {} else {counts: ($c | split(" ") | map(tonumber)
          | {critical: .[0], high: .[1], medium: .[2], low: .[3]})} end') ;;
  *) skip "neither a status (working, idle) nor a verdict (pass, fail, needs_followup): $(printf '%q' "$kind $value")" ;;
esac
[ -n "$body" ] || skip "jq could not build the request"

# One attempt of at most 5s: a refusal (a 429, a 503) or a slow API never holds a phase.
printf '%s\n' "$body" | SPECNAUT_REQUEST_ONCE=1 bash "$here/request.sh" PUT "$path" >/dev/null ||
  skip "Specnaut Cloud did not take it (request.sh exit $?)"
