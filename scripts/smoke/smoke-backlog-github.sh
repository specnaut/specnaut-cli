#!/usr/bin/env bash
# The GitHub backend on a fresh scaffold (cli#846): backlog.md names the `gh`
# commands; set-status.sh resolves a single-select option's id, checked here
# against a stand-in `gh`. No live `gh` call.
#
# Usage: smoke-backlog-github.sh <name>
set -euo pipefail

NAME="${1:?usage: smoke-backlog-github.sh <name>}"
. "$(dirname "$0")/_common.sh"
DIR="$(scenario_dir "$NAME")"

trap 'bash "$SMOKE_DIR/clean.sh" "$NAME" >/dev/null 2>&1 || true' EXIT

bash "$SMOKE_DIR/bootstrap-empty.sh" "$NAME" >/dev/null
(cd "$DIR" && deno run --allow-all "$CLI/src/main.ts" \
  init --here --no-git --ai claude --backlog github \
  --backlog-url "https://github.com/orgs/example/projects/1" \
  --backlog-repo example/app >/dev/null 2>&1)

cd "$DIR"

check "backlog-config.yml carries repo and project_number" \
  'grep -q "^repo: \"example/app\"" .specnaut/backlog-config.yml && grep -q "^project_number: \"1\"" .specnaut/backlog-config.yml'
backlog_smoke_common github _config.sh set-status.sh

check "the read and the scan this backend runs ship beside its scripts" \
  '[ -x .specnaut/scripts/backlog/item-record.sh ] && [ -x .specnaut/scripts/backlog/secret-scan.sh ] && [ -x .specnaut/scripts/backlog/plan-check.sh ] && [ -x .specnaut/scripts/backlog/read-items.sh ]'
check "groom-report.md reports the columns and every failed move" \
  'grep -qF "Columns:    intake=" .claude/skills/task/groom-report.md && grep -qF "<the failed move'"'"'s error>" .claude/skills/task/groom-report.md'

echo
echo "═══ cli#846  github: backlog.md names the commands, set-status.sh the option ids ═══"
check "backlog.md creates with --body-file and closes before it moves" \
  'grep -qF "gh issue create --repo <repo> --title \"\$(cat <d>/title.txt)\" --body-file <d>/body.md" .claude/skills/task/backlog.md &&
   grep -qF "gh issue close \"\$(jq -j .target <l>)\" --repo <repo> --reason" .claude/skills/task/backlog.md'
check "backlog.md closes the issue rather than only moving the card" \
  'grep -qF "**Closing** — close the issue (don'"'"'t just move to Done)." .claude/skills/task/backlog.md'
mkdir -p .smoke-bin
cat >.smoke-bin/gh <<'GH'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$SMOKE_GH_LOG"
case "$1 $2" in
  "project view") echo '{"id":"PVT_1"}' ;;
  "project field-list") echo '{"fields":[{"id":"F_S","name":"Status","options":[{"id":"O_R","name":"Ready"}]}]}' ;;
  "project item-add") echo '{"id":"PVTI_9"}' ;;
esac
GH
chmod +x .smoke-bin/gh
export SMOKE_GH_LOG="$DIR/.smoke-gh.log"
check "set-status.sh sets the option by its id, on the issue's card" \
  'PATH="$PWD/.smoke-bin:$PATH" bash .specnaut/scripts/backlog/set-status.sh 9 Ready &&
   grep -qF "project item-edit --id PVTI_9 --project-id PVT_1 --field-id F_S --single-select-option-id O_R" "$SMOKE_GH_LOG"'
check "set-status.sh refuses an option the board does not have, writing nothing" \
  ': >"$SMOKE_GH_LOG"; ! PATH="$PWD/.smoke-bin:$PATH" bash .specnaut/scripts/backlog/set-status.sh 9 Shipped &&
   ! grep -q "item-edit" "$SMOKE_GH_LOG"'

echo
echo "═══ #69  LABELS.md ships, its labels created from its gh commands ═══"
check "LABELS.md names gh label create" 'grep -qF "gh label create" .specnaut/LABELS.md'

echo
check_context_file github

finish "BACKLOG-GITHUB"
