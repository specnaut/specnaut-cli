import { fromFileUrl } from "@std/path";

/**
 * Runs a program, and the CLI itself, the way the line-ending cases (cli#878) need: stdin fed or
 * closed, both streams read back as text.
 */

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

export type Run = { code: number; stdout: string; stderr: string };
export type RunOptions = { env?: Record<string, string>; clearEnv?: boolean; stdin?: string };

/** `cmd args` in `cwd`; `opts.stdin`, when given, is written and closed. */
export async function exec(
  cmd: string,
  args: string[],
  cwd: string,
  opts: RunOptions = {},
): Promise<Run> {
  const { env, clearEnv, stdin } = opts;
  const child = new Deno.Command(cmd, {
    args,
    cwd,
    env,
    clearEnv,
    stdout: "piped",
    stderr: "piped",
    stdin: stdin === undefined ? "null" : "piped",
  }).spawn();
  if (stdin !== undefined) await feed(child, stdin);
  const out = await child.output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

/** Writes `text` to the child's stdin and closes it. */
async function feed(child: Deno.ChildProcess, text: string): Promise<void> {
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(text));
  await writer.close();
}

/** `specnaut <args>` in `cwd`, with the permissions `deno task test` grants. */
export function specnaut(args: string[], cwd: string): Promise<Run> {
  const perms = ["--allow-read", "--allow-write", "--allow-run", "--allow-env"];
  return exec("deno", ["run", ...perms, MAIN, ...args], cwd);
}
