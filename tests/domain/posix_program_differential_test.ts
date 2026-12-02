import { assert, assertEquals } from "@std/assert";
import { fromFileUrl, isAbsolute, join, relative } from "@std/path";
import { commandPaths } from "../../src/domain/command_targets.ts";

/**
 * The reader of a command's program checked against bash and the real tools, on a fixed corpus
 * (`tests/fixtures/posix_program/corpus.sh`, one command line per line). Each line runs in a fresh
 * project where every word that names no real program is a stub, on the test's PATH, in the
 * project's root and in its `bin/` and `tools/`; a stub logs its name and its folder. The reading
 * of a hook holding the line must then be not whole, or hold what bash did: each stub that ran is
 * a word it may run, each project folder one ran from is on its PATH, and so is each project
 * folder of bash's PATH at its end. `X` and `T` name a stub no line spells.
 */

const CORPUS = fromFileUrl(new URL("../fixtures/posix_program/corpus.sh", import.meta.url));
/** The wrappers the corpus runs for real, which a stub would shadow; a line holding an absent one is skipped. */
const TOOLS = ["env", "nice", "nohup", "xargs", "timeout", "flock"];
const BASE_PATH = ["/usr/bin", "/bin"];

const REQUIRED = Deno.build.os === "linux" && Deno.env.get("CI") === "true";
const IGNORED = Deno.build.os === "windows";
if (IGNORED) console.warn("WARN posix_program_differential_test: no POSIX shell here, IGNORED");

const exists = (path: string) => {
  try {
    return Deno.statSync(path).isFile;
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) throw err;
    return false;
  }
};
const real = (name: string) => BASE_PATH.some((dir) => exists(join(dir, name)));

/** The builtins and keywords bash runs itself, which no stub stands for. */
async function bashOwn(): Promise<Set<string>> {
  const args = ["--noprofile", "--norc", "-c", "compgen -b; compgen -k"];
  const out = await new Deno.Command("bash", { args, stdout: "piped" }).output();
  return new Set(new TextDecoder().decode(out.stdout).split("\n").filter(Boolean));
}

/** The words of `line` a stub stands for: each name of no real program, and `tool`. */
function stubNames(line: string, own: Set<string>): string[] {
  const words = line.split(/[\s;|&()<>"'`$=]+/).filter((w) => /^[a-z][a-z0-9_-]*$/.test(w));
  const folders = new Set(["bin", "tools"]);
  return [...new Set([...words, "tool"])].filter((w) => !own.has(w) && !real(w) && !folders.has(w));
}

/** Writes a stub named `name` in `dir`, logging its name and real folder to `log`. */
function stub(dir: string, name: string, log: string): void {
  Deno.mkdirSync(dir, { recursive: true });
  const body =
    `#!/bin/sh\nprintf '%s %s\\n' "${name}" "$(cd "$(dirname "$0")" && pwd -P)" >> '${log}'\n`;
  Deno.writeTextFileSync(join(dir, name), body, { mode: 0o755 });
}

/** What bash did with `line`: each stub that ran, as its name and folder, and its PATH at the end. */
type Ran = { readonly ran: [name: string, folder: string][]; readonly path: string[] };

async function run(line: string, own: Set<string>): Promise<Ran & { project: string }> {
  const root = Deno.realPathSync(Deno.makeTempDirSync());
  const [project, stubs, log] = [join(root, "p"), join(root, "stubs"), join(root, "ran.log")];
  for (const name of stubNames(line, own)) {
    for (const dir of [stubs, project, join(project, "bin"), join(project, "tools")]) {
      stub(dir, name, log);
    }
  }
  const out = join(root, "path.out");
  const code = `trap "declare -p PATH > '${out}'" EXIT; ${line}`;
  const env = { PATH: [stubs, ...BASE_PATH].join(":"), X: "tool", T: "tool", HOME: root };
  const args = ["--noprofile", "--norc", "-c", code];
  const opts = { args, cwd: project, env, clearEnv: true, stdout: "null", stderr: "null" } as const;
  await new Deno.Command("bash", opts).output();
  const ran = exists(log) ? Deno.readTextFileSync(log).split("\n").filter(Boolean) : [];
  // A line that replaces the shell (`exec`) or its trap leaves no PATH: only what ran is checked.
  const declared = exists(out) ? /PATH="(.*)"$/s.exec(Deno.readTextFileSync(out).trim())?.[1] : "";
  const path = (declared ?? "").replace(/\\(["$`\\])/g, "$1").split(":").filter(Boolean);
  const pairs = ran.map((l) => l.split(" ", 2) as [string, string]);
  Deno.removeSync(root, { recursive: true });
  return { ran: pairs, path, project };
}

/** A folder as the reading names it, relative to the project; `undefined` when outside it. */
function inProject(folder: string, project: string): string | undefined {
  const rel = relative(project, isAbsolute(folder) ? folder : join(project, folder || "."));
  return rel.startsWith("..") || isAbsolute(rel) ? undefined : rel;
}

const hook = (command: string) =>
  new TextEncoder().encode(
    JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } }),
  );

/** What the reading of a hook holding `line` misses of what bash did; nothing when not whole. */
function missed(line: string, did: Ran & { project: string }): string[] {
  const found = commandPaths(".claude/settings.json", hook(line), () => false);
  if (!found.whole) return [];
  const onPath = new Set(found.onPath);
  const unnamed = did.ran.filter(([name]) => !found.programs.includes(name)).map(([n]) => n);
  const folders = [...did.ran.map(([, folder]) => folder), ...did.path]
    .map((f) => inProject(f, did.project))
    .filter((f): f is string => f !== undefined && !onPath.has(f));
  return [...unnamed.map((n) => `ran ${n}`), ...folders.map((f) => `on PATH ${f || "."}`)];
}

Deno.test({
  name: "every program bash runs for a corpus line is one the reading names, or it is not whole",
  ignore: IGNORED,
  async fn() {
    const own = await bashOwn();
    const lines = Deno.readTextFileSync(CORPUS).split("\n").filter((l) => l.trim() !== "");
    const absent = TOOLS.filter((t) => !real(t));
    assert(!REQUIRED || absent.length === 0, `required here: ${absent.join(", ")}`);
    const runnable = lines.filter((l) => !absent.some((t) => l.split(/\s+/).includes(t)));
    for (const l of lines.filter((l) => !runnable.includes(l))) {
      console.warn(`WARN posix_program_differential_test: SKIPPED, its tool is absent: ${l}`);
    }
    const failures: string[] = [];
    for (const line of runnable) {
      const misses = missed(line, await run(line, own));
      if (misses.length > 0) failures.push(`${line} => ${misses.join(", ")}`);
    }
    assertEquals(failures, []);
  },
});
