import { inScopeRoot, isNestedSurface, NESTED_NAMES, type ScopeRoot } from "./checkout_scope.ts";
import { asciiSkeleton, holdsNonAscii } from "./non_ascii_path.ts";
import { APPROVALS_FILE } from "./skill_approvals.ts";
import { shortExtensions, shortSegments, win32Fold } from "./win32_path.ts";

/**
 * Which paths the instruction class (`instruction_trust.ts`) judges, and how HEAD's listing is
 * read for them. HEAD is listed whole, never through a pathspec: git matches a pathspec by exact
 * case, so `Docs/constitution.md` or `agents.override.md` would land unlisted, yet a case-blind
 * disk gives either to a session that reads the other name. So scope is decided on the path folded
 * to lower case, and a path in scope only when folded is named. A disk may fold beyond ASCII too:
 * a path holding a code point outside it is kept when its ASCII skeleton is in scope
 * (`non_ascii_path.ts`), and named unless the tip holds it as written, never matched to another.
 * Win32's spellings are folded too, and a name shaped like a short name kept (`win32_path.ts`).
 */

/**
 * The instruction files, and every other surface a harness loads from the checkout and acts on:
 * skills, agents and their memory, hooks and the settings that name them, slash commands, rules,
 * output styles, MCP servers, Codex's config, Specnaut's own hooks, and the skill approvals (a
 * branch that writes one is named). `.gitattributes` and `.lfsconfig` too: they decide how git
 * shows and checks out every other file. Each is a root of the checked files (`checkout_scope.ts`
 * holds them all). `.claude/` is not walked whole: a project may keep worktrees or scratch files
 * there.
 */
// deno-fmt-ignore
export const INSTRUCTION_SCOPE: readonly ScopeRoot[] = [
  { dir: ".", deep: false, names: ["AGENTS.md", "CLAUDE.md", ".mcp.json", ".gitattributes", ".lfsconfig"] },
  { dir: ".claude", deep: false, names: ["CLAUDE.md", "settings.json"] },
  { dir: ".claude/skills", deep: true },
  { dir: ".claude/agents", deep: true },
  { dir: ".claude/hooks", deep: true },
  { dir: ".claude/commands", deep: true },
  { dir: ".claude/rules", deep: true },
  { dir: ".claude/output-styles", deep: true },
  { dir: ".codex", deep: true },
  { dir: ".agents", deep: true },
  { dir: ".specnaut/hooks", deep: true },
  { dir: ".specnaut/addenda", deep: true },
  { dir: ".specnaut", deep: false, names: [APPROVALS_FILE.slice(".specnaut/".length)] },
  { dir: "docs", deep: false, names: ["constitution.md"] },
];

/**
 * Overrides a session loads beside the instruction files that a project often keeps as a personal,
 * untracked copy. They are judged from git objects, HEAD's against the tip's, so a copy only the
 * work tree holds stays silent and a committed one counts.
 */
export const COMMITTED_INSTRUCTIONS = [
  "AGENTS.override.md",
  "CLAUDE.local.md",
  ".claude/settings.local.json",
] as const;

/**
 * The extensions a short name of a judged name may carry ({@link shortExtensions}): each folder
 * and name of {@link INSTRUCTION_SCOPE}, of the overrides, and of the nested names.
 */
const SHORT_EXTENSIONS: ReadonlySet<string> = new Set(
  [
    ...INSTRUCTION_SCOPE.flatMap((r) => [...r.dir.split("/"), ...r.names ?? []]),
    ...COMMITTED_INSTRUCTIONS.flatMap((p) => p.split("/")),
    ...NESTED_NAMES,
  ].flatMap(shortExtensions),
);

/**
 * Whether a name of `path` shaped like an 8.3 short name may stand for one this class judges. A
 * folder on the way always may, whatever its extension: it may stand for any folder a judged file
 * sits in (`tools/agent-hooks.d/`). A file may when it has no extension, sits in a folder compared
 * whole, or carries an extension a short name of a judged name carries; `data/RUN~1.LOG` stands
 * for none, so a project that commits such names is not asked about them.
 */
export const shortNameJudged = (path: string): boolean =>
  shortSegments(path).some((s) =>
    !s.leaf || s.ext === "" || inComparedRoot(s.prefix) || SHORT_EXTENSIONS.has(s.ext)
  );

/** The reason a folder holding instruction files gets when HEAD has something else there. */
export const NOT_A_FOLDER = "not a folder at HEAD";

/** The reason a folder on the way to a subfolder project gets when the base's tip has no folder. */
export const NOT_A_FOLDER_ON_BASE = "not a folder on base";

/** Each folder on the way to a root's files: HEAD must hold a folder there, not a link or a file. */
export const FOLDERS: readonly string[] = [
  ...new Set(INSTRUCTION_SCOPE.flatMap((r) => {
    const parts = r.dir === "." ? [] : r.dir.split("/");
    const ways = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
    return r.deep ? ways.slice(0, -1) : ways; // a deep root is itself in scope: judged as an entry
  })),
].map((f) => f.toLowerCase());

/** The overrides, folded: HEAD's listing keeps each in any spelling. */
export const OVERRIDES = COMMITTED_INSTRUCTIONS.map((p) => p.toLowerCase());

/** Whether a root of {@link INSTRUCTION_SCOPE} holds `path`, its letter case aside. */
const inRoots = (path: string) => INSTRUCTION_SCOPE.some((r) => inScopeRoot(r, path.toLowerCase()));

/**
 * Whether `path` is a nested name below the root that no root of the class holds: a harness, or
 * git, reads one in whatever folder it finds it (`isNestedSurface` in `checkout_scope.ts`).
 */
export const isNested = (path: string): boolean => isNestedSurface(path) && !inRoots(path);

/**
 * Whether no root walks `path` though HEAD's listing keeps it: outside every root, not nested, and
 * a short name that may stand for a judged one, or an ASCII name Win32 opens as a judged path
 * (`AGENTS.md.`, `.claude /settings.json`). Such a path is judged at HEAD alone, against the base
 * as written (`instruction_head_split.ts`), and never against the work tree. A name outside ASCII
 * that is not a short name keeps its own reading (`non_ascii_path.ts`).
 */
export function unwalked(path: string): boolean {
  if (inRoots(path) || isNested(path)) return false;
  if (shortNameJudged(path)) return true;
  const folded = win32Fold(path);
  return !holdsNonAscii(path) && foldedInScope(folded) && folded !== path.toLowerCase();
}

/** Whether `path` is listed from a commit's whole tree, outside the roots: nested, or unwalked. */
export const outsideRoots = (path: string): boolean => isNested(path) || unwalked(path);

/** Whether `path` is an instruction path, its letter case aside. */
export const foldedInScope = (path: string): boolean => inRoots(path) || isNested(path);

/** Whether `path` is an instruction path as written: a root's own folder and a listed name. */
export function exactlyInScope(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (isNested(path)) return NESTED_NAMES.includes(name);
  return INSTRUCTION_SCOPE.some((r) =>
    inScopeRoot(r, path) && (r.names === undefined || r.names.includes(name))
  );
}

/**
 * The folders holding nested files (`paths`, at HEAD, the tip or the merge base), each once, as
 * roots the work tree's walk reads for {@link NESTED_NAMES} alone. A file only the work tree
 * holds, in a folder where no commit holds one, is not walked: the landing refuses a tree with an
 * untracked file, and git keeps out only what the project ignores.
 */
export function nestedRoots(paths: readonly string[]): ScopeRoot[] {
  const dirs = new Set(paths.filter(isNested).map((p) => p.slice(0, p.lastIndexOf("/"))));
  return [...dirs].sort().map((dir) => ({ dir, deep: false, names: NESTED_NAMES }));
}

/** A link counts only into a folder this class compares whole: `.specnaut/addenda/`. */
export const inComparedRoot = (path: string): boolean =>
  INSTRUCTION_SCOPE.some((r) => r.deep && inScopeRoot(r, path));

/**
 * Whether HEAD's listing keeps `path`, folded: an instruction path, an override, or a folder; one
 * holding a code point outside ASCII also when its ASCII skeleton is one of them. Every path of
 * HEAD's tree comes through here, so an ASCII one is never normalised: its skeleton is its fold.
 */
export function keptAtHead(path: string): boolean {
  return keptFolded(path) || (holdsNonAscii(path) && keptFolded(asciiSkeleton(path)));
}

function keptFolded(path: string): boolean {
  const folded = win32Fold(path);
  return foldedInScope(folded) || OVERRIDES.includes(folded) || FOLDERS.includes(folded) ||
    shortNameJudged(path);
}
