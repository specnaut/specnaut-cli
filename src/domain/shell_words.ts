import { assignmentOf } from "./command_program.ts";
import { wordPart } from "./shell_word_parts.ts";
import { redirectAt, redirectFrom } from "./shell_redirects.ts";
import { freshSplit, type Split, startCommand } from "./shell_split.ts";

/**
 * A command string split into words the way a shell would before it runs it, as far as a path is
 * concerned: quotes removed and the parts of one word joined (`"$DIR"/x.sh` is one word), a
 * `$(…)`, `${…}` or backquoted command kept whole inside its word (`shell_word_parts.ts`), and a
 * word ended by a blank, by `;`, `&`, `|`, `(`, `)`, or by a redirect. Nothing is expanded or run.
 * A blank is a space, a tab or a newline, as a POSIX shell reads it; a carriage return before a
 * newline belongs to the line's end.
 */

/** What ends a word: a POSIX shell's blanks, or every white space (`allBlanks`). */
const SEPARATOR = { posix: /[ \t\n;&|<>()]/, all: /[\s;&|<>()]/ };
/** A white space only `allBlanks` reads as a blank; a carriage return before a newline is none. */
const ODD_BLANK = /[^\S \t\n]/;
/** What starts another command: `;`, `&`, `|`, a line's end. */
const NEXT_COMMAND = /[;&|\n\r]/;
const LINE_END = /[\n\r]/;
const BLANK = /[ \t]/;

export const shellWords = (text: string): string[] => shellSegments(text).flat();

/**
 * The words of each command `text` holds, one list per command: a new one after `;`, `&`, `|`, a
 * line's end, at a `(` that opens a word (a subshell), and at the next word after a `)` closing
 * no `(` opened inside a word, a group's or a `case` pattern's (`*) npm test ;;`). A `(` inside a
 * word (`Bash(npm test:*)`) only ends it. A `(` after an assignment's `=` opens an array: the `(`
 * stays on its word (`path=(`), a line's end inside it is a blank, and its closing `)` is a word
 * of its own, which one that never closes lacks. A redirect's descriptor (`2>`) and target
 * (`>out`, `> "$LOG"`) go to the end of its command, in the order written: `2>&1 npm test` reads
 * `npm test 2 1`; a word that is no descriptor stays (`"2">x`, `2 >x`, `{fd}>x`), and a command of
 * redirects alone is a command of its own (`>x; lint` reads `x`, then `lint`). From a `#` that
 * starts a word to the line's end a shell reads a comment, where a `<` or `>` redirects nothing
 * (PowerShell's `<#…#>`). A line on which the wide reading of redirects used a form the narrow one
 * lacks is read again in the narrow one, and a line holding a white space no POSIX shell reads as a
 * blank (a no-break space, a vertical tab, a form feed, a carriage return before no newline) is
 * read again with every white space a blank, as PowerShell reads it, and such a carriage return
 * starting a command: its commands added. A text whose array spans lines is read line by line too.
 */
export const shellSegments = (text: string): string[][] =>
  segmentsOf(text, { narrow: false, allBlanks: false });

/** The commands of `text`, in a reading of redirects and of blanks. */
function segmentsOf(text: string, how: { narrow: boolean; allBlanks: boolean }): string[][] {
  const split = freshSplit(how.narrow, how.allBlanks);
  readText(split, text);
  const read = split.segments.filter((s) => s.length > 0).concat(split.spans ? byLine(text) : []);
  return read.concat(split.again.flatMap((line) => segmentsOf(line.text, line)));
}

/** Reads `text` into `split`: each separator, and each part of a word. */
function readText(split: Split, text: string): void {
  let i = 0;
  while (i < text.length) {
    const lineEnding = text[i] === "\r" && text[i + 1] === "\n";
    split.oddBlank ||= !split.allBlanks && !lineEnding && ODD_BLANK.test(text[i]);
    if (lineEnding || SEPARATOR[split.allBlanks ? "all" : "posix"].test(text[i])) {
      i += separate(split, text, i);
      continue;
    }
    if (split.word === null && text[i] === "#") [split.comment, split.target] = [true, false];
    const [part, next, quoted] = wordPart(text, i);
    [split.word, split.quoted, i] = [(split.word ?? "") + part, split.quoted || quoted, next];
  }
  endWord(split);
  lineEnd(split, text, i);
  split.segments.at(-1)!.push(...split.redirects);
}

/**
 * Each line's commands, read on their own, without the words that open an array. A line ends at a
 * newline, so one holding a carriage return before none is read in both ways as any other.
 */
const byLine = (text: string): string[][] =>
  text.split(/\r?\n/).flatMap((line) => shellSegments(line))
    .map((s) => s.filter((word) => arrayName(word) === undefined)).filter((s) => s.length > 0);

/**
 * Reads the separator at `i`, and starts another command where it does: how many characters it
 * takes. A redirect's operator takes them all.
 */
function separate(split: Split, text: string, i: number): number {
  const c = text[i];
  const redirect = split.comment ? undefined : redirectAt(text, i, split.narrow);
  if (redirect !== undefined) return redirectFrom(split, redirect, endWord);
  if (c === "(") return open(split);
  if (c === ")") return close(split);
  endWord(split);
  if (!BLANK.test(c)) split.target = false;
  if (LINE_END.test(c)) lineEnd(split, text, i);
  const inArray = split.arrays > 0 && LINE_END.test(c);
  if (inArray) split.spans = true;
  if (NEXT_COMMAND.test(c) && !inArray) startCommand(split);
  return 1;
}

/**
 * A line's end at `i`: a comment ends, and the line is read again in the narrow reading of
 * redirects when the wide one used a form the narrow lacks, and with every white space a blank
 * when it holds one a POSIX shell reads otherwise (`shellSegments`).
 */
function lineEnd(split: Split, text: string, i: number): void {
  const [line, allBlanks] = [text.slice(split.line, i), split.allBlanks];
  if (split.widened) split.again.push({ text: line, narrow: true, allBlanks });
  if (split.oddBlank) split.again.push({ text: line, narrow: split.narrow, allBlanks: true });
  [split.comment, split.widened, split.oddBlank, split.line] = [false, false, false, i + 1];
}

/** A `(`: an array after an assignment's `=`, kept on its word; a group where no word is read. */
function open(split: Split): number {
  const array = split.word !== null && assignmentOf(split.word)?.value === "";
  if (array) split.word += "(";
  const kind = array ? "array" : split.word === null ? "group" : "word";
  endWord(split, array);
  split.target = false;
  split.opened.push(kind);
  if (kind === "array") split.arrays++;
  if (kind === "group") startCommand(split);
  return 1;
}

/** A `)`: an array's is a word of its own; one closing no in-word `(` starts a command next. */
function close(split: Split): number {
  endWord(split);
  const kind = split.opened.pop();
  if (kind === "array") {
    split.arrays--;
    split.segments.at(-1)!.push(")");
  } else if (kind !== "word") split.starts = true;
  return 1;
}

/**
 * Adds the word read to its redirect's words, to the command read, or to one a `)` starts. A
 * value that is a quoted lone `(` is written `./(`, the same folder, so it opens no array, unless
 * `array` says the `(` opened one (split again as a command line, `PATH=./(` puts `.` on PATH
 * too, a folder too many).
 */
function endWord(split: Split, array = false): void {
  const read = split.word;
  if (read === null) return;
  const word = !array && split.quoted && arrayName(read) !== undefined
    ? `${read.slice(0, -1)}./(`
    : read;
  [split.word, split.quoted] = [null, false];
  if (split.target) {
    split.target = false;
    split.redirects.push(word);
    return;
  }
  if (split.starts) startCommand(split);
  split.segments.at(-1)!.push(word);
}

/** The name a word opening an array assigns (`path=(` assigns `path`), or `undefined`. */
export function arrayName(word: string): string | undefined {
  const set = assignmentOf(word);
  return set?.value === "(" ? set.name : undefined;
}
