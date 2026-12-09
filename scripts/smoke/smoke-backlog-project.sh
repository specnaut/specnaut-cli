#!/usr/bin/env bash
# The Specnaut Project backend on a fresh scaffold (cli#846): every call goes
# through request.sh, which keeps the token off every command line. No live
# API call: the checks stop before a token is asked for.
#
# Usage: smoke-backlog-project.sh <name>
set -euo pipefail

NAME="${1:?usage: smoke-backlog-project.sh <name>}"
. "$(dirname "$0")/_common.sh"
DIR="$(scenario_dir "$NAME")"

trap 'bash "$SMOKE_DIR/clean.sh" "$NAME" >/dev/null 2>&1 || true' EXIT

bash "$SMOKE_DIR/bootstrap-empty.sh" "$NAME" >/dev/null
(cd "$DIR" && deno run --allow-all "$CLI/src/main.ts" \
  init --here --no-git --ai claude --backlog project >/dev/null 2>&1)

cd "$DIR"

check "credentials are NOT written into the config" \
  '! grep -qiE "token|secret|password|api_key" .specnaut/backlog-config.yml'
backlog_smoke_common project request.sh _retry_wait.sh attribute.sh

check "the read and the scan this backend runs ship beside its scripts" \
  '[ -x .specnaut/scripts/backlog/item-record.sh ] && [ -x .specnaut/scripts/backlog/secret-scan.sh ] && [ -x .specnaut/scripts/backlog/plan-check.sh ] && [ -x .specnaut/scripts/backlog/read-items.sh ]'

echo
echo "═══ cli#846  project: request.sh is the one door, and it guards the token ═══"
check "backlog.md sends every call through request.sh" \
  'grep -qF "bash .specnaut/scripts/backlog/request.sh POST /tasks < <d>/req.json" .claude/skills/task/backlog.md &&
   grep -qF "**No token is stored here.**" .claude/skills/task/backlog.md'
check "request.sh hands the token to curl on stdin, never as an argument" \
  'grep -qF "printf '"'"'Authorization: Bearer %s\\n'"'"' \"\$API_TOKEN\" |" .specnaut/scripts/backlog/request.sh &&
   grep -qF "curl -q -H @-" .specnaut/scripts/backlog/request.sh'
check "a plain-http api_url is refused before a token is asked for" \
  'cp .specnaut/backlog-config.yml .smoke-config.bak &&
   printf "backend: project\napi_url: \"http://project.example.com\"\nproject_key: K\n" >.specnaut/backlog-config.yml &&
   out=$(PATH="/nonexistent:$PATH" bash .specnaut/scripts/backlog/request.sh GET /columns 2>&1); rc=$?;
   mv .smoke-config.bak .specnaut/backlog-config.yml; [ $rc = 2 ] && printf "%s" "$out" | grep -q "plain http"'
check "a path that is not a plain API path sends nothing" \
  '! bash .specnaut/scripts/backlog/request.sh GET "//elsewhere.example/x"'

echo
echo "═══ project: a task list is read past its first page ═══"
check "tasks.sh ships beside request.sh, and the list rows read through it" \
  '[ -x .specnaut/scripts/backlog/tasks.sh ] &&
   grep -qF "| **list** | \`bash .specnaut/scripts/backlog/tasks.sh \\| jq" .claude/skills/task/backlog.md'
check "a filter tasks.sh owns is refused before a token is asked for" \
  'out=$(PATH="/nonexistent:$PATH" bash .specnaut/scripts/backlog/tasks.sh cursor=x 2>&1); rc=$?;
   [ $rc = 2 ] && printf "%s" "$out" | grep -q "set by tasks.sh itself"'

echo
echo "═══ cli#882  project: the acting agent is credited, best-effort ═══"
check "the task skill names the seat on every write, the status and the verdicts" \
  'grep -qF "export SPECNAUT_AGENT=<seat>" .claude/skills/task/SKILL.md &&
   grep -qF "attribute.sh status <key> <n>" .claude/skills/task/SKILL.md &&
   grep -qF "attribute.sh verdict" .claude/skills/task/SKILL.md'
check "an attribution that cannot be sent exits 0 and says so" \
  'out=$(SPECNAUT_AGENT=developer PATH="/nonexistent:$PATH" bash .specnaut/scripts/backlog/attribute.sh status K 1 working smoke 2>&1) &&
   printf "%s" "$out" | grep -q "attribute.sh: not sent"'

echo
check_context_file project

finish "BACKLOG-PROJECT"
