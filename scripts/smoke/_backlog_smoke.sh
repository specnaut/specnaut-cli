# shellcheck shell=bash
# Sourced by the four smoke-backlog-<backend>.sh scripts (cli#846): what every
# backend installs since the backend is driven from backlog.md's commands —
# secret-scan.sh, read-items.sh, _issue_text.sh, item-record.sh, plus the
# backend's own few — and what it no longer installs.

# The per-operation scripts the Markdown replaced; none may be installed.
RETIRED_BACKLOG_SCRIPTS="add.sh edit.sh move.sh close.sh list.sh view.sh label.sh link.sh
  apply-plan.sh _apply_plan.sh _backlog_plan.sh _backlog_args.sh _backlog_scope.sh _clean_text.sh
  cascade-check.sh parent-of.sh propagate-parent-status.sh close-shipped.sh _close_shipped.sh
  sweep-closed.sh move-batch.sh groom-columns.sh groom-verify.sh detect-fields.sh set-field.sh
  ensure-labels.sh clarify-comment.sh render-index.sh kanban.sh _board.sh _open_url.sh
  columns.sh reconcile.sh _project_send.sh"

# backlog_smoke_common <backend> <kept script>… — from the scaffold's root.
backlog_smoke_common() {
  local backend=$1 s
  shift
  echo "═══ cli#846  $backend: the kept scripts, and none of the retired ones ═══"
  check "lock records the $backend backend" \
    "grep -q 'backlog_backend: $backend' .specnaut/installed.lock"
  check "backlog.md renders the $backend section and no other, no marker left" \
    "grep -q 'Backend: ' .claude/skills/task/backlog.md && [ \"\$(grep -c '^## Backend: ' .claude/skills/task/backlog.md)\" = 1 ] &&
     ! grep -q 'BEGIN: backend=' .claude/skills/task/backlog.md"
  for s in secret-scan.sh plan-check.sh read-items.sh _issue_text.sh item-record.sh "$@"; do
    check "$s installed + executable" "[ -x .specnaut/scripts/backlog/$s ]"
  done
  for s in $RETIRED_BACKLOG_SCRIPTS; do
    check "$s not installed" "[ ! -e .specnaut/scripts/backlog/$s ]"
  done
  [ "$backend" = project ] ||
    check "no agent attribution on $backend (cli#882)" \
      '[ ! -e .specnaut/scripts/backlog/attribute.sh ] && ! grep -q SPECNAUT_AGENT .claude/skills/task/SKILL.md'
  check "groom-rules.sh not installed (the groom re-reads its items instead)" \
    '[ ! -e .specnaut/scripts/bash/groom-rules.sh ]'

  echo
  echo "═══ cli#846  $backend: secret-scan.sh judges the file that is then sent ═══"
  local d
  d=$(mktemp -d)
  printf 'token = ghp_%s\n' 0123456789abcdefABCDEF >"$d/secret.md"
  printf 'Plain words.\n<!-- hidden -->\n' >"$d/hidden.md"
  printf 'Plain words, and `/task implement 4` in code.\n/close\n' >"$d/quick.md"
  printf '## Why\n\nUsers export by hand.\n' >"$d/clean.md"
  check "a credential is refused as secret with its line and the repair, its text never printed" \
    "out=\$(bash .specnaut/scripts/backlog/secret-scan.sh '$d/secret.md' 2>&1); [ \$? = 1 ] &&
     case \$out in 'REFUSED secret on line 1: '*'scan the file again'*) ! grep -qF ghp_ <<<\"\$out\" ;; *) false ;; esac"
  check "an HTML comment is cleaned out of the file, which then passes (cli#866)" \
    "[ \"\$(bash .specnaut/scripts/backlog/secret-scan.sh '$d/hidden.md' 2>/dev/null)\" = CLEAN ] &&
     [ \"\$(cat '$d/hidden.md')\" = 'Plain words.' ]"
  check "clean text passes, said CLEAN" "[ \"\$(bash .specnaut/scripts/backlog/secret-scan.sh '$d/clean.md')\" = CLEAN ]"
  if [ "$backend" = gitlab ]; then
    check "a quick action is escaped on gitlab, and the file passes (cli#866)" \
      "[ \"\$(bash .specnaut/scripts/backlog/secret-scan.sh '$d/quick.md' 2>/dev/null)\" = CLEAN ] &&
       grep -qx '\\\\/close' '$d/quick.md'"
  else
    check "a line opening with / passes on $backend, which runs no quick action" \
      "bash .specnaut/scripts/backlog/secret-scan.sh '$d/quick.md'"
  fi
  echo
  echo "═══ $backend: plan-check.sh checks plan values with a script ═══"
  printf '%s\n' '{"op":"move","target":5,"status":"Ready"}' '{"op":"move","target":"5; x","status":"Ready"}' >"$d/plan.jsonl"
  # On Specnaut Project a move is judged against the board's own columns, saved first.
  [ "$backend" != project ] ||
    printf '%s\n' '{"ok":true,"columns":[{"id":"c1","order":1,"name":"Ready"},{"id":"c9","order":9,"name":"Done"}]}' >"$d/columns.json"
  check "a value in its set is written for the rows, one outside it refused, the plan judged to the end" \
    "bash .specnaut/scripts/backlog/plan-check.sh '$d' >'$d/verdicts'; [ \$? = 1 ] &&
     grep -qx 'OK 1 move' '$d/verdicts' && grep -q '^REFUSED 2 target: ' '$d/verdicts' &&
     [ \"\$(tail -n 1 '$d/verdicts')\" = 'PLAN CHECKED' ] &&
     [ -f '$d/line-1.json' ] && [ ! -e '$d/line-2.json' ]"
  check "backlog.md checks plan values with plan-check.sh" \
    'grep -qF "bash .specnaut/scripts/backlog/plan-check.sh <d>" .claude/skills/task/backlog.md'
  check "backlog.md sends every text through a scanned file" \
    'grep -qF "Text goes through a scanned file." .claude/skills/task/backlog.md &&
     grep -qF ".specnaut/scripts/backlog/secret-scan.sh <file>" .claude/skills/task/backlog.md'
  rm -rf "$d"
}
