/**
 * The hardened git's flags and environment, the only list of them: `untrusted_git.ts` runs git
 * with them, and `untrusted_git_test.ts` pins their load-bearing entries. Pure data.
 */

/** The defaults passed before every subcommand, in their order. */
// deno-fmt-ignore
export const UNTRUSTED_GIT_FLAGS: readonly string[] = [
  "--no-pager", "--no-optional-locks", "--literal-pathspecs",
  "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "log.showSignature=false",
  "-c", "gpg.program=/dev/null/none", "-c", "gpg.openpgp.program=/dev/null/none",
  "-c", "gpg.ssh.program=/dev/null/none", "-c", "gpg.x509.program=/dev/null/none",
  "-c", "submodule.recurse=false", "-c", "diff.submodule=short", "-c", "diff.relative=false",
  "--no-replace-objects",
];

/** Passed only to a git that knows it (2.44 or later); below it, a promisor remote is refused. */
export const LAZY_FETCH_FLAG = "--no-lazy-fetch";

/**
 * The variables git runs with: no optional lock, prompt, lazy fetch, replace ref or grafts file,
 * and no system configuration (a file the repository cannot see).
 */
export const UNTRUSTED_GIT_ENV: Readonly<Record<string, string>> = {
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_NO_LAZY_FETCH: "1",
  GIT_NO_REPLACE_OBJECTS: "1",
  GIT_GRAFT_FILE: "/dev/null/none",
  GIT_CONFIG_NOSYSTEM: "1",
};

/**
 * The caller's variables git may still see: where to find programs and the user's own global
 * configuration, the temp folder, the locale, and what Windows needs to start a process at all.
 */
// deno-fmt-ignore
export const ENV_ALLOWLIST: readonly string[] = [
  "PATH", "HOME", "XDG_CONFIG_HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE",
  "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP",
];
