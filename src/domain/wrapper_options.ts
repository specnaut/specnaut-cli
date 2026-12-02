/**
 * How a wrapper reads one of its options, as getopt and GNU's long options do, never run: a short
 * cluster letter by letter (`-iv`, `-0IX`), a value glued or in the next word, a long option by
 * its full name or a unique prefix (`--ignore-env`), with `=` or not. Each letter or long name it
 * reads is handed back with its value, so its effect holds in every spelling of it. An option the
 * wrapper's row does not hold is unknown: its effect and its length are not guessed.
 */

/** What an option does beside running the program: see {@link Wrapper}. */
export type Effect = "clears" | "unsets" | "searched" | "replaced" | "code";

/**
 * A program that runs a program it is handed, as its options say: the letters that take no value
 * and those that take one, its long flags and long options with a value, the options whose value
 * is only glued and has a default (`-i`, `--replace`), the operands before the program
 * (`timeout`'s duration), the letters with which it runs none (`command -v`), whether it feeds its
 * input to the program (`xargs`), and the effect of each letter or long name: it clears the
 * environment, unsets a variable, names the folders the program is searched in, the text it
 * replaces in the program, or code it hands a shell. `?` is what an unknown option may do.
 */
export type Wrapper = {
  readonly flags: string;
  readonly values: string;
  readonly longs?: readonly string[];
  readonly longValues?: readonly string[];
  readonly optional?: Readonly<Record<string, string>>;
  readonly operands?: number;
  readonly none?: string;
  readonly feeds?: true;
  readonly effects?: Readonly<Record<string, Effect>>;
};

/**
 * One option read: how many words it takes (both 1 and 2 when unknown), each letter or long name
 * read with its value, whether it was unknown, and whether the wrapper then runs no program.
 */
export type Read = {
  readonly steps: number[];
  readonly noted: [key: string, value?: string][];
  readonly unknown?: true;
  readonly none?: true;
};

const unknown = (noted: Read["noted"]): Read => ({ steps: [1, 2], noted, unknown: true });

/** The option `word` (with `next` after it) of `w`: a long one, or a cluster of letters. */
export const readOption = (word: string, next: string | undefined, w: Wrapper): Read =>
  word.startsWith("--") ? longOption(word, next, w) : shortOption(word, next, w);

function shortOption(word: string, next: string | undefined, w: Wrapper): Read {
  const noted: Read["noted"] = [];
  for (let i = 1; i < word.length; i++) {
    const [c, rest] = [word[i], word.slice(i + 1)];
    if (w.none?.includes(c)) return { steps: [], noted, none: true };
    if (w.flags.includes(c)) noted.push([c]);
    else if (w.optional !== undefined && Object.hasOwn(w.optional, c)) {
      return { steps: [1], noted: [...noted, [c, rest || w.optional[c]]] };
    } else if (w.values.includes(c)) {
      return rest !== ""
        ? { steps: [1], noted: [...noted, [c, rest]] }
        : { steps: [2], noted: [...noted, [c, next]] };
    } else return unknown(noted);
  }
  return { steps: [1], noted };
}

function longOption(word: string, next: string | undefined, w: Wrapper): Read {
  const eq = word.indexOf("=");
  const [given, glued] = eq < 0
    ? [word.slice(2), undefined]
    : [word.slice(2, eq), word.slice(eq + 1)];
  const optional = w.optional ?? {};
  const names = [...(w.longs ?? []), ...(w.longValues ?? []), ...Object.keys(optional)];
  const matches = names.includes(given) ? [given] : names.filter((n) => n.startsWith(given));
  if (given === "" || matches.length !== 1) return unknown([]);
  const name = matches[0];
  if (Object.hasOwn(optional, name)) {
    return { steps: [1], noted: [[name, glued ?? optional[name]]] };
  }
  if (!w.longValues?.includes(name)) return { steps: [1], noted: [[name]] };
  return glued !== undefined ? { steps: [1], noted: [[name, glued]] } : {
    steps: [2],
    noted: [[name, next]],
  };
}
