#!/usr/bin/env bash
# The sandbox-linux job's live suites, and what must have passed in them. Only seatbelt may skip
# on Linux: any other skip means the job's setup did not hold. And each backend's path must have
# produced a pass, not merely an absence of skips; the filter probe's on <arch>, the machine its
# bytes ran on. Run from the repository's top, in CI:
#
#   .github/sandbox-live/suites.sh <arch>
set -euo pipefail

arch=${1:?usage: suites.sh <arch>}

deno test --allow-read --allow-write --allow-run --allow-env \
  tests/integration/isolation_live_test.ts \
  tests/infrastructure/sandbox_*_live_test.ts 2>&1 | tee sandbox.log
skipped=$(grep -F '(skipped: needs' sandbox.log | grep -v seatbelt || true)
if [ -n "$skipped" ]; then
  echo "::error::a Linux live sandbox test skipped on a host set up for it"
  echo "$skipped"
  exit 1
fi
for want in 'isolation live: on container' 'isolation live: on bwrap' \
  'caps live: on container' 'caps live: on bwrap' 'bwrap live: in a user scope' 'podman hooks live' \
  "podman filter live ($arch)" "docker filter live ($arch)"; do
  grep -F "$want" sandbox.log | grep -q ' ok (' ||
    { echo "::error::no passing test for: $want"; exit 1; }
done
