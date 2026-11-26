/**
 * The words that bind a variable, read as text, never run: the one place that says which words of
 * a command may set a variable other than by an assignment a reading reads. A binder whose name
 * holds an expansion may bind any variable (`bindsThroughExpansion`); a word naming a variable
 * anywhere but in the assignment a reading reads may bind that one (`namesOtherwise`). The PATH
 * rule (`assembled_code.ts`) and the project variable's (`command_words.ts`) both read them here.
 */

/**
 * The words that bind a variable named by a word after them, an option glued to its name
 * (`read -a$n`) included: the shell's builtins, and `env`, which sets each `NAME=…` for the
 * command it runs. `printf` binds only the name its `-v` gives (`printf -v "$n"`, `printf -v$n`).
 */
const BINDERS = new Set(
  "export declare typeset local readonly read mapfile readarray getopts let env".split(" "),
);
const EXPANDS = /[$`]/;

/**
 * Whether one command's words may bind a variable through a name only running it gives: `eval`,
 * or a binder whose name holds an expansion (`bindsThroughExpansion`).
 */
export const bindsByExpansion = (words: readonly string[]): boolean =>
  words.includes("eval") || bindsThroughExpansion(words);

/**
 * Whether one command's words hold a binder whose name holds an expansion (`export "$n=…"`,
 * `env ${n}DIR=…`, `read $n`, `mapfile $n`, `let "$n=1"`, `printf -v$n`): any variable, PATH and
 * the project's included, may be the one it binds.
 */
export function bindsThroughExpansion(words: readonly string[]): boolean {
  return words.some((word, at) => {
    const v = words[at + 1] ?? "";
    const names = BINDERS.has(word)
      ? words.slice(at + 1)
      : word === "printf" && v.startsWith("-v")
      ? [v === "-v" ? words[at + 2] ?? "" : v.slice(2)]
      : [];
    return names.some((name) => EXPANDS.test(name.split("=")[0]));
  });
}

/**
 * Whether a word of one command names a variable `name` matches, as a binder's operand or a
 * nameref's value (`read PATH`, `for PATH in`, `p=PATH`, fish's `set -x PATH`), whole or as a
 * piece around `=`, a glued `-a` or `-v` before it (`-vPATH`) or not: any binder, one no list
 * names included, may set it. A word `assigns` says the reading reads (`PATH=…`) is not one.
 */
export function namesOtherwise(
  words: readonly string[],
  name: RegExp,
  assigns: (word: string, at: number) => boolean,
): boolean {
  return words.some((word, at) =>
    !assigns(word, at) && word.split("=").some((piece) => tails(piece).some((t) => name.test(t)))
  );
}

/** A piece, and what follows each `a` or `v` of a glued option leading it (`-vPATH` is `PATH`). */
function tails(piece: string): string[] {
  const run = /^-([A-Za-z]*)/.exec(piece);
  if (run === null) return [piece];
  return [piece, ...[...run[1]].flatMap((c, i) => /[av]/.test(c) ? [piece.slice(i + 2)] : [])];
}
