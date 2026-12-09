#!/usr/bin/env bash
# Waits for the release jobs of one release.yml run, then judges them: `.specnaut/release/postflight.sh`
# runs this, and tests/scripts/wait_release_jobs_test.ts runs it against a stubbed `gh`.
#
# Usage: wait-release-jobs.sh <run-id>      (needs REPO, owner/name)
#
# The release is every job but `announce`, the maintainers' mail, and the jobs it calls (GitHub
# names those `announce / <job>`). The mail runs after the release is published and may fail, or
# wait on its environment, without saying anything about what shipped: so this waits for `build`,
# the job every other release job feeds, and never for `announce`. `gh run watch` waited for the
# whole run, so a mail failure made postflight red and a mail awaiting approval kept it waiting.
#
# Green when `build` succeeded and no other release job ended other than success or skipped.
# Red otherwise, and when the run could not be read 10 times in a row. The mail's state is printed,
# never judged. RELEASE_JOBS_POLL_SECONDS (default 30) exists for the tests.
#
# Exit: 0 the release jobs are green; 1 they are not, or the run could not be read.
set -uo pipefail

RUN_ID="${1:-}"
[ -n "$RUN_ID" ] && [ -n "${REPO:-}" ] || { echo "usage: REPO=<owner/name> wait-release-jobs.sh <run-id>" >&2; exit 1; }
POLL="${RELEASE_JOBS_POLL_SECONDS:-30}"
MAIL='(.name == "announce" or (.name | startswith("announce / ")))'

unread=0
while :; do
  if json="$(gh run view "$RUN_ID" --repo "$REPO" --json status,jobs 2>/dev/null)" &&
    finished="$(jq -r \
      '.status == "completed" or any(.jobs[]; .name == "build" and .status == "completed")' \
      <<<"$json" 2>/dev/null)"; then
    unread=0
    [ "$finished" = true ] && break
  else
    unread=$((unread + 1))
    [ "$unread" -lt 10 ] || { echo "  could not read run $RUN_ID 10 times in a row"; exit 1; }
  fi
  sleep "$POLL"
done

failed="$(jq -r "[.jobs[] | select($MAIL | not) | select(.status == \"completed\")
  | select(.conclusion != \"success\" and .conclusion != \"skipped\")
  | \"\(.name): \(.conclusion)\"] | join(\", \")" <<<"$json")"
build="$(jq -r '[.jobs[] | select(.name == "build")][0] | .conclusion // "missing"' <<<"$json")"
mail="$(jq -r "[.jobs[] | select($MAIL) | \"\(.name): \(.conclusion // .status)\"] | join(\", \")" <<<"$json")"
echo "  the announcement mail, not judged: ${mail:-not started}"
if [ "$build" != success ] || [ -n "$failed" ]; then
  echo "  release jobs red: build ${build}${failed:+; $failed}"
  exit 1
fi
echo "  release jobs green"
