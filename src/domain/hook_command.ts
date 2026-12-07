/**
 * The exact spelling of every hook command Specnaut registers, and the
 * patterns that recognise them (spec 036, plan § 5 "Which hook entries in a
 * user's settings are Specnaut's").
 *
 * Recognition is by whole-command shape, anchored at both ends, never by a
 * mention of a Specnaut script: a user wrapper such as
 * `mycheck.sh && bash "$CLAUDE_PROJECT_DIR/.specnaut/hooks/log-subagent.sh"` is
 * the user's hook, and the merge replacing it would delete it with no backup.
 *
 * The Codex command is built and matched from ONE template (`codexShape`): the
 * pattern is the template with its variable parts punched out, so the
 * generator (`scripts/gen-hooks.ts`) and the matcher cannot drift apart.
 *
 * Pure — no IO, no Deno globals.
 */

import { HOOK_PATH_RULE } from "./hook_path_rule.ts";

/** What one Codex registration runs: a script of `.specnaut/hooks/` and its args. */
export type CodexHookCall = {
  readonly script: string;
  readonly args: string;
};

/**
 * The checksum tool and the bash the command runs, each found by the hooks' PATH rule
 * (HOOK_PATH_RULE): the PATH is cleaned of every entry it drops, then each tool is followed to the
 * file it runs as. `sha_of` is `sha256sum`, else `shasum -a 256`; a hash is its output's first
 * word, read by the shell, so no other tool is looked up.
 */
const LOOKUP = [
  HOOK_PATH_RULE,
  `tree_top "$r"; top=\${top:-$r}; clean_path`,
  `b=""; k=""; ka=""`,
  `resolve_cmd bash && b=$cmd`,
  `if resolve_cmd sha256sum; then k=$cmd; elif resolve_cmd shasum; then k=$cmd ka=1; fi`,
  `sha_of() { if [ -n "$ka" ]; then "$k" -a 256 "$@"; else "$k" "$@"; fi; }`,
  `[ -n "$b" ] && [ -n "$k" ] || { echo "specnaut: no bash or no sha256sum/shasum is left on the PATH once its unsafe entries are dropped, so a Specnaut hook was skipped" >&2; exit 0; }`,
].join("; ");

/**
 * The first file SHA256SUMS lists whose hash differs, or that is gone: hashed one by one with the
 * same tool as the check, never read from `-c`'s report, whose words a locale translates.
 * Every `2>/dev/null` here and in `codexShape` comes before the `<` it silences: the other way
 * round, the shell reports a missing file before the redirection applies, a second line.
 */
const FIRST_CHANGED = `while read -r x n; do t=$(sha_of 2>/dev/null < "$n"); ` +
  `[ "\${t%% *}" = "$x" ] || { echo "$n"; break; }; done < SHA256SUMS`;

/**
 * The Codex command, every variable part a parameter. Codex trusts the hook
 * DEFINITION, never the script it runs (plan § 11 Measured), so the command pins
 * the hash of `SHA256SUMS` and checks the folder against it before running
 * anything: a changed script changes the definition, and Codex asks again.
 *
 * A folder that does not match runs nothing, and does not stop the call either
 * (cli#859): no agent can repair it, and a refusal there left an unattended
 * one unable to edit or dispatch. The command names the first file that does
 * not match (SHA256SUMS itself when the pinned hash differs or nothing was
 * found), says how to restore it, and exits 0 - for a guard and a recorder
 * alike. Only the script it runs, once verified, may refuse. So does a PATH that
 * leaves no bash or checksum tool once the rule has cleaned it (LOOKUP).
 *
 * The root is the nearest folder above the session cwd where
 * `.specnaut/hooks` exists — not the git toplevel, which for a project nested
 * in another repository without its own `.git` is the outer one. The walk keys
 * on that path, not on `SHA256SUMS`: an inner project that lost its sums must
 * run nothing, never fall through to an outer project's hooks. And on the path
 * existing as anything (`-e`, or `-L` for a link to nowhere), not on it being
 * a directory: a file or a dangling link there is that project's hooks gone
 * wrong, and runs nothing too (cli#700).
 */
function codexShape(hash: string, script: string, args: string): string {
  return [
    // Climb while nothing is at `.specnaut/hooks`.
    `r=$PWD; while [ -n "$r" ] && [ ! -e "$r/.specnaut/hooks" ] && [ ! -L "$r/.specnaut/hooks" ]; do r=\${r%/*}; done`,
    `h=$r/.specnaut/hooks`,
    LOOKUP,
    `s=$(sha_of 2>/dev/null < "$h/SHA256SUMS"); s=\${s%% *}`,
    `[ "$s" = "${hash}" ] && (cd "$h" && sha_of -c --status SHA256SUMS) 2>/dev/null && exec "$b" "$r/.specnaut/hooks/${script}"${args}`,
    `f=SHA256SUMS`,
    `[ "$s" = "${hash}" ] && f=$(cd "$h" && ${FIRST_CHANGED})`,
    `echo "specnaut: .specnaut/hooks/\${f:-SHA256SUMS} is missing or changed since Codex trusted the hooks, so a Specnaut hook was skipped - restore it with specnaut upgrade (--force if you edited it), then trust the hooks again in /hooks" >&2`,
    `exit 0`,
  ].join("; ");
}

/** The shell command Codex runs for one registration: verify the folder, then exec the script. */
export function codexHookCommand(call: CodexHookCall, sumsHash: string): string {
  return codexShape(sumsHash, call.script, call.args === "" ? "" : ` ${call.args}`);
}

const SHA = `(sha256sum 2>/dev/null || shasum -a 256)`;
const CHECK =
  `(sha256sum -c --status SHA256SUMS 2>/dev/null || shasum -a 256 -c --status SHA256SUMS)`;

/**
 * The command releases registered before its tools were found by the PATH rule, frozen: it named
 * `bash`, `sha256sum`, `shasum` and `cut` as the session's PATH found them. Never generated;
 * spelled out so an upgrade still knows such an entry as Specnaut's and replaces it in place.
 */
function namedToolsCodexShape(hash: string, script: string, args: string): string {
  const firstChanged =
    `while read -r x n; do [ "$( ${SHA} 2>/dev/null < "$n" | cut -c1-64)" = "$x" ] || ` +
    `{ echo "$n"; break; }; done < SHA256SUMS`;
  return [
    `r=$PWD; while [ -n "$r" ] && [ ! -e "$r/.specnaut/hooks" ] && [ ! -L "$r/.specnaut/hooks" ]; do r=\${r%/*}; done`,
    `h=$r/.specnaut/hooks`,
    `s=$( ${SHA} 2>/dev/null < "$h/SHA256SUMS" | cut -c1-64)`,
    `[ "$s" = "${hash}" ] && (cd "$h" && ${CHECK}) 2>/dev/null && exec bash "$r/.specnaut/hooks/${script}"${args}`,
    `f=SHA256SUMS`,
    `[ "$s" = "${hash}" ] && f=$(cd "$h" && ${firstChanged})`,
    `echo "specnaut: .specnaut/hooks/\${f:-SHA256SUMS} is missing or changed since Codex trusted the hooks, so a Specnaut hook was skipped - restore it with specnaut upgrade (--force if you edited it), then trust the hooks again in /hooks" >&2`,
    `exit 0`,
  ].join("; ");
}

/**
 * The command releases before cli#859 registered, frozen: on a changed folder it refused the
 * call (`exit 2`, a recorder `exit 0`). Never generated; spelled out so an upgrade still knows
 * such an entry as Specnaut's and replaces it in place, rather than leave it beside the new one
 * refusing every call.
 */
function failClosedCodexShape(hash: string, script: string, args: string, exit: string): string {
  return [
    `r=$PWD; while [ -n "$r" ] && [ ! -e "$r/.specnaut/hooks" ] && [ ! -L "$r/.specnaut/hooks" ]; do r=\${r%/*}; done`,
    `[ "$( ${SHA} < "$r/.specnaut/hooks/SHA256SUMS" 2>/dev/null | cut -c1-64)" = "${hash}" ]` +
    ` && (cd "$r/.specnaut/hooks" && ${CHECK})` +
    ` && exec bash "$r/.specnaut/hooks/${script}"${args}`,
    `echo "specnaut: .specnaut/hooks changed since it was trusted \u2014 run specnaut upgrade, then /hooks" >&2`,
    `exit ${exit}`,
  ].join("; ");
}

/**
 * The scripts Specnaut used to register and no longer ships. An entry running one
 * is Specnaut's and leaves at the next merge: the script is gone from the folder,
 * and on Codex a registration left behind warns on every call.
 */
export const RETIRED_HOOK_SCRIPTS: ReadonlySet<string> = new Set([
  "guard-merge",
  "guard-release",
  "protect-constitution",
  "approve-on-prompt",
  "review-gate",
  "review-lock",
  "record-checkout",
]);

const SCRIPT_NAME = "([A-Za-z0-9_-]+)\\.sh";
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A Codex shape with each variable part punched out: any hash, any script, any args, and for the
 * fail-closed one exit 0|2. The script appears once, so the first capture is its basename.
 */
function codexPattern(
  shape: (hash: string, script: string, args: string, exit: string) => string,
): RegExp {
  const hole = { hash: "\u0000H", script: "\u0000S", args: "\u0000A", exit: "\u0000E" };
  const source = escapeRegExp(shape(hole.hash, hole.script, hole.args, hole.exit))
    .replaceAll(hole.hash, "[0-9a-f]{64}")
    .replace(hole.script, SCRIPT_NAME)
    .replace(hole.args, "(?: [a-z]+)?")
    .replace(hole.exit, "[02]");
  return new RegExp(`^${source}$`);
}

/**
 * Specnaut's hooks in `.claude/hooks/`: the backlog check, and those 9.x registered there, retired
 * (`RETIRED_HOOK_SCRIPTS`). Named so an upgrade still recognises their entries as Specnaut's, in
 * every spelling: launched through `run-hook.sh`, as `bash "<script>"`, or, for the backlog check,
 * the bare path it was registered by before the launcher. Named, not globbed: that folder also
 * holds the user's own scripts.
 */
const CLAUDE_HOOK = "(review-gate|review-lock|record-checkout|check-backlog-prereqs)\\.sh";
const CLAUDE_HOOKS = '"\\$CLAUDE_PROJECT_DIR/\\.claude/hooks/';
const SPECNAUT_HOOKS = '"\\$CLAUDE_PROJECT_DIR/\\.specnaut/hooks/';
const LAUNCH = `/bin/sh ${CLAUDE_HOOKS}run-hook\\.sh" `;
const ARGS = "(?: [a-z]+)?";

/**
 * Every shape a Specnaut hook command has, each capturing the script's basename:
 * the Claude registration (`templates/harness-specific/claude/settings.json`) launched and as it
 * was before, the Codex one (`codexHookCommand`) and the two before it, and the
 * `.claude/hooks/` ones launched and as they were before.
 */
export const SPECNAUT_HOOK_SHAPES: readonly RegExp[] = [
  new RegExp(`^${LAUNCH}${SPECNAUT_HOOKS}${SCRIPT_NAME}"${ARGS}$`),
  new RegExp(`^bash ${SPECNAUT_HOOKS}${SCRIPT_NAME}"${ARGS}$`),
  codexPattern((hash, script, args) => codexShape(hash, script, args)),
  codexPattern((hash, script, args) => namedToolsCodexShape(hash, script, args)),
  codexPattern(failClosedCodexShape),
  new RegExp(`^${LAUNCH}${CLAUDE_HOOKS}${CLAUDE_HOOK}"$`),
  new RegExp(`^bash ${CLAUDE_HOOKS}${CLAUDE_HOOK}"$`),
  /^\.claude\/hooks\/(check-backlog-prereqs)\.sh$/,
];
