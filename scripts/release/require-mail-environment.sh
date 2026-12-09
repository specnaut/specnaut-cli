#!/usr/bin/env bash
# The release-mail environment gate: `.specnaut/release/preflight.sh` runs this file, and
# tests/scripts/require_mail_environment_test.ts runs it against a stubbed `gh`. Needs REPO
# (owner/name).
#
# The announcement mail's credentials are secrets of the `release-mail` environment
# (release-mail.yml). An environment open to every branch hands them to any workflow a writer
# pushes, so the gate asks GitHub whether only the `v*` tags may deploy to it, and fails the
# release when anything else may. It reads with the operator's own `gh`, like
# require-tag-protection.sh.
#
# Pass when the environment does not exist (no secret can be in it yet: a notice says so), or when
# it is limited to custom policies and those are exactly one, the tag pattern `v*`. Anything else
# fails, closed: a policy for all branches, for protected branches, any other pattern or type,
# or an answer that could not be read.
#
# Exit: 0 absent or limited to the v* tags; 1 anything else.
set -uo pipefail

[ -n "${REPO:-}" ] || { echo "require-mail-environment: REPO is not set" >&2; exit 1; }
ENV_URL="repos/$REPO/environments/release-mail"

err="$(mktemp)"
trap 'rm -f "$err"' EXIT
if ! custom="$(gh api "$ENV_URL" --jq '.deployment_branch_policy.custom_branch_policies == true' 2>"$err")"; then
  if grep -q 'HTTP 404' "$err"; then
    echo "  notice: no release-mail environment yet; create it limited to the v* tags before adding its secrets"
    exit 0
  fi
  echo "FAIL could not read the release-mail environment of $REPO; an unanswered question is not a pass"
  exit 1
fi
if [ "$custom" != true ]; then
  echo "FAIL the release-mail environment is not limited to custom deployment policies"
  echo "  (Settings > Environments > release-mail: Selected branches and tags, the tag rule v*)"
  exit 1
fi

policies="$(gh api "$ENV_URL/deployment-branch-policies?per_page=100" \
  --jq '[.branch_policies[] | {name, type}]' 2>/dev/null)" || {
  echo "FAIL could not read the deployment policies of the release-mail environment"
  exit 1
}
if [ "$(jq -c . <<<"$policies" 2>/dev/null)" != '[{"name":"v*","type":"tag"}]' ]; then
  echo "FAIL the release-mail environment must allow exactly the tag rule v*, not: $policies"
  exit 1
fi
echo "  ok: the release-mail environment is limited to the v* tags"
