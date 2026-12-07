#!/usr/bin/env bash
# The GitLab backend on a fresh scaffold (cli#846): backlog.md names the `glab`
# commands, every text sent on stdin from a scanned file; a quick action is
# refused before anything is sent. No live `glab` call.
#
# Usage: smoke-backlog-gitlab.sh <name>
set -euo pipefail

NAME="${1:?usage: smoke-backlog-gitlab.sh <name>}"
. "$(dirname "$0")/_common.sh"
DIR="$(scenario_dir "$NAME")"

trap 'bash "$SMOKE_DIR/clean.sh" "$NAME" >/dev/null 2>&1 || true' EXIT

bash "$SMOKE_DIR/bootstrap-empty.sh" "$NAME" >/dev/null
(cd "$DIR" && deno run --allow-all "$CLI/src/main.ts" \
  init --here --no-git --ai claude --backlog gitlab \
  --backlog-url "https://gitlab.com/example/proj" >/dev/null 2>&1)

cd "$DIR"

check "backlog-config.yml carries host and project_id" \
  'grep -q "^host:" .specnaut/backlog-config.yml && grep -q "^project_id:" .specnaut/backlog-config.yml'
backlog_smoke_common gitlab _config.sh

check "the read and the scan this backend runs ship beside its scripts" \
  '[ -x .specnaut/scripts/backlog/item-record.sh ] && [ -x .specnaut/scripts/backlog/secret-scan.sh ] && [ -x .specnaut/scripts/backlog/plan-check.sh ] && [ -x .specnaut/scripts/backlog/read-items.sh ]'

echo
echo "═══ cli#846  gitlab: backlog.md names the commands ═══"
check "the create sends its JSON on stdin, built from the scanned files" \
  'grep -qF "jq -n --rawfile t <d>/title.txt --rawfile b <d>/body.md" .claude/skills/task/backlog.md &&
   grep -qF "glab api -X POST \"projects/<path>/issues\" -H \"Content-Type: application/json\" --input -" .claude/skills/task/backlog.md'
check "a move is the Status:: scoped label, a close closes the issue" \
  'grep -qF "glab issue update \"\$(jq -j .target <l>)\" --repo <p> --label \"Status::\$(jq -j .status <l>)\"" .claude/skills/task/backlog.md &&
   grep -qF "glab issue close \"\$(jq -j .target <l>)\" --repo <p>" .claude/skills/task/backlog.md'
check "LABELS.md names glab label create" 'grep -qF "glab label create" .specnaut/LABELS.md'

echo
check_context_file gitlab

finish "BACKLOG-GITLAB"
