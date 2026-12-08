/**
 * The Codex hook commands earlier releases registered, frozen: never generated, each spelled out so
 * an upgrade still knows such an entry as Specnaut's (`SPECNAUT_HOOK_SHAPES` in hook_command.ts)
 * and replaces it in place. A shape here never changes; a new command freezes the one it replaces.
 *
 * Pure — no IO, no Deno globals.
 */

import { ONE_TOP_PATH_RULE } from "./hook_path_rule_one_top.ts";

const SHA = `(sha256sum 2>/dev/null || shasum -a 256)`;
const CHECK =
  `(sha256sum -c --status SHA256SUMS 2>/dev/null || shasum -a 256 -c --status SHA256SUMS)`;

/**
 * The command releases registered before its tools were found by the PATH rule, frozen: it named
 * `bash`, `sha256sum`, `shasum` and `cut` as the session's PATH found them. Never generated;
 * spelled out so an upgrade still knows such an entry as Specnaut's and replaces it in place.
 */
export function namedToolsCodexShape(hash: string, script: string, args: string): string {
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
export function failClosedCodexShape(
  hash: string,
  script: string,
  args: string,
  exit: string,
): string {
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
 * The command registered with the rule as it read one top per tree (ONE_TOP_PATH_RULE), frozen.
 * Never generated; spelled out so an upgrade still knows such an entry as Specnaut's and replaces
 * it.
 */
export function oneTopCodexShape(hash: string, script: string, args: string): string {
  const lookup = [
    ONE_TOP_PATH_RULE,
    `tree_top "$r"; top=\${top:-$r}; clean_path`,
    `b=""; k=""; ka=""`,
    `resolve_cmd bash && b=$cmd`,
    `if resolve_cmd sha256sum; then k=$cmd; elif resolve_cmd shasum; then k=$cmd ka=1; fi`,
    `sha_of() { if [ -n "$ka" ]; then "$k" -a 256 "$@"; else "$k" "$@"; fi; }`,
    `[ -n "$b" ] && [ -n "$k" ] || { echo "specnaut: no bash or no sha256sum/shasum is left on the PATH once its unsafe entries are dropped, so a Specnaut hook was skipped" >&2; exit 0; }`,
  ].join("; ");
  const firstChanged = `while read -r x n; do t=$(sha_of 2>/dev/null < "$n"); ` +
    `[ "\${t%% *}" = "$x" ] || { echo "$n"; break; }; done < SHA256SUMS`;
  return [
    `r=$PWD; while [ -n "$r" ] && [ ! -e "$r/.specnaut/hooks" ] && [ ! -L "$r/.specnaut/hooks" ]; do r=\${r%/*}; done`,
    `h=$r/.specnaut/hooks`,
    lookup,
    `s=$(sha_of 2>/dev/null < "$h/SHA256SUMS"); s=\${s%% *}`,
    `[ "$s" = "${hash}" ] && (cd "$h" && sha_of -c --status SHA256SUMS) 2>/dev/null && exec "$b" "$r/.specnaut/hooks/${script}"${args}`,
    `f=SHA256SUMS`,
    `[ "$s" = "${hash}" ] && f=$(cd "$h" && ${firstChanged})`,
    `echo "specnaut: .specnaut/hooks/\${f:-SHA256SUMS} is missing or changed since Codex trusted the hooks, so a Specnaut hook was skipped - restore it with specnaut upgrade (--force if you edited it), then trust the hooks again in /hooks" >&2`,
    `exit 0`,
  ].join("; ");
}
