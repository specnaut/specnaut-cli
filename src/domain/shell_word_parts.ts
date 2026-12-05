/**
 * The parts a shell word is made of, read as text: a quoted part, a backquoted command, a `$(…)`
 * or `${…}` kept whole, an escaped character. The splitter (`shell_words.ts`) joins them into
 * words; the readers of a word's commands and paths find where a bracket or a backquote closes.
 */

/** What a backslash escapes outside quotes; else it is kept, as in a Windows path. */
const ESCAPED = /[\s"'\\$`;&|<>()]/;

/**
 * The part of a word that starts at `i`, unquoted, where the next part starts, and whether the
 * part was quoted or escaped: a quoted `2` is no file descriptor, a quoted `(` opens no array.
 */
export function wordPart(text: string, i: number): [string, number, boolean] {
  const c = text[i];
  if (c === "'") return [...quoted(text, i, "'"), true];
  if (c === '"') return [...doubleQuoted(text, i), true];
  if (c === "\\" && ESCAPED.test(text[i + 1] ?? "")) return [text[i + 1], i + 2, true];
  if (c === "`") {
    const end = backquoteEnd(text, i);
    return [text.slice(i, end + 1), end + 1, false];
  }
  if (c === "$" && (text[i + 1] === "(" || text[i + 1] === "{")) {
    const end = closing(text, i + 1);
    return [text.slice(i, end + 1), end + 1, false];
  }
  return [c, i + 1, false];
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
