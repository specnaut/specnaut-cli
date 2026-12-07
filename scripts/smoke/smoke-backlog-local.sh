#!/usr/bin/env bash
# The local Markdown backend on a fresh scaffold (cli#846): the writes are file
# edits backlog.md describes; what ships is the read and the scan. A task file
# written as backlog.md's create describes it is read back by read-items.sh.
# backlog_smoke_common (_backlog_smoke.sh) checks the shared scripts every backend
# installs: secret-scan.sh, read-items.sh, _issue_text.sh and item-record.sh.
#
# Usage: smoke-backlog-local.sh <name>
set -euo pipefail

NAME="${1:?usage: smoke-backlog-local.sh <name>}"
. "$(dirname "$0")/_common.sh"
smoke_scaffold "$NAME"

backlog_smoke_common local _config.sh

check "the read and the scan this backend runs ship beside its scripts" \
  '[ -x .specnaut/scripts/backlog/item-record.sh ] && [ -x .specnaut/scripts/backlog/secret-scan.sh ] && [ -x .specnaut/scripts/backlog/plan-check.sh ] && [ -x .specnaut/scripts/backlog/read-items.sh ]'

echo
echo "═══ cli#846  local: create, move and close are file edits, read back by read-items.sh ═══"
check "backlog.md names the create, the move and the close as frontmatter edits" \
  'grep -qF "\`status: Backlog\`" .claude/skills/task/backlog.md &&
   grep -qF "| **move** | set \`status:\` and drop \`resolution:\`" .claude/skills/task/backlog.md &&
   grep -qF "\`status: Done\`, plus \`resolution: not-planned\`" .claude/skills/task/backlog.md'
mkdir -p .specnaut/backlog
# read-items.sh writes its file under TMPDIR: one directory for the whole run, removed at the end.
items_tmp=$(mktemp -d)
item() { printf -- '---\nnumber: 001\ntitle: First item\nstatus: %s\nsize:\npriority:\ncreated: 2026-01-01T00:00:00Z\n---\n\n## Why\n\nA reason.\n' "$1" >.specnaut/backlog/001-first-item.md; }
status_read() {
  local out file got
  out=$(TMPDIR="$items_tmp" bash .specnaut/scripts/backlog/read-items.sh 1) || return 1
  file=$(printf '%s\n' "$out" | sed -n 's/^ITEMS_FILE: //p')
  got=$(sed -n 's/^status: //p' "$file")
  [ "$got" = "$1" ]
}
for s in Backlog Ready Done; do
  item "$s"
  check "a task file at status $s reads back as $s" "status_read $s"
done
check "read-items.sh hands the title as a nonce-delimited block, never a bare line" \
  'out=$(TMPDIR="$items_tmp" bash .specnaut/scripts/backlog/read-items.sh 1) && f=$(printf "%s\n" "$out" | sed -n "s/^ITEMS_FILE: //p") &&
   grep -q "^<untrusted-issue-text nonce=\"[0-9a-f]\{32\}\" item=\"1\" field=\"title\"" "$f" &&
   ! grep -q "^title: " "$f"'
rm -rf "$items_tmp"
# cli#874: an address a tracker returns is linked or opened only when web_url keeps it.
check "_issue_text.sh's web_url keeps a plain https address and drops any other" \
  '. .specnaut/scripts/backlog/_issue_text.sh &&
   [ "$(jq -rn "$ISSUE_TEXT_JQ \"https://example.com/t/K-1\" | web_url" | tr -d "\r")" = https://example.com/t/K-1 ] &&
   [ "$(jq -n "$ISSUE_TEXT_JQ \"javascript:x\" | web_url" | tr -d "\r")" = null ]'

echo
check_context_file local

finish "BACKLOG-LOCAL"
