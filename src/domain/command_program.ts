import { type Effect, readOption, type Wrapper } from "./wrapper_options.ts";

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

/** The wrappers the reading knows; one it does not is a limit the docs state. */
export const WRAPPERS: ReadonlyMap<string, Wrapper> = new Map<string, Wrapper>([
  ["env", {
    flags: "i0v",
    values: "uCPS",
    longs: ["ignore-environment", "null", "debug"],
    longValues: ["unset", "chdir", "split-string"],
    effects: {
      "i": "clears",
      "-": "clears",
      "ignore-environment": "clears",
      "u": "unsets",
      "unset": "unsets",
      "P": "searched",
      "S": "code",
      "split-string": "code",
    },
  }],
  ["exec", { flags: "cl", values: "a", effects: { c: "clears" } }],
  ["command", { flags: "p", values: "", none: "vV" }],
  ["time", {
    flags: "pqv",
    values: "fo",
    longs: ["portability", "verbose", "append", "quiet"],
    longValues: ["format", "output"],
  }],
  ["builtin", { flags: "", values: "" }],
  ["nohup", { flags: "", values: "" }],
  ["timeout", {
    flags: "v",
    values: "sk",
    longs: ["verbose", "preserve-status", "foreground"],
    longValues: ["signal", "kill-after"],
    operands: 1,
  }],
  ["nice", { flags: "", values: "n", longValues: ["adjustment"] }],
  ["sudo", {
    flags: "AbEeHiKklnPSsVv",
    values: "ughpCDrtUTR",
    longs: ["preserve-env", "login", "non-interactive", "shell", "background", "set-home"],
    longValues: ["user", "group", "host", "prompt", "close-from", "chdir", "role", "type"],
  }],
  ["xargs", {
    flags: "0prtx",
    values: "ILnPsdEa",
    longs: ["null", "no-run-if-empty", "verbose", "interactive", "exit", "open-tty"],
    longValues: ["max-args", "delimiter", "max-procs", "arg-file", "max-chars", "process-slot-var"],
    optional: { i: "{}", replace: "{}", l: "1", "max-lines": "1", e: "", eof: "" },
    feeds: true,
    effects: { I: "replaced", i: "replaced", replace: "replaced", "?": "replaced" },
  }],
  ["flock", {
    flags: "sxunoF",
    values: "wE",
    longs: ["shared", "exclusive", "unlock", "nonblock", "no-fork", "close", "verbose"],
    longValues: ["timeout", "conflict-exit-code"],
    operands: 1,
  }],
]);

/**
 * What the wrappers of one command do beside running a program: whether one clears PATH (or the
 * environment), the folders one names to search the program in, each text `xargs` replaces in it
 * (`""`: one it may replace that is not known), the code one hands a shell, and whether one feeds
 * its input to the program (`xargs`).
 */
export type Wrapped = {
  readonly programs: number[];
  clears: boolean;
  readonly searched: string[];
  readonly replaced: string[];
  readonly code: string[];
  feeds: boolean;
};

/** A place to read from: a program's place (`null`), or the options of the wrapper so named. */
type Step = readonly [at: number, wrapper: string | null];

/**
 * Each place a program may start among one command's words, and what its wrappers do: a worklist
 * over the words, each place read once. A known flag steps one word, a known option with a value
 * two; one the table does not know steps both, so a program is never missed for guessing whether it
 * takes a value. Wrappers chain, `--` ends options, and a wrapper's leading operands are skipped.
 */
export function wrapped(words: readonly string[]): Wrapped {
  const out = fresh();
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

/**
 * The program a word names, as a table of programs is looked up: its base name past any `/` or
 * `\\`, in lower case, a Windows `.exe` taken off. The one reading every table of programs uses.
 */
export const programName = (word: string): string =>
  word.slice(Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\")) + 1).toLowerCase()
    .replace(/\.exe$/, "");

/** What no wrapper has done yet. */
const fresh = (): Wrapped => ({
  programs: [],
  clears: false,
  searched: [],
  replaced: [],
  code: [],
  feeds: false,
});

/** Each place a program may start among one command's words (`wrapped`). */
export const programsAt = (words: readonly string[]): number[] => wrapped(words).programs;

/** The place of the program among one command's words, its first candidate, or -1. */
export const programAt = (words: readonly string[]): number => programsAt(words)[0] ?? -1;

/** The program at `at`, past assignments and keywords: a candidate, or a wrapper to read on. */
function programStep(words: readonly string[], at: number, out: Wrapped): Step[] {
  let p = at;
  while (p < words.length && (assignmentOf(words[p]) !== undefined || LEADS.has(words[p]))) p++;
  if (p >= words.length || NOT_COMMANDS.has(words[p])) return [];
  // By its base name in any letter case, as a path may lead to it from anywhere; one with a
  // slash may be a file of the project too, so it stays a program as well.
  const [word, name] = [words[p], programName(words[p])];
  const wrapper = WRAPPERS.has(name);
  if ((!wrapper || /[\\/]/.test(word)) && !out.programs.includes(p)) out.programs.push(p);
  return wrapper ? [[p + 1, name]] : [];
}

/**
 * The option of `wrapper` at `at`: where reading goes on, and its effects noted in `out`, letter by
 * letter. One the row does not know is read as doing what an option of it may (it clears PATH,
 * and `xargs` replaces a text that is not known), so no effect is lost to a spelling.
 */
function optionStep(words: readonly string[], at: number, wrapper: string, out: Wrapped): Step[] {
  const [w, word] = [WRAPPERS.get(wrapper)!, words[at]];
  out.feeds ||= w.feeds === true;
  const program = (from: number): Step[] => [[from + (w.operands ?? 0), null]];
  if (word === "--") return program(at + 1);
  if (word === "-" && w.effects?.["-"] !== undefined) {
    note(out, w.effects["-"]);
    return [[at + 1, wrapper]];
  }
  if (!word.startsWith("-") || word === "-") return program(at);
  const read = readOption(word, words[at + 1], w);
  for (const [key, value] of read.noted) note(out, w.effects?.[key], value);
  if (read.unknown) [note(out, "clears"), note(out, w.effects?.["?"])];
  return read.steps.map((n) => [at + n, wrapper] as Step);
}

/** Notes in `out` what an option does (`Effect`), with the value it was given. */
function note(out: Wrapped, effect: Effect | undefined, value?: string): void {
  if (effect === "clears" || (effect === "unsets" && (value ?? "PATH") === "PATH")) {
    out.clears = true;
  } else if (effect === "searched" && value !== undefined) out.searched.push(value);
  else if (effect === "replaced") out.replaced.push(value ?? "");
  else if (effect === "code") out.code.push(value ?? "");
}
