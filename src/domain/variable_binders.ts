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
 * An expansion that assigns a default to the variable a name it holds names: zsh's `${(P)n:=…}`,
 * bash's `${!n=…}`. Any variable may be the one it binds.
 */
const INDIRECT_DEFAULT = /\$\{(?:\([^)]*P[^)]*\)|!)[^}]*=/;

/**
 * Whether one command's words may bind a variable through a name only running it gives: `eval`,
 * or a binder whose name holds an expansion (`bindsThroughExpansion`).
 */
export const bindsByExpansion = (words: readonly string[]): boolean =>
  words.includes("eval") || bindsThroughExpansion(words);

/**
 * Whether one command's words hold a binder whose name holds an expansion (`export "$n=…"`,
 * `env ${n}DIR=…`, `read $n`, `mapfile $n`, `let "$n=1"`, `printf -v$n`), or a name reference
 * (`namerefAt`): any variable, PATH and the project's included, may be the one it binds.
 */
export function bindsThroughExpansion(words: readonly string[]): boolean {
  if (words.some((word) => INDIRECT_DEFAULT.test(word))) return true;
  return words.some((word, at) => {
    if (namerefAt(words, at)) return true;
    const v = words[at + 1] ?? "";
    const names = BINDERS.has(word)
      ? words.slice(at + 1)
      : word === "printf" && v.startsWith("-v")
      ? [v === "-v" ? words[at + 2] ?? "" : v.slice(2)]
      : [];
    return names.some((name) => EXPANDS.test(name.split("=")[0]));
  });
}

/** The binders that declare a name reference given `n` in an option before their first name. */
const DECLARERS = new Set(["declare", "typeset", "local"]);

/**
 * Whether the word at `at` declares a name reference: ksh's `nameref`, or a {@link DECLARERS} word
 * given `-n` in any cluster (`-n`, `-gn`, `-nr`) before its first name. Every assignment to the
 * reference then sets the variable its value names, which a later word (`read r`) or a value built
 * in pieces may choose when the command runs: any reference binds, whatever its value holds.
 */
function namerefAt(words: readonly string[], at: number): boolean {
  if (words[at] === "nameref") return true;
  if (!DECLARERS.has(words[at])) return false;
  for (const word of words.slice(at + 1)) {
    if (word === "--" || !/^-\w/.test(word)) return false;
    if (word.includes("n")) return true;
  }
  return false;
}

/**
 * Whether a word of one command names a variable `name` matches, as a binder's operand or a
 * nameref's value (`read PATH`, `for PATH in`, `p=PATH`, fish's `set -x PATH`), whole or as a piece
 * around `=`, a glued option before it (`-vPATH`) or not, a subscript after it or not (`declare
 * PATH[0]=…`), or as the name an expansion assigns a default (`: ${CDPATH:=tools}`): any binder,
 * one no list names included, may set it. A word `assigns` says the reading reads (`PATH=…`) is not
 * one.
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

/**
 * A piece, and what follows each letter of a glued option leading it (`-vPATH`, `-uPATH` are
 * `PATH`: which letter takes a value is each binder's own), each without a subscript (`PATH[0]`
 * sets `PATH`, as a shell sets an array's element), and each the name of an expansion that
 * assigns a default (`${PATH:=…}`, `${PATH::=…}`) is.
 */
function tails(piece: string): string[] {
  const run = /^-([A-Za-z]*)/.exec(piece);
  const all = run === null ? [piece] : [piece, ...[...run[1]].map((_, i) => piece.slice(i + 2))];
  return all.map((t) => t.replace(/\[.*\]$/s, "").replace(/^\$\{/, "").replace(/:{1,2}$/, ""));
}
