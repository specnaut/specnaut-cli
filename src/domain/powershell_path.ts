import {
  computedItemPath,
  encodedCommand,
  EVERY_PS_PATH,
  PS_PATH,
  PS_UNREAD_FORMS,
} from "./powershell_forms.ts";
import { psReadings, type PsText, quotedSpans, QUOTES } from "./powershell_text.ts";
import { readableValue, valueItems } from "./powershell_value.ts";

/**
 * How PowerShell sets PATH, read as text, never run: `$env:Path` or `${env:Path}` assigned a value,
 * whose words `pathAssignments` (`command_search_path.ts`) reads, and the ways of setting it that
 * reading cannot give whole. A static reader cannot run a cmdlet, so a value built by one is
 * named as not read whole rather than guessed at: a guessed folder describes a PATH other than the
 * one the command runs with.
 */

/** A word naming PowerShell's PATH, and what a glued `=` or `+=` sets it to. */
export const PS_PATH_WORD = new RegExp(`^${PS_PATH}(?:\\+?=(.*))?$`, "is");
/** `value` with each PowerShell PATH in it read as `$PATH`, the PATH in effect. */
export const psPathAsShell = (value: string): string => value.replace(EVERY_PS_PATH, "$$PATH");

/**
 * Whether `text` sets PATH, or may, in a way `pathAssignments` reads no value from: a form of
 * `powershell_forms.ts` (the `env:` drive, a provider, a new drive, an assignment of another shape,
 * code or a member built at run time, a write the next session inherits), searched in the text as
 * written and as PowerShell reads it (`powershell_text.ts`), each `#` inside a token read both
 * ways; or a PATH, or its assignment, that only the text as read spells (``${env:Pat`h}``,
 * `$env:Path <#…#>=`). Every assignment the reading finds is so either read from the text as
 * written, where it is spelled the same at the same place, or leaves its source unread.
 */
export function setsPathUnread(text: string): boolean {
  if (unreadForm(text)) return true;
  return psReadings(text).some((read) => unreadForm(read.text) || spelledOnlyAsRead(read));
}

const unreadForm = (text: string): boolean =>
  PS_UNREAD_FORMS.some(([, pattern]) => pattern.test(text)) || encodedCommand(text) ||
  computedItemPath(text);

/** PowerShell's PATH assigned, `=` or `+=`, glued or not. */
const PS_PATH_SET = new RegExp(`${PS_PATH}\\s*\\+?=`, "gi");

/**
 * Whether the characters of `t` from `start` to `end` are as written: each copied from the text,
 * one after another, none an escape stands for and none joined across a comment or a line's end.
 */
export function writtenAs(t: PsText, start: number, end: number): boolean {
  if (start >= end) return true;
  if (t.from[start] < 0) return false;
  for (let k = start + 1; k < end; k++) if (t.from[k] !== t.from[start] + k - start) return false;
  return true;
}

/** Whether a PATH or its assignment in `read` is not as written at the same place. */
function spelledOnlyAsRead(read: PsText): boolean {
  return [EVERY_PS_PATH, PS_PATH_SET].some((spelling) =>
    [...read.text.matchAll(spelling)].some((m) => !writtenAs(read, m.index, m.index + m[0].length))
  );
}

/**
 * Whether a command string assigns PowerShell's PATH a value no reading of its words gives whole
 * (`readableValue`); its source is then not read whole. The string is searched, not its words: the
 * split into words takes off the quotes and the brackets that say how the value is built. The value
 * ends at `;`, a comment's `#` or a line's end outside quotes; a `|` or an `&` before it is in the
 * value, which a pipeline or a call builds. `+=` is read as `$env:Path +`. A value with no item is
 * not read whole: PowerShell reads it on the next line (`$env:Path =⏎…`).
 */
export const buildsPathUnread = (text: string): boolean => readPathValues(text).unread;

/**
 * What the reading of `buildsPathUnread` read in `text`: whether a value is not read whole, and the
 * text of each assignment it read, from its `$env:Path` to its value's end. An assignment inside a
 * quoted string is code a command nested in it runs (`pwsh -c "$env:Path = …"`): its value ends
 * with that string, and goes on, not read whole, when an argument follows that string, which the
 * shell running the command joins to it (`pwsh -c '$env:Path = "x;"' '+(gi y)'`).
 */
function readPathValues(text: string): { unread: boolean; read: string[] } {
  const spans = text.includes("$") ? quotedSpans(text) : [];
  const read: string[] = [];
  for (const set of text.matchAll(PS_PATH_SET)) {
    const span = spans.find(([open, close]) => open < set.index && set.index < close);
    const bound = span ? contentEnd(text, span[1]) : text.length;
    const [items, end] = valueItems(text.slice(0, bound), set.index + set[0].length);
    const appended = set[0].endsWith("+=") ? ["$env:Path", "+"] : [];
    const goesOn = span !== undefined && end === bound &&
      !/^[^\S\r\n]*(?:$|[;|&\r\n)}#])/.test(text.slice(span[1]));
    if (goesOn || items.length === 0 || !readableValue([...appended, ...items])) {
      return { unread: true, read };
    }
    read.push(text.slice(set.index, end));
  }
  return { unread: false, read };
}

const QUOTE = new RegExp(`[${QUOTES}]`);

/** Where the content of a quoted string ending at `close` ends: before its closing quote. */
function contentEnd(text: string, close: number): number {
  const quote = (at: number) => QUOTE.test(text[at] ?? "");
  if (text[close - 1] === "@" && quote(close - 2)) return close - 2;
  return quote(close - 1) ? close - 1 : close;
}

/**
 * Whether a word a shell splits a command into assigns PowerShell's PATH a value no reading gives
 * whole (`buildsPathUnread`). Every such word is read so, but one whose every assignment, from its
 * `$env:Path` to its value's end, is exactly one the strings' own reading read (`readPathValues`):
 * the split takes off the quotes such a value is read by (`$env:Path+=';x'` is `$env:Path+=;x`). The
 * same text elsewhere in the strings, which their reading may end sooner, exempts nothing. Past
 * {@link MAX_SETTING_WORDS} such words the reading is not whole.
 */
export function joinedPathUnread(strings: readonly string[], words: readonly string[]): boolean {
  const setting = [...new Set(words.filter((w) => w.match(PS_PATH_SET) !== null))];
  if (setting.length > MAX_SETTING_WORDS) return true;
  if (setting.length === 0) return false;
  const read = new Set(strings.flatMap((s) => readPathValues(s).read));
  const written = (word: string, at: number, from: number) =>
    read.has(word.slice(at, valueItems(word, from)[1]));
  return setting.some((word) =>
    [...word.matchAll(PS_PATH_SET)].some((m) => !written(word, m.index, m.index + m[0].length)) &&
    buildsPathUnread(word)
  );
}

const MAX_SETTING_WORDS = 256;
