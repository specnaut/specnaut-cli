import { assert, assertEquals } from "@std/assert";
import { fromFileUrl, isAbsolute, join, relative } from "@std/path";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { programsAt } from "../../src/domain/command_program.ts";
import { handedCode } from "../../src/domain/assembled_code.ts";
import { nestedSegments } from "../../src/domain/nested_commands.ts";

/**
 * The reader of a command's program checked against bash and the real tools, on a fixed corpus
 * (`tests/fixtures/posix_program/corpus.sh`, one command line per line). Each line runs in a fresh
 * project where every word that names no real program is a stub, on the test's PATH, in the
 * project's root and in its `bin/` and `tools/`; a stub logs its name and its folder. The reading
 * of a hook holding the line must then be not whole, or hold what bash did: each stub that ran is
 * a word at a place the reading reads as a program's (`programsAt`, in the code each command
 * hands on too), each project folder one ran from is on its PATH, and so is each project folder
 * of bash's PATH at its end. `X` and `T` name a stub no line spells. A line reads no input and
 * stops within its time. A line this bash cannot parse (`;&` before bash 4) is skipped, and named
 * with its reason; on bash 4 or later, a line skipped so fails the test.
 */

const CORPUS = fromFileUrl(new URL("../fixtures/posix_program/corpus.sh", import.meta.url));
/**
 * The wrappers run for real, which a stub would shadow; a line holding an absent one is skipped.
 */
const TOOLS = ["env", "nice", "nohup", "xargs", "timeout", "flock"];
const BASE_PATH = ["/usr/bin", "/bin"];
/** At least this many stubs run over the corpus: fewer, and the lines no longer test the reader. */
const MIN_RAN = 30;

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

/** What bash, run without its profile, prints for `args`, and whether it succeeded. */
async function bash(...args: string[]): Promise<[string, boolean]> {
  const how = { stdin: "null", stdout: "piped", stderr: "null" } as const;
  const out = await new Deno.Command("bash", { args: ["--noprofile", "--norc", ...args], ...how })
    .output();
  return [new TextDecoder().decode(out.stdout), out.success];
}

/** The major version of the bash on the test's PATH. */
const bashMajor = async () => Number((await bash("-c", "echo ${BASH_VERSINFO[0]}"))[0].trim());
/** Whether bash parses `line`: one it cannot runs nothing, and tests nothing. */
const parses = async (line: string) => (await bash("-n", "-c", line))[1];
/** The builtins and keywords bash runs itself, which no stub stands for. */
const bashOwn = async () =>
  new Set((await bash("-c", "compgen -b; compgen -k"))[0].split("\n").filter(Boolean));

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

/**
 * What bash did with a line: each stub that ran, as its name and folder, and its PATH at its end.
 */
type Ran = { readonly ran: [name: string, folder: string][]; readonly path: string[] };
type Root = { root: string; project: string; stubs: string; log: string; out: string };

/** A fresh project for `line`, a stub standing for each of its names in every folder. */
function projectFor(line: string, own: Set<string>): Root {
  const root = Deno.realPathSync(Deno.makeTempDirSync());
  const at = { root, project: join(root, "p"), stubs: join(root, "stubs") };
  const [log, out] = [join(root, "ran.log"), join(root, "path.out")];
  for (const name of stubNames(line, own)) {
    for (const dir of [at.stubs, at.project, join(at.project, "bin"), join(at.project, "tools")]) {
      stub(dir, name, log);
    }
  }
  return { ...at, log, out };
}

async function run(line: string, own: Set<string>): Promise<Ran & { project: string }> {
  const at = projectFor(line, own);
  const code = `trap "declare -p PATH > '${at.out}'" EXIT; ${line}`;
  const env = { PATH: [at.stubs, ...BASE_PATH].join(":"), X: "tool", T: "tool", HOME: at.root };
  const signal = AbortSignal.timeout(10_000);
  const quiet = { stdin: "null", stdout: "null", stderr: "null" } as const;
  const args = ["--noprofile", "--norc", "-c", code];
  await new Deno.Command("bash", { args, cwd: at.project, env, clearEnv: true, signal, ...quiet })
    .output();
  const ran = exists(at.log) ? Deno.readTextFileSync(at.log).split("\n").filter(Boolean) : [];
  const path = finalPath(at.out);
  Deno.removeSync(at.root, { recursive: true });
  return { ran: ran.map((l) => l.split(" ", 2) as [string, string]), path, project: at.project };
}

/**
 * The folders of bash's PATH as its `declare -p` wrote it at its end. A line that replaces the
 * shell (`exec`) or its trap leaves none: only what ran is checked.
 */
function finalPath(out: string): string[] {
  const declared = exists(out) ? /PATH="(.*)"$/s.exec(Deno.readTextFileSync(out).trim()) : null;
  return (declared?.[1] ?? "").replace(/\\(["$`\\])/g, "$1").split(":").filter(Boolean);
}

/** A folder as the reading names it, relative to the project; `undefined` when outside it. */
function inProject(folder: string, project: string): string | undefined {
  const rel = relative(project, isAbsolute(folder) ? folder : join(project, folder || "."));
  return rel.startsWith("..") || isAbsolute(rel) ? undefined : rel;
}

/** The words at a program's place in `texts`' commands, and in the code each hands on. */
function programWords(texts: readonly string[], depth = 0): Set<string> {
  const found = new Set<string>();
  for (const words of nestedSegments(texts, { whole: true })) {
    programsAt(words).forEach((at) => found.add(words[at]));
    const code = handedCode(words);
    if (depth < 8 && code.length > 0) programWords(code, depth + 1).forEach((w) => found.add(w));
  }
  return found;
}

const hook = (command: string) =>
  new TextEncoder().encode(
    JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } }),
  );
const readingOf = (line: string) => commandPaths(".claude/settings.json", hook(line), () => false);

/** What the reading of a hook holding `line` misses of what bash did; nothing when not whole. */
function missed(line: string, did: Ran & { project: string }): string[] {
  const found = readingOf(line);
  if (!found.whole) return [];
  const [onPath, programs] = [new Set(found.onPath), programWords([line])];
  const unnamed = did.ran.filter(([name]) => !programs.has(name)).map(([n]) => `ran ${n}`);
  const folders = [...did.ran.map(([, folder]) => folder), ...did.path]
    .map((f) => inProject(f, did.project))
    .filter((f): f is string => f !== undefined && !onPath.has(f));
  return [...unnamed, ...folders.map((f) => `on PATH ${f || "."}`)];
}

/**
 * The corpus lines whose tools are all here and which this bash parses, each skipped one named in
 * a warning with its reason. A bash of version 4 or later parses every line.
 */
async function runnable(): Promise<string[]> {
  const lines = Deno.readTextFileSync(CORPUS).split("\n").filter((l) => l.trim() !== "");
  const absent = TOOLS.filter((t) => !real(t));
  assert(!REQUIRED || absent.length === 0, `required here: ${absent.join(", ")}`);
  const [major, kept] = [await bashMajor(), [] as string[]];
  for (const l of lines) {
    const tool = absent.find((t) => l.split(/\s+/).includes(t));
    const parsed = tool !== undefined || await parses(l);
    const reason = tool ? `${tool} is absent` : parsed ? "" : `bash ${major} cannot parse it`;
    if (reason === "") kept.push(l);
    else console.warn(`WARN posix_program_differential_test: SKIPPED (${reason}): ${l}`);
    assert(tool !== undefined || reason === "" || major < 4, `bash ${major} skipped: ${l}`);
  }
  return kept;
}

Deno.test({
  name: "every program bash runs for a corpus line is one the reading names, or it is not whole",
  ignore: IGNORED,
  async fn() {
    const own = await bashOwn();
    const [failures, ran]: [string[], number[]] = [[], []];
    for (const line of await runnable()) {
      const did = await run(line, own);
      ran.push(did.ran.length);
      const misses = missed(line, did);
      if (misses.length > 0) failures.push(`${line} => ${misses.join(", ")}`);
    }
    assertEquals(failures, []);
    assert(ran.reduce((a, b) => a + b, 0) >= MIN_RAN, `stubs ran: ${ran.join(" ")}`);
  },
});

Deno.test({
  name: "a plain line runs its stub, and is read whole: the differential is live",
  ignore: IGNORED,
  async fn() {
    const did = await run("lint", await bashOwn());
    assertEquals(did.ran.map(([name]) => name), ["lint"]);
    assertEquals([readingOf("lint").whole, missed("lint", did)], [true, []]);
  },
});
