import { isCommandLine } from "./nested_commands.ts";
import { psPathAsShell } from "./powershell_path.ts";
import { belowProject, READ_AS_WRITTEN } from "./project_variable.ts";
import { bindsThroughExpansion, namesOtherwise } from "./variable_binders.ts";
import { launch, shellOf } from "./shell_launch.ts";
import { wrapped } from "./command_program.ts";

/**
 * Code a command assembles while it runs, which no reading of its text gives: the reading of the
 * PATH it runs with, and of the files it runs, is then not whole. Keyed on positions, never on how
 * the code is spelled, since no list of spellings is complete:
 *
 * - (a) a program named by an expansion or a pattern: a command's word in a program's place holding
 *   a `$`, a backquote, a `{`, a `*`, a `?` or a `[` (`$CMD`, `./bin/l?nt`);
 * - (b) code built from an expansion: a word read as a command line of its own
 *   (`nested_commands.ts`), or the code handed to `eval`, to a shell's `-c` (`bash -c "$X"`), to
 *   PowerShell's `-Command`, or to `cmd /c`, holding any expansion but exact `$PATH`, `${PATH}`
 *   and the project's variable, and to a program of {@link HANDS_CODE}; PowerShell's own
 *   `iex`/`Invoke-Expression` is a form of `powershell_forms.ts`;
 * - (c) a shell reading its code from its input: one started with no script (`curl … | sh`), or
 *   with `-s`, `-`, `/dev/stdin`, a `/dev/fd/` file, a heredoc or a here-string;
 * - (d) a process substitution (`<(…)`, `>(…)`, zsh's `=(…)`), whose output a command reads as a
 *   file.
 *
 * And PATH set otherwise than by an assignment read: a binder whose name holds an expansion
 * (`variable_binders.ts`), and a word spelled `PATH` that neither assigns nor reads it (`read
 * PATH`, `for PATH in`, `printf -v PATH`, fish's `set -x PATH`, csh's `setenv PATH`). The code a
 * `python -c`, `node -e` or `perl -e` is handed is not read: a limit the docs state.
 */

/**
 * Whether the commands a group of strings runs (`texts`, and `commands`, their words, nested
 * commands included) assemble code at run time, by any rule of the module's doc.
 */
export function runsAssembledCode(
  texts: readonly string[],
  commands: readonly (readonly string[])[],
): boolean {
  const words = commands.flat();
  if (texts.some((t) => SUBSTITUTION.test(t))) return true;
  if (words.some((w) => isCommandLine(w) && expands(w))) return true;
  const shells = commands.some((c) => c.some((w) => shellOf(w) !== undefined));
  if (shells && texts.some((t) => t.includes("<<"))) return true;
  return commands.some((command) =>
    computedProgram(command, words) || codeBuilt(command) || handsBuiltCode(command) ||
    wrapped(command).code.some((code) => expands(code)) || bindsPathOtherwise(command)
  );
}

/** A process substitution: `<(` or `>(`, or `=(` opening a word. */
const SUBSTITUTION = /[<>]\(|(?:^|[\s;&|(])=\(/;

/** The project's variable and PATH, exactly so spelled: expansions the reading reads. */
const READ = new RegExp(READ_AS_WRITTEN, "g");

/**
 * Whether `text` holds an expansion the reading does not read: a `$` before anything but a blank,
 * or a backquote, once PowerShell's PATH is read as `$PATH` and the {@link READ} ones are taken
 * off; and, for `cmd`, a `%NAME%` other than `%PATH%` or a `!NAME!`.
 */
function expands(text: string, cmd = false): boolean {
  const rest = psPathAsShell(text).replace(READ, "");
  return /\$(?!\s|$)|`/.test(rest) || (cmd && /%(?!PATH%)[^%\s]+%|![^!\s]+!/i.test(rest));
}

/**
 * Whether a program one command's words may run is named by an expansion or a pattern (rule (a)):
 * any place `wrapped` reads as a program's, past every wrapper, or one holding what `xargs`
 * replaces there (`xargs -I X X`). The project's variable before its first `/` is the project's
 * folder (`belowProject`). A PowerShell variable assigned (`$env:Path += …`, `$x = 1`) is no
 * program, unless a word of the group binds the name a shell would read there (`env=…`, `read x`).
 */
export function computedProgram(words: readonly string[], all: readonly string[]): boolean {
  const { programs, replaced } = wrapped(words);
  return programs.some((at) => {
    const word = words[at];
    if (psAssigned(words, at, all)) return false;
    const pattern = /[$`{*?[]/.test(belowProject(word) ?? word);
    return pattern || replaced.some((r) => r === "" || word.includes(r));
  });
}

const PS_VARIABLE = /^\$(?:\{([^}]+)\}|([\w:]+))/;
const ASSIGN = /^(?:[-+*/%]|\?\?)?=/;

/** Whether `words[at]` is a PowerShell variable assigned, its name bound by no word of `all`. */
function psAssigned(words: readonly string[], at: number, all: readonly string[]): boolean {
  const variable = PS_VARIABLE.exec(words[at]);
  if (variable === null) return false;
  const after = words[at].slice(variable[0].length);
  if (!ASSIGN.test(after === "" ? words[at + 1] ?? "" : after)) return false;
  const name = (variable[1] ?? variable[2]).split(":")[0];
  return !all.some((w) =>
    w === name || [`${name}=`, `${name}+=`, `${name}[`].some((b) => w.startsWith(b))
  );
}

/**
 * Whether one command hands code built from an expansion to `eval` or a shell, or starts a shell
 * that reads its code from its input (rules (b) and (c)). Code `xargs` fills is built too: one
 * holding the text it replaces (`xargs -I% sh -c 'tools/%'`), and a `-c` it hands no code, which
 * its input then is (`… | xargs sh -c`).
 */
function codeBuilt(words: readonly string[]): boolean {
  const { feeds, replaced } = wrapped(words);
  const filled = (code: string) =>
    feeds && (code === "" || replaced.some((r) => r === "" || code.includes(r)));
  return words.some((word, at) => {
    if (word === "eval") return expands(words.slice(at + 1).join(" "));
    const shell = shellOf(word);
    if (shell === undefined) return false;
    const run = launch(shell, words.slice(at + 1));
    if (run.stdin || run.code === undefined) return run.stdin;
    return expands(run.code, shell === "cmd") || filled(run.code);
  });
}

/**
 * The programs that hand code to a shell they start, and where it is among their words: `trap`'s
 * first operand, every word of `watch` after its options (joined, as it hands them to `sh -c`),
 * and an option's value. The one table of code a program other than a shell or `eval` is handed.
 */
export const HANDS_CODE: ReadonlyMap<string, "first" | "rest" | readonly string[]> = new Map<
  string,
  "first" | "rest" | readonly string[]
>([
  ["trap", "first"],
  ["watch", "rest"],
  ...["su", "runuser", "script", "flock"].map((p) => [p, ["-c", "--command"]] as const),
  ["env", ["-S", "--split-string"]],
]);

/** Whether one command hands a program of {@link HANDS_CODE} code holding an expansion (rule (b)). */
const handsBuiltCode = (words: readonly string[]): boolean =>
  words.some((word, at) => codeFor(word, words.slice(at + 1)).some((code) => expands(code)));

/** The code a word of {@link HANDS_CODE} is handed by the words after it (`rest`). */
function codeFor(word: string, rest: readonly string[]): string[] {
  const where = HANDS_CODE.get(word.slice(word.lastIndexOf("/") + 1));
  if (where === undefined) return [];
  if (where === "first") return [rest.find((w) => w !== "--") ?? ""];
  if (where === "rest") return [rest.filter((w) => !w.startsWith("-")).join(" ")];
  return rest.flatMap((w, i) => optionValue(w, rest[i + 1], where) ?? []);
}

/**
 * Each text one command hands as code to run: to `eval`, to a shell (`launch`), to a program of
 * {@link HANDS_CODE}, or through a wrapper's option (`env -S`). Its commands are its own.
 */
export function handedCode(words: readonly string[]): string[] {
  return [
    ...wrapped(words).code,
    ...words.flatMap((word, at) => {
      const rest = words.slice(at + 1);
      const shell = shellOf(word);
      const code = shell === undefined ? undefined : launch(shell, rest).code;
      return [
        ...(word === "eval" ? [rest.join(" ")] : []),
        ...(code === undefined ? [] : [code]),
        ...codeFor(word, rest),
      ];
    }),
  ];
}

/** The value `word` gives one of `options`: after it, glued (`-cX`), or after a long one's `=`. */
function optionValue(word: string, next: string | undefined, options: readonly string[]) {
  for (const option of options) {
    if (word === option) return next;
    if (option.startsWith("--") && word.startsWith(`${option}=`)) {
      return word.slice(option.length + 1);
    }
    if (!option.startsWith("--") && word.startsWith(option)) return word.slice(option.length);
  }
}

/**
 * Whether one command may set PATH otherwise than by an assignment the reading reads: a binder
 * whose name holds an expansion (`bindsThroughExpansion`), or a word naming PATH, in any letter
 * case (`namesOtherwise`), that is neither `PATH=…` nor `export PATH`.
 */
function bindsPathOtherwise(words: readonly string[]): boolean {
  if (bindsThroughExpansion(words)) return true;
  return namesOtherwise(
    words,
    /^path$/i,
    (word, at) => /^path\+?=/i.test(word) || (word === "PATH" && words[at - 1] === "export"),
  );
}
