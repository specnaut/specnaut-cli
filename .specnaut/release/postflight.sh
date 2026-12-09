#!/usr/bin/env bash
# Specnaut CLI release postflight. Verifies the GitHub Release shipped end-to-end.
# Invoked AFTER the tag has been pushed and release.yml has been triggered.
# Usage: postflight.sh <tag>
set -euo pipefail

TAG="${1:?usage: postflight.sh <tag>}"
REPO="specnaut/specnaut-cli"

echo "▶ finding release.yml run for $TAG"
# release.yml is push-tag-triggered; the GitHub Actions API can take 5-30s to
# register a new run, so poll with retries before giving up. Search up to 20
# entries so back-to-back releases don't push our run off the page. The
# substitution is wrapped with `|| true` so transient gh failures (auth
# blip, rate limit during the post-release surge) don't kill the loop —
# they just count as "not found yet" and we retry.
run_id=""
for i in 1 2 3 4 5 6 7 8 9 10; do
  run_id="$(gh run list --workflow release.yml --limit 20 --json databaseId,headBranch --jq ".[] | select(.headBranch == \"$TAG\") | .databaseId" 2>/dev/null | head -1 || true)"
  [ -n "$run_id" ] && break
  echo "  waiting for release.yml run to appear ($i/10)…"
  sleep 15
done
[ -n "$run_id" ] || { echo "❌ no release.yml run found for $TAG after 150s of polling"; exit 1; }
echo "  run id: $run_id"

echo "▶ waiting for the release jobs of release.yml"
# Soft-warn, not exit. Under `set -e` a red job used to terminate postflight on
# this line — before the asset assertion, the tap check, the marketplace check,
# and above all the docs-site dispatch that refreshes specnaut.com/version.json.
# The bundled specnaut-guide agent reads that file to tell users whether they
# are behind, so a failure in a LATER, reversible publish step silently cost the
# version feed and the tool then told everyone they were up to date.
#
# Everything below runs after the release has already been published, which is
# why the rest of this script warns rather than aborts. This line is the one
# that did not, and #523 added a new way for the job to go red after publish,
# which made the cascade reachable. The failure still reaches the final status —
# this is about ordering, not about hiding it.
#
# The release jobs, not the whole run: the announcement mail runs after the
# release is published and may fail or wait on its environment without saying
# anything about what shipped. The script judges every job but that one.
run_failed=0
REPO="$REPO" bash scripts/release/wait-release-jobs.sh "$run_id" || run_failed=1
[ "$run_failed" -eq 1 ] && echo "⚠ release.yml run $run_id: release jobs ended red — verifying what shipped anyway"

echo "▶ verifying GitHub Release exists with assets"
asset_count="$(gh api "repos/$REPO/releases/tags/$TAG" --jq '.assets | length')"
[ "$asset_count" -ge 13 ] || { echo "FAIL release has $asset_count assets (expected 13 or more: 5 binaries, 5 checksums, the binary attestation bundle, install.sh and its attestation bundle)"; exit 1; }

# The two packaging channels PULL from this repository's public Releases API;
# nothing is pushed to them, and neither this repo nor they hold a credential
# for the other. Their own cron would pick this release up within the interval —
# dispatching here just removes the wait, using the operator's `gh` auth rather
# than a secret stored in a public repository.
#
# A dispatch exits 0 the moment GitHub ACCEPTS the request. That is not
# evidence of anything, which is why each dispatch is followed by reading the
# published artefact back.
# Both channels resolve exclusively through `releases/latest`. Nothing so far
# has checked that it points at THIS tag: `asset_count` above reads
# `releases/tags/$TAG`, which is true of a draft or a prerelease too. If latest
# still names the previous version, both syncs read it, print "already at
# <old> — nothing to do", and exit 0 GREEN having published nothing. A channel
# that ran and found nothing is indistinguishable from one that worked, so the
# check has to happen here, before they are asked to run at all.
echo "▶ verifying releases/latest points at $TAG"
# Three reads ten seconds apart: `latest` can lag a just-published release by a
# moment, and failing here skips every check below.
latest=""
for attempt in 1 2 3; do
  latest="$(gh api "repos/$REPO/releases/latest" --jq '.tag_name' 2>/dev/null || echo "")"
  [ "$latest" = "$TAG" ] && break
  [ "$attempt" -eq 3 ] || sleep 10
done
[ "$latest" = "$TAG" ] || {
  echo "❌ releases/latest is '${latest:-<unreadable>}', not $TAG — both packaging"
  echo "   syncs would no-op green. Mark $TAG as latest, then re-run this script."
  exit 1
}

# Dispatched through the REST endpoint, not `gh workflow run`. That command
# resolves the repository's default branch over GraphQL first, so it fails
# whenever the GraphQL quota is spent even though the dispatch itself is a
# REST call against a separate, usually untouched budget. That is not
# hypothetical: the v4.0.1 release hit it with graphql at 0/5000 and core at
# 4952/5000, and all three dispatches failed on a limit that did not apply to
# the work being asked for.
#
# Failures print their reason. The previous version discarded stderr, so a
# spent quota, a missing `workflow` scope and a 404 were the same message.
echo "▶ dispatching the packaging syncs (they pull; nothing is pushed to them)"
for target in homebrew-tap specnaut-marketplace; do
  dispatch_err="$(gh api -X POST \
    "repos/specnaut/$target/actions/workflows/sync-from-cli.yml/dispatches" \
    -f ref=main 2>&1 >/dev/null)"
  if [ -z "$dispatch_err" ]; then
    echo "  dispatched $target"
  else
    echo "  ⚠ could not dispatch $target — its cron will pick this up within the hour"
    echo "    $(printf '%s' "$dispatch_err" | head -1)"
  fi
done

echo "▶ verifying Homebrew tap formula bumped to ${TAG#v}"
# Read the formula itself, not a commit message. The message was the tell while
# a script here wrote it; now the tap writes its own, so the only thing that
# actually matters is what the published file declares. Soft-warn: the sync is
# asynchronous by design, and the release has already shipped by this point.
homebrew_warned=0
# 12 attempts, not 6: every recorded run of this sync so far took the "already
# at <version> — nothing to do" early exit, so the real bump path — one API read,
# four asset downloads, a rewrite, a commit and a push — has never been timed.
# 50s of sleep would have reported a warning on a completely healthy first run.
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
  formula="$(gh api repos/specnaut/homebrew-tap/contents/Formula/specnaut.rb \
    --jq '.content' 2>/dev/null | base64 -d 2>/dev/null || true)"
  case "$formula" in
    *"version \"${TAG#v}\""*) break ;;
  esac
  if [ "$attempt" -eq 12 ]; then homebrew_warned=1; else sleep 10; fi
done
if [ "$homebrew_warned" -eq 1 ]; then
  echo "⚠ tap formula does not declare ${TAG#v} yet — its sync runs on an hourly cron"
fi

# The docs site derives `version.json` from the latest CLI release at *build*
# time, and it only builds on a push to its own repo or on a nightly cron. So
# every release left the site announcing the previous version for up to a day
# — and `version.json` is exactly what the `specnaut-guide` agent reads to
# answer "am I up to date?". It answered "yes" to users who were not.
#
# Soft-warn, never fail: the release itself has already shipped by this point,
# and a docs rebuild that did not fire is a stale page, not a broken binary.
docs_warned=0
echo "▶ refreshing the docs site (version.json tracks the latest release)"
# REST, for the same reason as the two syncs above — `gh workflow run` needs
# GraphQL to resolve the default branch and dies with the quota rather than
# with the dispatch.
dispatch_err="$(gh api -X POST \
  repos/specnaut/specnaut-web/actions/workflows/pages.yml/dispatches \
  -f ref=main 2>&1 >/dev/null)" && dispatch_ok=1 || dispatch_ok=0
if [ "$dispatch_ok" -eq 1 ]; then
  # A dispatch exits 0 the moment GitHub *accepts* the request; it never
  # observes the resulting run. Dispatching therefore proves only that we have
  # permission. Poll the artefact itself — version.json is the thing the
  # `specnaut-guide` agent reads to answer "am I up to date?", so it is the
  # signal that matters, and checking it beats watching the job.
  echo "  dispatched specnaut-web pages.yml — waiting for version.json"
  published=""
  for _ in $(seq 1 18); do
    sleep 5
    published="$(curl -fsSL https://specnaut.com/version.json 2>/dev/null | grep -o '"version"[^,}]*' | grep -o '[0-9][^"]*' || true)"
    [ "$published" = "${TAG#v}" ] && break
  done
  if [ "$published" = "${TAG#v}" ]; then
    echo "  specnaut.com/version.json now reports ${TAG#v}"
  else
    echo "⚠ specnaut.com/version.json still reports '${published:-unreachable}' after 90s."
    echo "  The rebuild was dispatched; it may still be running, or it failed."
    docs_warned=1
  fi
else
  echo "⚠ could not dispatch specnaut-web pages.yml: ${dispatch_err:-no error output}"
  echo "  specnaut.com/version.json will report the previous version until the"
  echo "  nightly rebuild."
  docs_warned=1
fi

# Verify the marketplace catalog by reading the PUBLISHED file, not by trusting
# the sync step's exit code. That step reported `success` on every release from
# 2026-05-22 to 2026-08-21 while publishing nothing: its jq selector matched no
# entry, the tree stayed clean, and it took its "already up to date" branch.
#
# SOFT-WARN, not a hard failure: by this point the tag is pushed, the binaries
# are published and the Homebrew formula is bumped. A stale catalog means one
# distribution channel is behind — worth shouting about, not worth reporting the
# whole release as failed. The hard gate lives in the sync script itself, which
# now exits non-zero when it cannot prove it published.
# BEGIN catalog-check
marketplace_warned=0
echo "▶ verifying the marketplace catalog was published"
# Its own retry loop. This read used to be single-shot, and the only slack it
# had was however long the docs poll above happened to spend — which collapses
# to nothing when that poll's dispatch fails fast. A verification whose timing
# budget is an accident of an unrelated step's failure mode is not one.
# What it checks is the PUBLISHED catalog's `ref` on every entry, in both
# dialects (#633): the files are copied verbatim from this tag, so an entry on
# any other ref means the copy did not happen. And the Claude Code catalog goes
# through Claude Code's own validator, because a catalog whose only check was a
# version string installed nothing for every release until that was added.
catalog_refs=""
copilot_refs=""
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
  catalog_json="$(gh api repos/specnaut/specnaut-marketplace/contents/.claude-plugin/marketplace.json \
    -H 'Accept: application/vnd.github.raw' 2>/dev/null || true)"
  catalog_refs="$(printf '%s' "$catalog_json" | jq -r '[.plugins[].source.ref] | unique | join(",")' 2>/dev/null || true)"
  copilot_refs="$(gh api repos/specnaut/specnaut-marketplace/contents/.github/plugin/marketplace.json \
    -H 'Accept: application/vnd.github.raw' 2>/dev/null \
    | jq -r '[.plugins[].source.ref] | unique | join(",")' 2>/dev/null || true)"
  [ "$catalog_refs" = "$TAG" ] && [ "$copilot_refs" = "$TAG" ] && break
  [ "$attempt" -eq 12 ] || sleep 10
done
if [ "$catalog_refs" = "$TAG" ] && [ "$copilot_refs" = "$TAG" ]; then
  echo "  both catalogs pin every entry to $TAG"

  # Pinned is not installable: #633 was a resolution failure. Every entry must
  # name a plugin that exists at its path at $TAG, with this release's version,
  # and the published Claude catalog must list every plugin this release's
  # catalog does — the shipped settings enable one of them.
  for dialect in .claude-plugin .github/plugin; do
    published="$(gh api "repos/specnaut/specnaut-marketplace/contents/$dialect/marketplace.json" \
      -H 'Accept: application/vnd.github.raw' 2>/dev/null || true)"
    want="$(jq -r '[.plugins[].name] | sort | join(",")' "packaging/marketplace/$dialect/marketplace.json")"
    have="$(printf '%s' "$published" | jq -r '[.plugins[].name] | sort | join(",")' 2>/dev/null || true)"
    if [ "$have" != "$want" ]; then
      echo "⚠ $dialect catalog lists '${have:-unreadable}', this release lists '$want'"
      marketplace_warned=1
    fi
    for entry in $(printf '%s' "$published" | jq -r '.plugins[] | "\(.name)=\(.source.path)"' 2>/dev/null); do
      name="${entry%%=*}"
      path="${entry#*=}"
      got="$(gh api "repos/$REPO/contents/$path/.claude-plugin/plugin.json?ref=$TAG" \
        -H 'Accept: application/vnd.github.raw' 2>/dev/null | jq -r '.version' 2>/dev/null || true)"
      if [ "$got" = "${TAG#v}" ]; then
        echo "  $dialect: $name resolves at $path ($got)"
      else
        echo "⚠ $dialect: $name does not resolve to ${TAG#v} at $path (got '${got:-nothing}')"
        marketplace_warned=1
      fi
    done
  done

  if command -v claude >/dev/null 2>&1; then
    catalog_dir="$(mktemp -d)"
    mkdir -p "$catalog_dir/.claude-plugin"
    printf '%s' "$catalog_json" > "$catalog_dir/.claude-plugin/marketplace.json"
    # Captured once, then read: a rejecting validator in a pipeline under
    # `set -euo pipefail` would end this script here, before the attestation
    # and published-binary gates below ever ran.
    if validate_out="$(claude plugin validate "$catalog_dir" 2>&1)"; then
      echo "  Claude Code $(claude --version 2>/dev/null | awk '{print $1}') accepts the published catalog"
    else
      echo "⚠ Claude Code $(claude --version 2>/dev/null | awk '{print $1}') rejects the published catalog:"
      printf '%s\n' "$validate_out" | grep -E '❯|✘' | head -5 | sed 's/^/    /' || true
      marketplace_warned=1
    fi
    rm -rf "$catalog_dir"
  else
    echo "⚠ \`claude\` is not on PATH — the published catalog was NOT validated"
    marketplace_warned=1
  fi
else
  echo "⚠ marketplace catalogs pin '${catalog_refs:-unreadable}' (Claude Code) and '${copilot_refs:-unreadable}' (Copilot CLI), expected $TAG."
  echo "  Claude Code / Copilot CLI marketplace users are on the previous version."
  marketplace_warned=1
fi
# END catalog-check

# Soft-warn, like the two above. A self-update failure says the *operator's*
# binary is stale — `.specnaut/release/README.md` documents exactly that case,
# where the installed binary predates a fix to self-update itself. That is a
# different page at 3am from "the release is broken", and letting `set -e` abort
# here would throw away the tap and docs verdicts already computed.
selfupdate_warned=0
echo "▶ refreshing local binary"
if specnaut self-update; then
  local_version="$(specnaut --version | awk '{print $2}')"
  if [ "v$local_version" != "$TAG" ]; then
    echo "⚠ local binary at v$local_version, expected $TAG"
    selfupdate_warned=1
  fi
else
  echo "⚠ specnaut self-update failed — your local binary is not $TAG."
  echo "  This does not affect the published release; reinstall to catch up."
  selfupdate_warned=1
fi

# The attestation is the one asset whose CONTENT decides whether users can
# update at all. `asset_count` above proves it was uploaded; it passes just as
# happily on an empty file, on a bundle carrying another tag's identity, or on
# one whose signature does not check.
#
# So verify the published release with the verifier USERS RUN (cli#595).
#
# What this replaced: a jq read of the certificate SAN plus a count of the
# signed statement's subjects. Those caught a wrong-tag bundle and a short glob
# and touched none of the legs whose failure is fatal — the issuer chain, the
# DSSE signature, the artefact digests. Checking each binary's digest against
# the signed statement is strictly stronger than counting subjects (a bundle
# omitting a platform fails that platform), and `expectedSanUri` is the identity
# check the SAN grep approximated, so nothing was lost by deleting both. It also
# retires the jq expression's single-bundle-shape assumption, which
# `src/domain/sigstore/bundle.ts` deliberately does not share (cli#596).
#
# Why it had to be the shipped verifier and not more shell: the question is not
# "is this bundle valid by some standard" but "will the code in users' hands
# accept it". A re-implementation answers a different question.
#
# **This one is a HARD failure, unlike every other check below the publish
# line.** Those soft-warn on the deliberate ground that the release already
# shipped and the operator's next move is a patch either way. That ground does
# not reach here: a release whose signature does not verify is not a release
# with a warning on it — every installed client refuses it — and the operator's
# next action depends on being told plainly.
#
# The cost is a full download of every published asset. That is deliberate: the
# thing being checked is what users receive, and checking one platform would
# leave the other four exactly as unverified as before.
echo "▶ verifying published artefacts against the attestation"
verify_tmp="$(mktemp -d)"
if ! gh release download "$TAG" --repo "$REPO" --dir "$verify_tmp" --clobber >/dev/null 2>&1; then
  rm -rf "$verify_tmp"
  echo "❌ could not download the published assets for $TAG — the release could NOT be verified"
  exit 1
fi
if ! deno run --allow-read scripts/verify-release.ts --tag "$TAG" --dir "$verify_tmp"; then
  rm -rf "$verify_tmp"
  echo "❌ $TAG does not verify. Installed clients run this same check and will"
  echo "   refuse this release. Publish a patch, or unpublish."
  exit 1
fi

# The macOS binaries carry a Developer ID signature (cli#428), checked by the
# same script macos-smoke runs, with the team and identifier read from
# release.yml's `env:` — the one place they are written. HARD, like the
# attestation: an unsigned binary re-prompts every macOS user. It needs Apple's
# `codesign`; elsewhere it says it was skipped, never that it passed.
# BEGIN macos-signature-check
macsig_skipped=0
echo "▶ verifying the macOS binaries' Developer ID signature"
release_env() {
  local line
  while IFS= read -r line; do
    case "$line" in "  $1: "*) printf '%s' "${line#"  $1: "}"; return 0 ;; esac
  done < .github/workflows/release.yml
  return 1
}
if command -v codesign >/dev/null 2>&1; then
  if ! macsig_team="$(release_env MACOS_TEAM_ID)" || ! macsig_id="$(release_env MACOS_IDENTIFIER)"; then
    rm -rf "$verify_tmp"
    echo "❌ release.yml names no MACOS_TEAM_ID / MACOS_IDENTIFIER — nothing to check against"
    exit 1
  fi
  macsig_found=0
  for f in "$verify_tmp"/specnaut-macos-*; do
    case "$f" in *.sha256 | *"*") continue ;; esac
    macsig_found=$((macsig_found + 1))
    if ! bash scripts/release/check-macos-signature.sh "$macsig_team" "$macsig_id" "$f"; then
      rm -rf "$verify_tmp"
      echo "❌ ${f##*/} is not signed for release. macOS users get a Keychain prompt on"
      echo "   every update. Publish a patch."
      exit 1
    fi
  done
  if [ "$macsig_found" -eq 0 ]; then
    rm -rf "$verify_tmp"
    echo "❌ no macOS binary among the published assets"
    exit 1
  fi
else
  echo "⚠ codesign is not available here — the macOS signatures were NOT checked"
  macsig_skipped=1
fi
# END macos-signature-check
rm -rf "$verify_tmp"

# The installer users pipe into bash (cli#817), run as they run it: HARD, like the attestation it
# checks. Its gh may lack `attestation`; that is a skip, said as one, never a pass.
# BEGIN installer-check
installer_skipped=0
echo "> running the published installer"
installer_rc=0
bash .specnaut/release/check-published-installer.sh "$TAG" || installer_rc=$?
if [ "$installer_rc" -eq 3 ]; then
  installer_skipped=1
elif [ "$installer_rc" -ne 0 ]; then
  echo "FAIL the published install.sh does not install $TAG on its attestation. Publish a patch."
  exit 1
fi
# END installer-check

# The attestation proves the bytes are the ones the workflow built; it does not
# prove they RUN. Everything else that exercises the CLI — the test suite, the
# smoke suite, CI — runs the source tree. So run the binary self-update just
# installed, end to end, once (cli#632). A HARD failure for the same reason as
# the attestation: a binary that cannot scaffold a project is not a release
# with a warning on it. It needs the local binary to BE this release; when
# self-update did not get there, say the step was skipped — never that it passed.
publishedsmoke_skipped=0
echo "▶ running the published binary end to end"
if [ "$selfupdate_warned" -eq 1 ]; then
  echo "⚠ skipped — the local binary is not $TAG, so it is not the published one"
  publishedsmoke_skipped=1
elif ! bash .specnaut/release/smoke-published.sh "$TAG"; then
  echo "❌ $TAG is published but its binary fails a fresh init/check. Publish a"
  echo "   patch, or retract it (see /ship release, \"Rollback\")."
  exit 1
fi

# A fresh init is not what most users run on a release: they upgrade a project
# an earlier one made (cli#670). The same hard failure and the same skip rule;
# no earlier release to upgrade from is a skip, said as one, never a pass, and so
# is a project the previous release could not prepare: that says nothing of $TAG.
upgradesmoke_skip=""
echo "▶ upgrading a previous release's project with the published binary"
if [ "$selfupdate_warned" -eq 1 ]; then
  upgradesmoke_skip="the local binary is not $TAG"
else
  upgradesmoke_rc=0
  bash .specnaut/release/smoke-upgrade.sh "$TAG" || upgradesmoke_rc=$?
  if [ "$upgradesmoke_rc" -eq 3 ]; then
    upgradesmoke_skip="no release was published before $TAG"
  elif [ "$upgradesmoke_rc" -eq 4 ]; then
    upgradesmoke_skip="its project could not be prepared — re-run .specnaut/release/smoke-upgrade.sh $TAG"
  elif [ "$upgradesmoke_rc" -ne 0 ]; then
    echo "❌ $TAG is published but its binary fails to upgrade a previous release's"
    echo "   project. Publish a patch, or retract it (see /ship release, \"Rollback\")."
    exit 1
  fi
fi

# `|| true` is load-bearing: under `set -e` a bare `[ … ] && arr+=(…)` is exempt
# only while it is not the final command of the script. That makes the block
# position-dependent, and the next edit that moves it turns a green release red.
warnings=()
[ "$run_failed" -eq 1 ] && warnings+=("release.yml run $run_id: release jobs ended red — read its log before trusting this release") || true
[ "$homebrew_warned" -eq 1 ] && warnings+=("tap bump unverified, re-check in ~60s") || true
[ "$docs_warned" -eq 1 ] && warnings+=("docs site stale, specnaut.com/version.json not updated") || true
[ "$marketplace_warned" -eq 1 ] && warnings+=("marketplace catalog stale or rejected, that channel is behind") || true
[ "$selfupdate_warned" -eq 1 ] && warnings+=("local binary not refreshed (does not affect the release)") || true
[ "$installer_skipped" -eq 1 ] && warnings+=("published installer NOT run: this gh has no attestation command") || true
[ "$macsig_skipped" -eq 1 ] && warnings+=("macOS signatures NOT checked — run postflight on macOS") || true
[ "$publishedsmoke_skipped" -eq 1 ] && warnings+=("published binary NOT smoke-tested — run .specnaut/release/smoke-published.sh $TAG once updated") || true
[ -n "$upgradesmoke_skip" ] && warnings+=("upgrade from the previous release NOT smoke-tested ($upgradesmoke_skip)") || true

# A red job is not a warning-flavoured success. The verifications above still
# ran and their results are worth printing, but the exit code has to say no.
if [ "$run_failed" -eq 1 ]; then
  joined="$(printf '%s; ' "${warnings[@]}")"
  echo "❌ postflight: release.yml failed for $TAG (${joined%; })"
  exit 1
fi

if [ "${#warnings[@]}" -gt 0 ]; then
  # `${warnings[*]}` joins on the FIRST character of IFS only, so `IFS='; '`
  # yields `;` with no space. Each warning already contains commas, so the
  # run-together form is genuinely hard to read. printf keeps the separator.
  joined="$(printf '%s; ' "${warnings[@]}")"
  echo "✅ release shipped — $TAG is live (⚠ ${joined%; })"
else
  echo "✅ postflight passed — $TAG is live"
fi
