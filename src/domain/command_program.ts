/**
 * Which words of one command may be its program, read as a shell and the wrappers it runs read
 * their words, never run: past the assignments a command sets for it (`CI=1 lint`), the keywords
 * that run the next word (`if`, `!`, `coproc`), and each wrapper of {@link WRAPPERS} with its
 * options and leading operands (`timeout -s KILL 5 lint`, `sudo -u ci lint`). The one place that
 * says where a command's program is, and what a shell assignment word is.
 */

/** A shell assignment word: its name, whether it appends (`+=`), and its value. */
export type Assignment = {
  readonly name: string;
  readonly append: boolean;
  readonly value: string;
};

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)(\+?)=(.*)$/s;

/** The assignment `word` is (`NAME=value`, `NAME+=value`), or `undefined`. */
export function assignmentOf(word: string): Assignment | undefined {
  const set = ASSIGNMENT.exec(word);
  return set === null ? undefined : { name: set[1], append: set[2] === "+", value: set[3] };
}

/** Keywords before a command's program, which run the next word. */
const LEADS = new Set("if then else elif do while until ! { coproc noglob nocorrect".split(" "));
/** Words that start no command: what follows them is a name or a pattern, not a program. */
const NOT_COMMANDS = new Set(["for", "case", "select", "function", "[", "[["]);

/**
 * A program that runs a program it is handed: its flags (single letters, or long names), its
 * options that take a value, how many operands come before the program (`timeout`'s duration,
 * `flock`'s lock file), whether assignments do (`env`), the options with which it runs none
 * (`command -v`), those that clear the environment, PATH with it, and the one that names the
 * folders the program is searched in (BSD `env -P`).
 */
type Wrapper = {
  readonly flags: string;
  readonly values: readonly string[];
  readonly operands?: number;
  readonly assigns?: boolean;
  readonly none?: readonly string[];
  readonly clears?: readonly string[];
  readonly path?: string;
};

/** The wrappers the reading knows; one it does not is a limit the docs state. */
export const WRAPPERS: ReadonlyMap<string, Wrapper> = new Map<string, Wrapper>([
  ["env", {
    flags: "i0v --ignore-environment --null --debug",
    values: ["-u", "-C", "-P", "-S", "--unset", "--chdir", "--split-string"],
    assigns: true,
    clears: ["-i", "-", "--ignore-environment"],
    path: "-P",
  }],
  ["exec", { flags: "cl", values: ["-a"], clears: ["-c"] }],
  ["command", { flags: "p", values: [], none: ["-v", "-V"] }],
  ["time", { flags: "pv --portability --verbose", values: ["-f", "-o", "--format", "--output"] }],
  ["builtin", { flags: "", values: [] }],
  ["nohup", { flags: "", values: [] }],
  ["timeout", {
    flags: "v --verbose --preserve-status --foreground",
    values: ["-s", "-k", "--signal", "--kill-after"],
    operands: 1,
  }],
  ["nice", { flags: "", values: ["-n", "--adjustment"] }],
  ["sudo", {
    flags: "AbEeHiKklnPSsVv --preserve-env --login --non-interactive --shell",
    values: ["-u", "-g", "-h", "-p", "-C", "-D", "-r", "-t", "-U", "-T", "-R", "--user", "--group"],
  }],
  ["xargs", {
    flags: "0prtx --null --no-run-if-empty --verbose --interactive",
    values: ["-I", "-L", "-n", "-P", "-s", "-d", "-E", "-a", "--max-args", "--delimiter"],
  }],
  ["flock", {
    flags: "sxunoF --shared --exclusive --unlock --nonblock --no-fork",
    values: ["-w", "-E", "--timeout", "--conflict-exit-code"],
    operands: 1,
  }],
]);

/**
 * What the wrappers of one command do beside running a program: whether one clears PATH, the
 * folders one names to search the program in, and each word `xargs` replaces in it.
 */
export type Wrapped = {
  readonly programs: number[];
  clears: boolean;
  readonly searched: string[];
  readonly replaced: string[];
};

/** A place to read from: a program's place (`null`), or the options of the wrapper so named. */
type Step = readonly [at: number, wrapper: string | null];

/**
 * Each place a program may start among one command's words, and what its wrappers do: a worklist
 * over the words, each place read once. A known flag steps one word, a known option with a value
 * two; one the table does not know steps both, so a program is never missed for guessing whether
 * it takes a value. Wrappers chain, `--` ends options, and a wrapper's leading operands are skipped.
 */
export function wrapped(words: readonly string[]): Wrapped {
  const out: Wrapped = { programs: [], clears: false, searched: [], replaced: [] };
  const [seen, work] = [new Set<string>(), [[0, null]] as Step[]];
  while (work.length > 0) {
    const [at, wrapper] = work.pop()!;
    if (at >= words.length || seen.has(`${at}:${wrapper}`)) continue;
    seen.add(`${at}:${wrapper}`);
    work.push(
      ...(wrapper === null ? programStep(words, at, out) : optionStep(words, at, wrapper, out)),
    );
  }
  out.programs.sort((a, b) => a - b);
  return out;
}

/** Each place a program may start among one command's words (`wrapped`). */
export const programsAt = (words: readonly string[]): number[] => wrapped(words).programs;

/** The place of the program among one command's words, its first candidate, or -1. */
export const programAt = (words: readonly string[]): number => programsAt(words)[0] ?? -1;

/** The program at `at`, past assignments and keywords: a candidate, or a wrapper to read on. */
function programStep(words: readonly string[], at: number, out: Wrapped): Step[] {
  let p = at;
  while (p < words.length && (assignmentOf(words[p]) !== undefined || LEADS.has(words[p]))) p++;
  if (p >= words.length || NOT_COMMANDS.has(words[p])) return [];
  // A wrapper is named bare or by an absolute path; `./tools/env` is a file of the repository.
  const name = words[p].startsWith("/") ? words[p].slice(words[p].lastIndexOf("/") + 1) : words[p];
  if (WRAPPERS.has(name)) return [[p + 1, name]];
  if (!out.programs.includes(p)) out.programs.push(p);
  return [];
}

/** The option of `wrapper` at `at`: where reading goes on, and what it notes in `out`. */
function optionStep(words: readonly string[], at: number, wrapper: string, out: Wrapped): Step[] {
  const [w, word] = [WRAPPERS.get(wrapper)!, words[at]];
  if (w.none?.includes(word)) return [];
  if (w.clears?.includes(word)) out.clears = true;
  const program = (from: number): Step[] => [[from + (w.operands ?? 0), null]];
  if (word === "--") return program(at + 1);
  if (!word.startsWith("-") || (word === "-" && !w.clears?.includes("-"))) return program(at);
  if (wrapper === "xargs" && /^-i|^--replace/.test(word)) {
    out.replaced.push(word.replace(/^(?:-i|--replace=?)/, "") || "{}");
    return [[at + 1, wrapper]];
  }
  const [taken, value] = optionTaken(word, words[at + 1], w);
  if (value !== undefined && wrapper === "xargs" && word.startsWith("-I")) out.replaced.push(value);
  if (value !== undefined && w.path !== undefined && word.startsWith(w.path)) {
    out.searched.push(value);
  }
  return taken.map((n) => [at + n, wrapper] as Step);
}

/**
 * How many words an option takes (`[1]` a flag or a glued value, `[2]` a value after it, `[1, 2]`
 * one the table does not know), and its value when it has one.
 */
function optionTaken(word: string, next: string | undefined, w: Wrapper): [number[], string?] {
  const [short, ...longs] = w.flags.startsWith("-")
    ? ["", ...w.flags.split(" ")]
    : w.flags.split(" ");
  if (word.startsWith("--")) return longTaken(word, next, w, longs);
  if (w.values.includes(word)) return [[2], next];
  const glued = w.values.find((v) => v.length === 2 && word.startsWith(v));
  if (glued !== undefined) return [[1], word.slice(2)];
  const letters = word.slice(1);
  if ([...letters].every((c) => short.includes(c))) return [[1]];
  const last = `-${letters.at(-1)}`;
  if ([...letters.slice(0, -1)].every((c) => short.includes(c)) && w.values.includes(last)) {
    return [[2], next];
  }
  return [[1, 2]];
}

/** How many words a long option (`--name`, `--name=value`) takes, as {@link optionTaken} says. */
function longTaken(word: string, next: string | undefined, w: Wrapper, longs: string[]) {
  if (word.includes("=")) return [[1], word.slice(word.indexOf("=") + 1)] as [number[], string];
  if (w.values.includes(word)) return [[2], next] as [number[], string?];
  return [longs.includes(word) ? [1] : [1, 2]] as [number[]];
}
