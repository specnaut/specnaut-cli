# `.specnaut/release/` — Release contract

These scripts compose the Specnaut CLI release pipeline alongside the bundled tag + notes scripts.
The design spec (2026-05-26, "release flow") lives in the maintainer workspace.

- `preflight.sh` — runs before any release mutation: branch, cleanliness, open security alerts,
  release-tag protection configured, the `ci` AND `smoke` workflows green on HEAD, smoke audit,
  bundle, test. Exits non-zero on any gate failure.
- `pretag.sh <tag> [binary]` — runs after the version bump, `deno task bundle` and the tests, before
  the tag. First a hard check: this tree's `install.sh`, with `REQUIRE_ATTESTATION=1`, must install
  the latest published release and print `attestation verified for <identity>`. Then it compiles the
  host target with `scripts/build.ts` (or takes `[binary]`) and runs `smoke-upgrade.sh <tag>` on it
  with an absolute path. It cannot be part of `preflight.sh`, because the smoke asserts the lock
  ends at `<tag>`'s templates version, which only exists once bumped. Exit 1 blocks the tag. Exit 3
  (no release before `<tag>`) and exit 4 (the previous project could not be prepared) are named
  skips that print the re-run command — never a pass.
- `postflight.sh <tag>` — runs after the tag has been pushed: watches `release.yml`, verifies the
  GitHub Release has its assets, verifies the Homebrew tap formula bumped, refreshes the local
  binary, verifies the artefacts against the attestation, runs the published installer through
  `check-published-installer.sh`, then runs the published binary end to end through
  `smoke-published.sh` and `smoke-upgrade.sh`.
- `check-published-installer.sh <tag>` — fetches `releases/latest/download/install.sh`, checks it is
  staged for `<tag>`, runs it with `REQUIRE_ATTESTATION=1` (it must print the attestation marker and
  place a binary reporting `<tag>`), then runs it again on a tampered binary with a matching
  checksum, which it must refuse on the attestation. Exit 3 is a skip when the local `gh` has no
  `attestation` command.
- `smoke-published.sh <tag> [binary]` — `init`, scaffold check and `check --project` with the
  installed binary in a throwaway directory. With `smoke-upgrade.sh`, the only checks that execute
  what users download.
- `smoke-upgrade.sh <tag> [binary]` — installs the previous published stable release with
  `install.sh`, scaffolds with it, and upgrades that project twice with `[binary]`: a declared file
  the bundle does not ship stays on disk, in the lock and reported, a lock entry outside Specnaut's
  folders leaves its file untouched, and after each run `.claude/CLAUDE.md` is a symlink whose text
  is exactly `../AGENTS.md`. Run by `pretag.sh` on a local build and by `postflight.sh` on the
  published binary. Exit 1 is a broken release; exit 3 (no release before `<tag>`) and exit 4 (the
  previous project could not be prepared) are skips.

These files are convention-pathed (the release skill expects them here). To adjust a check, edit the
relevant script — never inline new checks into the skill, or you defeat the whole point of the
contract.

Symmetric scripts live at the same path in `specnaut/specnaut-cloud`. Both repos implement the same
contract; their preflight/postflight bodies differ because their deploy targets differ (binaries +
Homebrew vs. a hosted service).

---

## `HIGHLIGHTS.md` — the lead paragraph

`.specnaut/release/HIGHLIGHTS.md` is the one part of the release notes a human writes. When it has
content, `gen-changelog.ts --highlights` renders it as a `### Highlights` block above every
generated section, including breaking changes.

**Write it in the release commit**, for that release, or empty it when a release needs no lead. It
then stays as it is until the next release commit rewrites or empties it. An empty file renders
nothing, so there is no ceremony for an ordinary patch.

Say what a commit subject cannot: which renames, which defaults changed, what breaks for someone who
does nothing. It is not a second changelog — the sections below it already list every commit.

`scripts/check-release-commit.ts` refuses to tag when this file still says what the previous tag
published (whitespace-insensitive). Nothing downstream regenerates these words, so nothing
downstream would notice them being a release out of date — and stale prose reads as authored and
current, which is worse than a section that is visibly missing.

## `history/` — what `specnaut upgrade` shows

**The release commit copies `HIGHLIGHTS.md` to `history/v<NEXT>.md`**, before `deno task bundle`,
and stages it with the version files — an empty file too, for a release with no lead. The binary
embeds the history, and `specnaut upgrade` prints the entry of every release a project crosses, with
a link to its full notes. A release with no entry is never shown.

`scripts/check-release-commit.ts` refuses to tag when that file is missing or says something other
than `HIGHLIGHTS.md` (whitespace-insensitive). The bundler refuses a history file holding CRLF line
endings, any character a terminal acts on or a reader cannot see — refused by Unicode property:
control, format, line or paragraph separator, default-ignorable — or a name that is not
`v<MAJOR.MINOR.PATCH[-PRERELEASE]>.md`. A prerelease is recorded under its own name, and
`specnaut upgrade` shows it only to a project upgrading to a prerelease. The files are records of
what each release published: `deno fmt` skips them, and nothing edits one after its release.
`scripts/check-release-history.ts`, run by CI, holds that: each record whose tag exists must equal
`HIGHLIGHTS.md` as that tag published it (whitespace-insensitive, a missing file read as empty).

## Prerequisites — repo secrets

**None.** This repository holds no repository secrets, and must not. The one exception is scoped to
an environment and is optional: the announcement mail, below.

The macOS signing material is not a repository secret either: it lives in Google Cloud and is
reached keylessly by release.yml's `sign-macos` job. Its setup and the gate to pass before the first
signed tag are in [`infra/README.md`](../../infra/README.md).

It is public. A secret here is a credential in a public repository, and the three that used to live
here all pointed outward — write access to the Homebrew tap, to the marketplace catalog, and to a
plugin fork. A repository publishing a release does not need write access to everything that
packages or lists it.

The direction is inverted. `specnaut/homebrew-tap` and `specnaut/specnaut-marketplace` each run
their own `sync from specnaut-cli` workflow: they read this repository's Releases API — which needs
no authentication, because this repository is public — and commit to themselves with their own
run-scoped `GITHUB_TOKEN`. Neither side holds a credential for the other.

`HOMEBREW_TAP_TOKEN`, `MARKETPLACE_SYNC_TOKEN` and `CODEX_SYNC_TOKEN` were all deleted on
2026-08-22. Do not re-provision them; nothing reads them, and adding one back would restore the
shape this removed.

**What this costs, and how it is paid.** Each target syncs on an hourly cron, so a release reaches
them within that window rather than within seconds. `postflight.sh` dispatches both immediately
after a release using the operator's own `gh` credentials, then reads the published formula and
catalog back — so a normal release still publishes at once, and "dispatched" is never mistaken for
"published".

### The announcement mail — the `release-mail` environment

Once `build` has published the release, release.yml's last job calls `release-mail.yml`, which runs
`scripts/release/announce.ts`: one mail to the maintainers, `Specnaut CLI <tag> is out`, from
`release@specnaut.com` through Cloudflare Email Sending, with that release's notes. It never fails
the release, and postflight judges the release jobs without it: without its secrets it is skipped
with a notice, and a refused send is a warning. A cache entry keyed on the tag and the run, saved
only after an accepted send, keeps a re-run of that run's jobs from sending twice.

Nothing pulls from Cloudflare, so the direction cannot be inverted here; what keeps this apart from
the retired tokens is that it writes to no repository. In this order:

1. **Before the first tag that carries `release-mail.yml`**, create the `release-mail` environment
   with its deployments limited to the tag rule `v*` (Selected branches and tags). A tag run that
   finds no environment creates one open to every branch, and preflight's mail-environment gate
   (`scripts/release/require-mail-environment.sh`) then refuses the next release until the rule is
   `v*` and nothing else. An environment that does not exist yet passes it, with a notice.
2. Onboard `specnaut.com` for Cloudflare Email Sending, with `release@specnaut.com` an allowed
   sender. No real send is attempted before this.
3. Add three **environment** secrets to `release-mail`, never repository secrets:
   - `RELEASE_MAIL_CLOUDFLARE_TOKEN` — an API token limited to Email Sending on that account;
   - `RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account ID;
   - `RELEASE_MAIL_RECIPIENTS` — the maintainers' addresses, comma-separated, at most 50.

To see the mail a tag would send, with no secret:
`deno run --allow-env --allow-net=api.github.com scripts/release/announce.ts <tag> --dry-run`.

---

## Recovery — when `specnaut self-update` is broken

If postflight's `specnaut self-update` step fails — typically because the _currently installed_
binary predates a fix to self-update itself and therefore can't reach past its own bug — fall back
to a manual replace:

```bash
case "$(uname -m)" in
  arm64)  asset=specnaut-macos-arm64 ;;
  x86_64) asset=specnaut-macos-x64 ;;
esac
curl -fsSL -o /tmp/specnaut-v<NEXT> \
  "https://github.com/specnaut/specnaut-cli/releases/download/v<NEXT>/$asset"
curl -fsSL -o /tmp/specnaut-v<NEXT>.sha256 \
  "https://github.com/specnaut/specnaut-cli/releases/download/v<NEXT>/$asset.sha256"
expected=$(awk '{print $1}' /tmp/specnaut-v<NEXT>.sha256)
actual=$(shasum -a 256 /tmp/specnaut-v<NEXT> | awk '{print $1}')
[ "$expected" = "$actual" ] || { echo "checksum mismatch"; exit 1; }
chmod +x /tmp/specnaut-v<NEXT>
mv /tmp/specnaut-v<NEXT> "$(command -v specnaut)"
specnaut --version  # must show v<NEXT>
```

Why this matters: the release workflow publishes to GitHub Releases — it does **not** push to your
machine. The only auto-update channel is `specnaut self-update` invoked locally. Skipping the local
refresh means the local binary silently drifts behind every release and any qa-tester pass runs
against stale code. (v0.7.1 stayed installed through three subsequent releases until the next QA
dispatch surfaced it.)
