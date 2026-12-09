#!/usr/bin/env bash
# Writes dist/release-notes.md, the body of the GitHub Release: release.yml's "Generate release
# notes" step, run from the repository root with GH_TOKEN in its env.
#
# `--strict` fails the build on any PR-body retrieval failure, before the "Create release" step
# publishes, so an incomplete Adoption guide can never ship silently. `--allow-env` is added for
# explicitness (the token reaches `gh` via subprocess env inheritance regardless).
#
# `--highlights` is passed only when the file exists and is not empty, so a release without a
# hand-written lead still produces byte-identical notes. A named-but-unreadable file is a hard
# error inside gen-changelog.ts: the one section a human authored must never go missing quietly.
set -euo pipefail

HIGHLIGHTS=.specnaut/release/HIGHLIGHTS.md
args=(--strict)
if [ -s "$HIGHLIGHTS" ]; then args+=(--highlights "$HIGHLIGHTS"); fi
exec deno run --allow-read --allow-write --allow-run --allow-env scripts/gen-changelog.ts "${args[@]}"
