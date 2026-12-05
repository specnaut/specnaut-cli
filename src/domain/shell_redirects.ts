import type { Split } from "./shell_split.ts";

/**
 * What a redirect is, in the two readings the splitter (`shell_words.ts`) makes of a line. The
 * wide one knows the operators of bash and zsh, whose `&`, `|` or `!` is part of the operator, and
 * a file descriptor of any number of digits (`10>`). The narrow one is POSIX's: the operators `<`,
 * `>`, `>>`, `<>`, `<<`, `<<<`, `<&` and `>&` only, and a descriptor of one digit, so that
 * `>! npm`, `&>x npm` or `10>x lint` read as a shell without the wider forms runs them. A line on
 * which the wide reading uses a form the narrow one lacks is read in both.
 */

/** The operators of the narrow reading, longest first. */
const NARROW = ["<<<", ">>", "<>", "<<", ">&", "<&", ">", "<"];

/** The operators of the wide reading, longest first: bash's and zsh's. */
const WIDE = ["&>>|", "&>>!", ">>&|", ">>&!", "&>>", "&>|", "&>!", ">>|", ">>!", ">&!", ">&|"]
  .concat([">>&", "<<<", "&>", ">>", ">&", ">|", ">!", "<<", "<&", "<>", ">", "<"]);

/** A file descriptor of each reading: digits, unquoted, glued to the operator after them. */
const DESCRIPTOR = { wide: /^[0-9]+$/, narrow: /^[0-9]$/ };

/**
 * The redirect operator at `i` in the narrow or the wide reading, or `undefined`: a `<` or `>`
 * just before a `(` is none, as it starts a process substitution.
 */
export const redirectAt = (text: string, i: number, narrow: boolean): string | undefined =>
  /[<>]/.test(text[i]) && text[i + 1] === "("
    ? undefined
    : (narrow ? NARROW : WIDE).find((operator) => text.startsWith(operator, i));

/** Whether `word`, glued before `operator`, is its file descriptor in the reading. */
const isDescriptor = (word: string, quoted: boolean, operator: string, narrow: boolean) =>
  !quoted && operator[0] !== "&" && DESCRIPTOR[narrow ? "narrow" : "wide"].test(word);

/** Whether a redirect of the wide reading uses a form the narrow one lacks. */
const widens = (operator: string, descriptor: string | null): boolean =>
  !NARROW.includes(operator) || (descriptor !== null && descriptor.length > 1);

/**
 * A redirect's `operator` read into `split`: the word glued before it is its descriptor when it
 * is one, else a word `endWord` ends; the next word is its target. A line whose wide reading uses
 * a form the narrow one lacks is marked widened.
 */
export function redirectFrom(split: Split, operator: string, endWord: (s: Split) => void): number {
  const word = split.word;
  const fd = word !== null && isDescriptor(word, split.quoted, operator, split.narrow);
  if (fd) {
    split.redirects.push(word);
    [split.word, split.quoted] = [null, false];
  } else endWord(split);
  split.widened ||= !split.narrow && widens(operator, fd ? word : null);
  split.target = true;
  return operator.length;
}
