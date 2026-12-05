#!/usr/bin/env bash
# Set one single-select field of an issue's card on the configured Project V2:
# Status by default, Priority or Size with --field. `gh project item-edit`
# takes the field's and the option's ids, never their names, and resolving
# them is what Markdown cannot do reliably — so it is done here, once.
# The issue is added to the project first when it is not on it (adding an
# issue that is already there returns its card).
#
# Usage: set-status.sh <number> <option> [--field <name>]
#   <option>  the option's name, as the board shows it: `Ready`, `In progress`, `P1`, `M`;
#             matched case-insensitively
#   --field   the field's name, matched case-insensitively; default `Status`
# Output: `SET #<number> <field> <option>`.
# Exit: 0 set · 1 the project has no such field or option, its options listed
# on stderr (Priority, Size: write the label instead, `backlog.md`) · 2 usage
# or configuration · 3 the issue has no card on the project and none could be
# added · any other: the failing `gh` call's own exit.
set -euo pipefail

# shellcheck source=./_config.sh
. "$(dirname "$0")/_config.sh"

usage() { echo 'usage: set-status.sh <number> <option> [--field <name>]' >&2; exit 2; }
[ "$#" -eq 2 ] || [ "$#" -eq 4 ] || usage
NUM=$(require_issue_number "$1") || exit 2
OPTION=$2
FIELD=Status
if [ "$#" -eq 4 ]; then
  [ "$3" = --field ] && [ -n "$4" ] || usage
  FIELD=$4
fi
case "$PROJECT_NUMBER" in
  '' | *[!0-9]*) echo "set-status.sh: project_number '$PROJECT_NUMBER' is not a number" >&2; exit 2 ;;
esac

PROJECT_ID=$(gh project view "$PROJECT_NUMBER" --owner "$REPO_OWNER" --format json | jq_lf -r '.id')
FIELDS=$(gh project field-list "$PROJECT_NUMBER" --owner "$REPO_OWNER" --format json --limit 100)
# shellcheck disable=SC2016  # jq program.
IDS=$(printf '%s' "$FIELDS" | jq_lf -r --arg f "$FIELD" --arg o "$OPTION" '
  [.fields[]? | select(((.name // "") | ascii_downcase) == ($f | ascii_downcase)) | select(.options != null)]
  | first // empty
  | .id + "\t" + ([.options[] | select((.name | ascii_downcase) == ($o | ascii_downcase)) | .id] | first // "")')
FIELD_ID=${IDS%%$'\t'*}
OPTION_ID=${IDS#*$'\t'}
if [ -z "$IDS" ] || [ -z "$FIELD_ID" ]; then
  echo "set-status.sh: Project #$PROJECT_NUMBER has no single-select field '$FIELD'" >&2
  exit 1
fi
if [ -z "$OPTION_ID" ]; then
  echo "set-status.sh: '$FIELD' has no option '$OPTION'; its options:" >&2
  # shellcheck disable=SC2016  # jq program.
  printf '%s' "$FIELDS" | jq_lf -r --arg f "$FIELD" '.fields[]?
    | select(((.name // "") | ascii_downcase) == ($f | ascii_downcase)) | .options[]?.name | "  " + .' >&2
  exit 1
fi

ITEM_ID=$(gh project item-add "$PROJECT_NUMBER" --owner "$REPO_OWNER" \
  --url "https://github.com/$REPO/issues/$NUM" --format json | jq_lf -r '.id')
[ -n "$ITEM_ID" ] && [ "$ITEM_ID" != null ] || { echo "set-status.sh: #$NUM has no card on Project #$PROJECT_NUMBER" >&2; exit 3; }

gh project item-edit --id "$ITEM_ID" --project-id "$PROJECT_ID" \
  --field-id "$FIELD_ID" --single-select-option-id "$OPTION_ID" >/dev/null
echo "SET #$NUM $FIELD $OPTION"
