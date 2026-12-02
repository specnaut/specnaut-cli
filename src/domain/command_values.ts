import { isPathKey } from "./command_search_path.ts";
import { commandWords, PARSE_LIMIT, type Reading, type Run } from "./command_words.ts";
import { isEnvSurface, semanticsOf, surelySetsPath } from "./env_surfaces.ts";
import { respellsProjectVariable } from "./project_variable.ts";
import { type Carried, noteKey } from "./sourced_files.ts";
import { at, CODEX, type ConfigPlace, HOOKS, MCP, SETTINGS } from "./config_place.ts";

/**
 * The walk of a parsed command source (a JSON or TOML config, a YAML frontmatter): each object's
 * strings are one group of words (`command_words.ts`), and each key `path` of it a value PATH may
 * be set to (`command_search_path.ts`).
 */

/**
 * At most this many objects and lists are walked in one source. Each takes at least a byte of its
 * own, so no source within {@link PARSE_LIMIT} holds more: the cap only stops a walk that would
 * take a value met again (a YAML alias) once per use, and makes that reading not whole.
 */
const MAX_VISITS = PARSE_LIMIT;

/** Every group of words `value` holds: one per object, its own strings together. */
export function valueEntries(value: unknown, read: Reading): string[][] {
  const walk: Walk = { seen: new Set(), visits: 0, entries: [], read };
  walk.entries.push(commandWords(stringsOf(value, walk, []), read));
  return walk.entries;
}

/**
 * The strings of `value` that belong to the object holding it; each object's are one entry. An
 * object or a list met again (a YAML alias is the same value at each use) is read once: walking it
 * at each use would read a chain of aliases in time doubling with its length, and its strings are
 * already read. `under` is the last two keys above `value` (`""` for a list), which say whether a
 * key `path` of it sets the environment's PATH (`surelySetsPath`).
 */
function stringsOf(value: unknown, walk: Walk, under: readonly string[]): string[] {
  if (typeof value === "string") return [value];
  if (!firstVisit(value, walk)) return [];
  if (Array.isArray(value)) return value.flatMap((v) => stringsOf(v, walk, below(under, "")));
  const [strings, code]: string[][] = [[], []];
  const carried: Carried = { unread: false, files: [] };
  const exec = execForm(value);
  for (const [key, v] of Object.entries(value)) {
    noteEntry(key, v, walk, under, carried);
    const own = stringsOf(v, walk, below(under, key));
    strings.push(...own);
    if (!(exec.length > 0 && key === "command") && runs(key, under, walk.read.source)) {
      code.push(...own);
    }
  }
  walk.entries.push(commandWords(strings, walk.read, runOf(value, code, exec)));
  if (carried.unread) walk.read.whole = false;
  carried.files.forEach((file) => walk.read.sourced.add(file));
  return [];
}

/**
 * Notes in `walk` what a key of an object held under `under` says itself: a spelling of the
 * project's variable, a start-up variable an environment sets (`noteKey`), a value PATH may be set
 * to.
 */
function noteEntry(key: string, v: unknown, walk: Walk, under: readonly string[], c: Carried) {
  if (respellsProjectVariable(key)) walk.read.rebindsProject = true;
  if (isEnvSurface(under) && typeof v === "string") noteKey(c, key, v);
  if (isPathKey(key) && typeof v === "string") {
    const [sure, semantics] = [surelySetsPath(key, under), semanticsOf(walk.read.source, under)];
    walk.read.pathValues.push({ value: v, sure, semantics });
  }
}

/** What of an object a harness runs: its `code`, its exec form, its own folder, its `shell`. */
function runOf(value: object, code: string[], exec: string[]): Run {
  const { shell } = value as { shell?: unknown };
  const argv = exec.length > 0 ? [exec] : [];
  const moved = Object.hasOwn(value, "cwd");
  return { code, argv, moved, shell: typeof shell === "string" ? shell : undefined };
}

/**
 * The command an object starts with no shell: its `command` and each string of its `args`, a
 * hook's exec form or an MCP server's; none when it has no `args` list.
 */
function execForm(value: object): string[] {
  const { command, args } = value as Record<string, unknown>;
  if (typeof command !== "string" || !Array.isArray(args)) return [];
  return [command, ...args.filter((a): a is string => typeof a === "string")];
}

/**
 * The keys whose string a harness never runs, each at its place in a config (`config_place.ts`),
 * as walking one config of each kind shows the keys above it: a hook's `matcher` (a pattern), a
 * handler's `type`, `shell`, `statusMessage`, `url` and `args` (run with its `command` alone,
 * `execForm`), a status line's `type`, an MCP server's `type`, `url`, `cwd`, `args` and
 * `description`, and Codex's environment filters. The same key anywhere else is read as run.
 */
const NOT_RUN: readonly (ConfigPlace & { readonly keys: readonly string[] })[] = [
  { source: HOOKS, under: /^[^/]+\/$/, keys: ["matcher"] },
  { source: HOOKS, under: /^hooks\/$/, keys: ["type", "shell", "statusMessage", "url", "args"] },
  { source: SETTINGS, under: /^statusLine$/, keys: ["type"] },
  {
    source: MCP,
    under: /^mcpServers\/[^/]+$/,
    keys: ["type", "url", "cwd", "args", "description"],
  },
  {
    source: CODEX,
    under: /^mcp_servers\/[^/]+$/,
    keys: ["url", "cwd", "args", "env_vars", "description"],
  },
  { source: CODEX, under: /^shell_environment_policy$/, keys: ["include_only", "exclude"] },
];

/**
 * Whether a harness may run the string of `key` in an object held under `under` in `source`: not
 * a key {@link NOT_RUN} holds at that place or a key `path` (a folder), a value of an object that
 * sets the environment (`env_surfaces.ts`) or of a `headers` object, nor a permission rule, which
 * grants a command rather than runs one. A string it never runs is read for its paths as any
 * other, but no rule on code a command runs holds it.
 */
function runs(key: string, under: readonly string[], source: string): boolean {
  if (NOT_RUN.some((row) => row.keys.includes(key) && at(row, source, under))) return false;
  if (isPathKey(key) || isEnvSurface(under)) return false;
  if (/headers$/i.test(under.at(-1) ?? "")) return false;
  return !(under.at(-1) === "permissions" && ["allow", "deny", "ask"].includes(key));
}

/** The last two keys above a value held at `key` of one held under `under`. */
const below = (under: readonly string[], key: string) => [...under, key].slice(-2);

/**
 * A walk of one parsed value: the objects and lists it has met, how many times it entered one,
 * the groups of words it found, and the reading it notes them in.
 */
type Walk = {
  readonly seen: Set<object>;
  visits: number;
  readonly entries: string[][];
  readonly read: Reading;
};

/**
 * Whether `value` is an object or a list the walk has not met: one past {@link MAX_VISITS} is not
 * entered, and the reading is not whole.
 */
function firstVisit(value: unknown, walk: Walk): value is object {
  if (value === null || typeof value !== "object" || walk.seen.has(value)) return false;
  if (++walk.visits > MAX_VISITS) {
    walk.read.whole = false;
    return false;
  }
  walk.seen.add(value);
  return true;
}
