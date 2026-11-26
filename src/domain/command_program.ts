/**
 * Which word of one command is its program, read as a shell reads its words, never run: past the
 * assignments a command sets for it (`CI=1 lint`) and the words that run the next word (`if`,
 * `exec`, `env`). The one place that says where a command's program is, and what a shell
 * assignment word is.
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

/** Words before a command's program: a keyword that runs the next, or a program that runs it. */
const LEADS = new Set(
  "if then else elif do while until ! { time exec command builtin env".split(" "),
);
/** Words that start no command: what follows them is a name or a pattern, not a program. */
const NOT_COMMANDS = new Set(["for", "case", "select", "function", "[", "[["]);

/** The place of the program among one command's words, or -1 when it starts none. */
export function programAt(words: readonly string[]): number {
  const at = words.findIndex((w) => assignmentOf(w) === undefined && !LEADS.has(w));
  return at < 0 || NOT_COMMANDS.has(words[at]) ? -1 : at;
}
