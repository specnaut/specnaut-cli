import { DELIMITER, fromFileUrl, join } from "@std/path";
import { hermetic, run } from "./git_sandbox.ts";
import { ifMissing, type Layout, type Shells } from "./resolve_verifier_layout.ts";

/**
 * The PATH rule as the landing runs it: `clean_unsafe_path` of `_hooks_off.sh`, which
 * `land-feature.sh` and `lfs-push.sh` source, run as a snippet and as `land-feature.sh` itself;
 * and as the hooks run it: `clean_path` of `_clean-path.sh`, which the launcher of the Claude Code
 * hooks sources. One table of PATHs runs all three, in the layout of resolve_verifier_layout.ts,
 * and the two files hold the same functions (resolve_verifier_test.ts).
 */

const TEMPLATES = new URL("../../templates/", import.meta.url);
const at = (path: string) => fromFileUrl(new URL(path, TEMPLATES));
export const BASH_DIR = at("core/specnaut/scripts/bash/");
export const HOOKS = at("harness-specific/claude/hooks/");

/**
 * The PATH rule as land-feature.sh runs it: its shell options and `_hooks_off.sh` first. Past the
 * rule, in the folder it started in, it answers with the PATH the rule kept, which is what every
 * later command is looked up on.
 */
const LAND = `set -Eeuo pipefail
w=$(pwd -P)
. '${join(BASH_DIR, "_hooks_off.sh")}' land-feature
clean_unsafe_path landed
[ "$(pwd -P)" != "$w" ] || sn="passed $PATH"`;

/**
 * The same rule as the hooks run it: `_clean-path.sh` sourced by `sh`, as the launcher sources it,
 * the top taken from the working folder; past the rule, in that folder, it answers with the PATH
 * the rule kept.
 */
const HOOKS_RULE = `. '${join(HOOKS, "_clean-path.sh")}'
d=$(pwd -P)
tree_top "$d"
top=\${top:-$d}
clean_path
[ "$(pwd -P)" != "$d" ] || sn="passed $PATH"`;

/**
 * A stub's answer: the file that ran and the PATH it was given; or a refusal and the exit it came
 * with, a refusal that lets the call run being none; or only an exit.
 */
export type Answer =
  | { resolved: string; path?: string }
  | { refused: string; entry?: string; exit: number }
  | { exit: number };

/** The refusal a run printed, its PATH entry named apart, with the run's exit `code`. */
function refusal(text: string, code: number): Answer | undefined {
  const m = /PATH REFUSED: (?:entry '(.*)'|\S+) (.+?)(?: - .*)?$/m.exec(text);
  if (!m) return undefined;
  return m[1] === undefined
    ? { refused: m[2], exit: code }
    : { refused: m[2], entry: m[1], exit: code };
}

/** What a stub recorded, removed so the next run starts with none. */
async function seen(l: Layout): Promise<Answer | undefined> {
  const file = join(l.tmp, "seen");
  const text = await Deno.readTextFile(file).catch(ifMissing(undefined));
  if (text === undefined) return undefined;
  await Deno.remove(file);
  const [ran, path] = text.split("\n");
  return { resolved: ran, path };
}

/**
 * One run of a spelling: the PATH, where it runs from, and the shells that run it; the hooks'
 * project folder is the repository's top unless `project` names another.
 */
export type Run = { entries: string[]; cwd: string; project?: string } & Shells;

/** A snippet run: what `sn` was set to, else the refusal it printed. */
export async function resolver(
  shell: string,
  flags: string[],
  code: string,
  r: Run,
): Promise<Answer> {
  const out = await run(shell, [...flags, `${code}\nprintf 'SN %s\\n' "$sn"`], r.cwd, path(r));
  const sn = /^SN (.+)$/m.exec(out.stdout)?.[1];
  if (sn) return { resolved: sn };
  return refusal(`${out.stdout}${out.stderr}`, out.code) ?? { exit: out.code };
}

const path = (r: Run) => ({ PATH: r.entries.join(DELIMITER) });

/** A tool call of session s-1, as the harness hands it to a hook. */
export const CALL = '{"session_id":"s-1","tool_name":"Bash"}';

/** The answer of each spelling, in one run of bash each. */
export async function answers(r: Run): Promise<Record<string, Answer>> {
  const all: Record<string, Answer> = {
    land: await resolver(r.bash, ["-c"], LAND, r),
    landScript: await landScript(r),
    hooks: await resolver("/bin/sh", ["-c"], HOOKS_RULE, r),
  };
  return all;
}

/** land-feature.sh itself, as far as its first refusal. */
async function landScript(r: Run): Promise<Answer> {
  const out = await run(r.bash, [join(BASH_DIR, "land-feature.sh")], r.cwd, path(r));
  return refusal(out.stderr, out.code) ?? { exit: out.code };
}

/**
 * A hook as settings.json registers it: `sh` (`/bin/sh` unless given) runs the launcher, which
 * finds bash on the PATH the rule keeps and starts the hook at `file`. `env` adds to the run's
 * variables.
 */
export function launched(
  l: Layout,
  r: Run,
  file: string,
  input: string,
  env: Record<string, string> = {},
  sh = "/bin/sh",
): Promise<Answer> {
  return fire(l, r, [sh, join(HOOKS, "run-hook.sh"), file], input, env);
}

/**
 * A hook for the launcher to start, written in the layout: it runs `specnaut` from the PATH it is
 * given, so the stub that answers says which PATH the launcher handed back.
 */
export async function probeHook(l: Layout): Promise<string> {
  const file = join(l.tmp, "outside", "probe-hook.sh");
  await Deno.writeTextFile(file, "specnaut\n");
  return file;
}

/** `argv` run from `r.cwd` with `input` on stdin, started directly: no shell reads `more` first. */
async function fire(
  l: Layout,
  r: Run,
  argv: string[],
  input: string,
  more: Record<string, string> = {},
): Promise<Answer> {
  const out = await spawnWith(argv, r.cwd, { ...hookEnv(l, r), ...more }, input);
  return (await seen(l)) ?? refusal(out.stderr, out.code) ?? { exit: out.code };
}

/** The variables a hook is started with: no more than the run's PATH, the project and the state. */
const hookEnv = (l: Layout, r: Run) => ({
  ...hermetic(),
  ...path(r),
  CLAUDE_PROJECT_DIR: r.project ?? l.repo,
  XDG_STATE_HOME: l.state,
});

/** What a run is fed on stdin: text, written as UTF-8, or bytes as they are. */
type Input = string | Uint8Array;

/** `argv` started with exactly `env`, `input` on stdin: its exit and what it wrote on stderr. */
export async function spawnWith(
  [cmd, ...args]: string[],
  cwd: string,
  env: Record<string, string>,
  input: Input,
): Promise<{ code: number; stderr: string }> {
  const child = new Deno.Command(cmd, {
    args,
    cwd,
    clearEnv: true,
    env,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  await feed(child.stdin, input);
  const out = await child.output();
  return { code: out.code, stderr: new TextDecoder().decode(out.stderr) };
}

/**
 * `input` written to `stdin`, then closed. A hook that refuses may exit before it reads a byte: the
 * write then breaks its pipe, which is that refusal's own outcome, never the test's failure.
 */
export async function feed(stdin: WritableStream<Uint8Array>, input: Input): Promise<void> {
  const writer = stdin.getWriter();
  try {
    await writer.write(typeof input === "string" ? new TextEncoder().encode(input) : input);
    await writer.close();
  } catch (err) {
    if (!(err instanceof Deno.errors.BrokenPipe)) throw err;
  }
}
