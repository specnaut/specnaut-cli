/**
 * The state of a split under way (`shell_words.ts`), and the step every reading of it shares:
 * starting another command.
 */

/** What a `(` opened: an array's items, a part of a word, or a group of commands. */
export type Opened = "array" | "word" | "group";

/**
 * A line read again, in the wide or the narrow reading of redirects, and with every white space
 * ending a word (`allBlanks`) or a POSIX shell's blanks only.
 */
export type Again = {
  readonly text: string;
  readonly narrow: boolean;
  readonly allBlanks: boolean;
};

/**
 * A split under way. Of the text: the commands so far, the last one being read; what each `(` not
 * yet closed opened, how many are arrays, whether one spans lines; the lines to read again;
 * which reading of redirects (`shell_redirects.ts`) is made, and which white space ends a word.
 * Of the word: what is read, whether a part of it was quoted, whether it is a redirect's target,
 * whether a comment is read. Of the command: whether the next word starts another, and its
 * redirects' words. Of the line: where it starts, whether a redirect on it widened, and whether it
 * holds a white space only `allBlanks` reads as a blank.
 */
export type Split = {
  readonly segments: string[][];
  readonly opened: Opened[];
  arrays: number;
  spans: boolean;
  readonly again: Again[];
  readonly narrow: boolean;
  readonly allBlanks: boolean;
  word: string | null;
  quoted: boolean;
  target: boolean;
  comment: boolean;
  starts: boolean;
  readonly redirects: string[];
  line: number;
  widened: boolean;
  oddBlank: boolean;
};

/** A split about to start, in a reading of redirects, with every white space a blank or not. */
export const freshSplit = (narrow: boolean, allBlanks: boolean): Split => ({
  segments: [[]],
  opened: [],
  arrays: 0,
  spans: false,
  again: [],
  narrow,
  allBlanks,
  word: null,
  quoted: false,
  target: false,
  comment: false,
  starts: false,
  redirects: [],
  line: 0,
  widened: false,
  oddBlank: false,
});

/**
 * Starts another command: the redirects' words go to the end of the one being read, and a command
 * made of them alone is a command of its own. None is started while the one being read is empty.
 */
export function startCommand(split: Split): void {
  split.starts = false;
  const last = split.segments.at(-1)!;
  last.push(...split.redirects.splice(0));
  if (last.length > 0) split.segments.push([]);
}
