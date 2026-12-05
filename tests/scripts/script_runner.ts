import { fromFileUrl, join } from "@std/path";
import { bashPath } from "../templates/hooks/hook_sandbox.ts";
import { type Run, run } from "./git_hermetic.ts";

/**
 * The one runner the bundled-script tables share (cli#761): a case sources the
 * scripts' `common.sh` or runs an entry script through the same two calls, so
 * a table cannot hold a runner that differs per file.
 */

/** The bundled scripts tree, run in place: `bash/` under it. */
export const SCRIPTS = fromFileUrl(
  new URL("../../templates/core/specnaut/scripts/", import.meta.url),
);

/** macOS's stock bash, the 3.2 the scripts' defects live on, whatever PATH finds first. */
export const BASH = Deno.build.os === "darwin" ? "/bin/bash" : "bash";

/**
 * `path`, when given, is the whole PATH; `before` runs ahead of the sourcing,
 * where an entry script sets its options.
 */
export type Shell = { path?: string; before?: string };

/** `body` in bash with `common.sh` sourced from `scripts` (a tree holding `bash/`). */
export const functions = (
  scripts: string,
  body: string,
  cwd: string,
  { path, before }: Shell = {},
): Promise<Run> =>
  run(BASH, [
    "-c",
    `${path === undefined ? "" : `PATH='${bashPath(path)}'\n`}${before ?? ""}source '${
      bashPath(join(scripts, "bash/common.sh"))
    }'\n${body}`,
  ], cwd);

/** An entry script of `scripts` by its name, without the `.sh`. */
export const entry = (
  scripts: string,
  script: string,
  args: string[],
  cwd: string,
): Promise<Run> => run(BASH, [bashPath(join(scripts, "bash", `${script}.sh`)), ...args], cwd);

/**
 * A path in the one spelling results are compared in: `/` separators, `//`
 * collapsed (bash's preset glob yields `presets/a//templates`), and Git Bash's
 * `/c/x` read as `c:/x`, case folded, on Windows only.
 */
export function slashes(p: string): string {
  const s = p.replaceAll("\\", "/").replace(/\/{2,}/g, "/");
  if (Deno.build.os !== "windows") return s;
  return s.replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:").toLowerCase();
}

/**
 * Whether this process runs as root. No `id` to ask (a host without it) reads
 * as not root; any other failure to ask is a broken probe, and is thrown.
 */
async function rootUser(): Promise<boolean> {
  try {
    return (await run("id", ["-u"], ".")).stdout.trim() === "0";
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return false;
    throw err;
  }
}

/** Root: it owns every directory a row could borrow, and reads every file. */
export const ROOT_USER = await rootUser();

/**
 * Whether a file this process cannot open can be made, as a mode: only a
 * non-root POSIX user is refused by one. Windows keeps no mode bits.
 */
export const UNREADABLE_OK = Deno.build.os !== "windows" && !ROOT_USER;

/** The `RESULT <value>` lines a snippet printed, without the prefix. */
export const results = (r: Run) =>
  r.stdout.split(/\r?\n/).filter((l) => l.startsWith("RESULT ")).map((l) => l.slice(7));

/** The `WARNING:` lines on stderr. */
export const warnings = (r: Run) => r.stderr.split(/\r?\n/).filter((l) => l.startsWith("WARNING:"));
