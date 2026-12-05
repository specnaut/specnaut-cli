import { assignmentOf } from "./command_program.ts";

/**
 * What ends a word outside quotes is `SEPARATOR`. A command string split into words the way a shell would before it runs it, as far as a path is
 * concerned: quotes removed and the parts of one word joined (`"$DIR"/x.sh` is one word), a
 * `$(…)`, `${…}` or backquoted command kept whole inside its word, and a word ended by a blank or
 * by `;`, `&`, `|`, `<`, `>`, `(`, `)`. Nothing is expanded or run: a variable stays as written.
 */

const SEPARATOR = /[\s;&|<>()]/;

/** What a backslash escapes outside quotes; else it is kept, as in a Windows path. */
const ESCAPED = /[\s"'\\$`;&|<>()]/;

export function shellWords(text: string): string[] {
  return shellSegments(text).flat();
}

/** What starts another command: `;`, `&`, `|`, a line's end. */
const NEXT_COMMAND = /[;&|\n\r]/;
const LINE_END = /[\n\r]/;

/**
 * The words of each command `text` holds, one list per command: a new one after `;`, `&`, `|`, a
 * line's end, and at a `(` that opens a word (a subshell). A `(` inside a word, as in a permission
 * rule `Bash(npm test:*)`, only ends the word: what follows is not a command's first word. A `(`
 * after an assignment's `=` opens an array (`path=(tools $path)`): the `(` stays on its word
 * (`path=(`), each item is a word, a line's end inside it is a blank, and the `)` closing it is a
 * word of its own, which an array that never closes lacks (`arrayName`). The text may open an
 * array where the shell opens none (in a comment), so the lines of a text holding one that spans
 * lines are read as commands of their own too: a command is read twice, never missed. A `)` that closes no `(`
 * opened inside a word, a group's or a `case` pattern's (`*) npm test ;;`), starts a new command
 * at the next word, but for a word a redirect is aimed at or from (`(cd x && make) > "$LOG"`,
 * `2>`), which stays in the command it redirects.
 */
export function shellSegments(text: string): string[][] {
  const split: Split = { segments: [[]], word: null, opened: [], arrays: 0 };
  let i = 0;
  while (i < text.length) {
    if (SEPARATOR.test(text[i])) {
      separate(split, text[i]);
      i++;
      continue;
    }
    const [part, next] = wordPart(text, i);
    split.word = (split.word ?? "") + part;
    i = next;
  }
  endWord(split);
  const read = split.segments.filter((s) => s.length > 0);
  return split.spans ? read.concat(byLine(text)) : read;
}

/** Each line's commands, read on their own, without the words that open an array. */
const byLine = (text: string): string[][] =>
  text.split(LINE_END).flatMap((line) => shellSegments(line))
    .map((s) => s.filter((word) => arrayName(word) === undefined)).filter((s) => s.length > 0);

/** What a `(` opened: an array's items, a part of a word, or a group of commands. */
type Opened = "array" | "word" | "group";

/**
 * A split under way: the commands so far, the last one being read, the word being read, what each
 * `(` not yet closed opened, how many of them are arrays, whether one spans lines, whether the
 * next word starts a command, and whether the word being read follows a redirect.
 */
type Split = {
  readonly segments: string[][];
  word: string | null;
  readonly opened: Opened[];
  arrays: number;
  spans?: boolean;
  starts?: boolean;
  redirected?: boolean;
};

/** Ends the word at the separator `c`, and starts another command where `c` does. */
function separate(split: Split, c: string): void {
  if (c === "(") return open(split);
  if (c === ")") return close(split);
  const redirect = c === "<" || c === ">";
  endWord(split, redirect);
  split.redirected = redirect || (split.redirected && (c === " " || c === "\t"));
  const inArray = split.arrays > 0 && LINE_END.test(c);
  if (inArray) split.spans = true;
  if (NEXT_COMMAND.test(c) && !inArray) startCommand(split);
}

/** A `(`: an array after an assignment's `=`, kept on its word; a group where no word is read. */
function open(split: Split): void {
  const array = split.word !== null && assignmentOf(split.word)?.value === "";
  if (array) split.word += "(";
  const kind = array ? "array" : split.word === null ? "group" : "word";
  endWord(split);
  split.opened.push(kind);
  if (kind === "array") split.arrays++;
  if (kind === "group") startCommand(split);
}

/** A `)`: an array's is a word of its own; one closing no in-word `(` starts a command next. */
function close(split: Split): void {
  endWord(split);
  const kind = split.opened.pop();
  if (kind === "array") {
    split.arrays--;
    split.segments.at(-1)!.push(")");
  } else if (kind !== "word") split.starts = true;
}

/** Adds the word read to the command read, or to a new one a `)` starts, but for a redirect's. */
function endWord(split: Split, redirects = false): void {
  if (split.word === null) return;
  if (split.starts && !redirects && !split.redirected) startCommand(split);
  split.segments.at(-1)!.push(split.word);
  [split.word, split.redirected] = [null, false];
}

/** Starts another command, unless the one being read holds no word yet. */
function startCommand(split: Split): void {
  split.starts = false;
  if (split.segments.at(-1)!.length > 0) split.segments.push([]);
}

/** The name a word opening an array assigns (`path=(` assigns `path`), or `undefined`. */
export function arrayName(word: string): string | undefined {
  const set = assignmentOf(word);
  return set?.value === "(" ? set.name : undefined;
}

/** The part of a word that starts at `i`, unquoted, and where the next part starts. */
function wordPart(text: string, i: number): [string, number] {
  const c = text[i];
  if (c === "'") return quoted(text, i, "'");
  if (c === "`") {
    const end = backquoteEnd(text, i);
    return [text.slice(i, end + 1), end + 1];
  }
  if (c === '"') return doubleQuoted(text, i);
  if (c === "$" && (text[i + 1] === "(" || text[i + 1] === "{")) {
    const end = closing(text, i + 1);
    return [text.slice(i, end + 1), end + 1];
  }
  if (c === "\\" && ESCAPED.test(text[i + 1] ?? "")) return [text[i + 1], i + 2];
  return [c, i + 1];
}

/** A quoted part up to its closing `quote` (or the text's end): its inside. */
function quoted(text: string, i: number, quote: string): [string, number] {
  const close = text.indexOf(quote, i + 1);
  const end = close < 0 ? text.length : close;
  return [text.slice(i + 1, end), end + 1];
}

/**
 * The index of the backquote closing the one at `open`, or the text's length. A backslash escapes
 * the character after it, as bash reads a backquoted command: `` \` `` inside is a backquote of a
 * command nested in this one, never its close.
 */
export function backquoteEnd(text: string, open: number): number {
  for (let i = open + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "`") return i;
  }
  return text.length;
}

/** A double-quoted part: `\"`, `\\`, `` \` ``, `\$` unescaped; a `$(…)` or backquoted command whole. */
function doubleQuoted(text: string, i: number): [string, number] {
  let out = "";
  let j = i + 1;
  while (j < text.length && text[j] !== '"') {
    if (text[j] === "$" && text[j + 1] === "(") {
      const end = closing(text, j + 1);
      out += text.slice(j, end + 1);
      j = end + 1;
    } else if (text[j] === "`") {
      const end = backquoteEnd(text, j);
      out += text.slice(j, end + 1);
      j = end + 1;
    } else if (text[j] === "\\" && /["\\$`]/.test(text[j + 1] ?? "")) {
      out += text[j + 1];
      j += 2;
    } else out += text[j++];
  }
  return [out, j + 1];
}

/** The index of the bracket closing the `(` or `{` at `open`, or the text's last index. */
export function closing(text: string, open: number): number {
  const [o, c] = text[open] === "(" ? ["(", ")"] : ["{", "}"];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === o) depth++;
    else if (text[i] === c && --depth === 0) return i;
  }
  return text.length - 1;
}
