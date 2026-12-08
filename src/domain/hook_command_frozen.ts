/**
 * The Codex hook commands earlier releases registered, frozen: never generated, each spelled out so
 * an upgrade still knows such an entry as Specnaut's (`SPECNAUT_HOOK_SHAPES` in hook_command.ts)
 * and replaces it in place. A shape here never changes; a new command freezes the one it replaces.
 *
 * Pure — no IO, no Deno globals.
 */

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
