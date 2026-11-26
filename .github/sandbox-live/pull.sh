#!/usr/bin/env bash
# The sandbox-linux job's image pull: the image .github/sandbox-live/Dockerfile pins by digest,
# pulled into every engine on the host (a run never pulls), and named in SPECNAUT_LIVE_IMAGE for
# the steps after. Each engine's copy must be for <image_arch> (Go's name: amd64, arm64), so a
# digest with no image for this machine fails here, not as a skipped or emulated run. Run from the
# repository's top, in CI:
#
#   .github/sandbox-live/pull.sh <image_arch>
set -euo pipefail

image_arch=${1:?usage: pull.sh <image_arch>}

from=$(sed -n 's/^FROM //p' .github/sandbox-live/Dockerfile)
ref="${from%%:*}@${from##*@}"
if ! [[ "$ref" =~ ^[a-z0-9][a-z0-9._/:-]*@sha256:[0-9a-f]{64}$ ]]; then
  echo "::error::.github/sandbox-live/Dockerfile does not pin an image by digest: $from"
  exit 1
fi
for engine in docker podman; do
  command -v "$engine" >/dev/null || continue
  for try in 1 2 3; do
    "$engine" pull --quiet "$ref" && break
    [ "$try" = 3 ] && { echo "::error::$engine could not pull $ref"; exit 1; }
    sleep 10
  done
  got=$("$engine" image inspect --format '{{.Architecture}}' "$ref")
  if [ "$got" != "$image_arch" ]; then
    echo "::error::$engine pulled $ref for $got, not $image_arch"
    exit 1
  fi
done
echo "SPECNAUT_LIVE_IMAGE=$ref" >> "$GITHUB_ENV"
