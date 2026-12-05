import type { PathValue } from "./command_search_path.ts";
import { arrayName } from "./shell_words.ts";

/**
 * What an array assigned to `path` puts on PATH: zsh ties the array `path` to PATH, so
 * `path=(tools $path)`, `path+=(bin)` and the same behind `typeset -a`, `declare`, `local` or
 * `export` put each item's folder there. The items are added to every other value the source sets
 * PATH to, never put in its place: the reading cannot know the shell, and in bash the array is not
 * PATH. The splitter says where an array starts and ends (`arrayName`, `shell_words.ts`).
 */

/** The PATH in effect, as an item names it: its folders are no new ones. */
const IN_EFFECT = /^\$(?:path|PATH|\{path\}|\{PATH\})$/;
/**
 * What makes an item no constant folder: an expansion, a command, the home, a pattern, a brace
 * list, and zsh's `=name`, which expands to the path of the program `name`.
 */
const NOT_CONSTANT = /[$`~*?[\]{}^#]|^=/;

/**
 * The values the arrays among one command's words, assigned to a name `isPath` accepts, put on
 * PATH, each surely set. An item that is no constant folder, or an array that never closes, leaves
 * `read` not whole: what it puts on PATH cannot be known.
 */
export function pathArrays(
  words: readonly string[],
  isPath: (name: string) => boolean,
  read: { whole: boolean },
): PathValue[] {
  return words.flatMap((word, at) => {
    const name = arrayName(word);
    if (name === undefined || !isPath(name)) return [];
    const { items, closed } = arrayAt(words, at);
    const added = items.filter((item) => !IN_EFFECT.test(item));
    if (!closed || added.some((item) => NOT_CONSTANT.test(item))) read.whole = false;
    return added.filter((item) => !NOT_CONSTANT.test(item))
      .map((value) => ({ value, sure: true, semantics: "shell" as const }));
  });
}

/**
 * The items of the array opened at `words[at]`: the words up to the last `)` before the next array
 * opens. A quoted `)` is a word `)` too, so taking the last one reads every item, and a word too
 * many only puts one more folder on PATH. No `)` there: the array never closes.
 */
function arrayAt(words: readonly string[], at: number): { items: string[]; closed: boolean } {
  const next = words.findIndex((word, i) => i > at && arrayName(word) !== undefined);
  const end = next < 0 ? words.length : next;
  const close = words.lastIndexOf(")", end - 1);
  return close > at
    ? { items: words.slice(at + 1, close), closed: true }
    : { items: words.slice(at + 1, end), closed: false };
}
