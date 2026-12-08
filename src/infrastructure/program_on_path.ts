import * as posix from "@std/path/posix";
import * as windows from "@std/path/windows";
import { type Dropped, type FilteredPath, spellingUnsafe } from "./git_path.ts";
import { type Resolved, resolvedProgram } from "./program_resolve.ts";

type Os = typeof Deno.build.os;
type PathApi = Pick<typeof posix, "join" | "extname" | "dirname" | "basename">;

/** Where a program is looked for: the platform, its PATHEXT, and what a hit resolves to there. */
export type LookupHost = {
  readonly os: Os;
  /** Windows' PATHEXT; ours when not given, Windows' own default when we have none. */
  readonly pathext?: string;
  /** What a hit is, given the tree's tops: the real file system's `resolvedProgram` by default. */
  readonly resolve?: (file: string, tops: readonly string[]) => Resolved | undefined;
};

/** The program a lookup found, as the file to start, and the first hit it refused. */
export type Lookup = { readonly program?: string; readonly refused?: Dropped };

/** What Windows appends to a bare name when PATHEXT is not set. */
const DEFAULT_PATHEXT = ".COM;.EXE;.BAT;.CMD";

/**
 * The extensions of a native executable on Windows: the only ones a program started by name may
 * carry, on the name tried and on the file it resolves to. A batch file is started through
 * cmd.exe, which parses its arguments again, and an argument a branch controls (a path of the
 * tree, a ref) could then run a command. Every program the binary starts by name ships as `.exe`.
 */
const NATIVE = [".EXE", ".COM"];

/**
 * The one shape of PATHEXT entry tried: an extension. PATHEXT is the caller's to set, and an entry
 * holding a separator or `..` would make the name a path that leaves the PATH entry searched, past
 * its filter; a trailing `..` is one Windows strips, opening another file than the one checked.
 */
const EXTENSION = /^\.[A-Za-z0-9]+$/;

/**
 * The program `name` names, found on `filtered`'s kept entries alone, in their order, as the file
 * it resolves to: the spawn is handed that file, so it looks nothing up itself (Windows would
 * search the working folder first, which no PATH filter covers), and no link is left for a branch
 * to repoint between the lookup and the start. An entry the spelling rule refuses is never
 * searched. On Windows a name is tried with each PATHEXT extension that is {@link NATIVE}, unless
 * it ends in a PATHEXT extension already, and the file it resolves to must be native too.
 * A file is taken only when its folder is the entry searched, and only as `resolvedProgram` and
 * {@link sameName} allow; a hit refused is skipped, the lookup goes on, and the first refusal is
 * returned for the message (`gitMissing`). A name with a separator is a path already: given back
 * as it is.
 */
export function programOnPath(
  name: string,
  filtered: FilteredPath,
  host: LookupHost = { os: Deno.build.os },
): Lookup {
  const win = host.os === "windows";
  if ((win ? /[\\/]/ : /\//).test(name)) return { program: name };
  const api: PathApi = win ? windows : posix;
  const resolve = host.resolve ?? ((file, tops) => resolvedProgram(file, tops, host.os));
  let refused: Dropped | undefined;
  for (const file of hits(name, filtered.kept, host, api)) {
    const hit = judged(file, resolve(file, filtered.tops), host.os);
    if (hit !== undefined && "file" in hit) return { program: hit.file, refused };
    if (hit !== undefined) refused ??= hit.refused;
  }
  return { refused };
}

/** Each file `name` could be on `path`'s entries, in their order, its folder the entry searched. */
function hits(name: string, path: string, host: LookupHost, api: PathApi): string[] {
  const win = host.os === "windows";
  const names = win ? withExtensions(name, host, api) : [name];
  return path.split(win ? ";" : ":").filter((entry) => spellingUnsafe(entry, host.os) === undefined)
    .flatMap((entry) =>
      names.map((n) => api.join(entry, n)).filter((f) => api.dirname(f) === api.join(entry, "."))
    );
}

/**
 * `resolved`, refused when the file it resolves to has another name than the hit `file`, or, on
 * Windows, is no native executable: the file started is the one judged.
 */
function judged(file: string, resolved: Resolved | undefined, os: Os) {
  if (resolved === undefined || !("file" in resolved)) return resolved;
  const to = `resolves to "${resolved.file}"`;
  if (os === "windows" && !isNative(resolved.file)) {
    return { refused: { entry: file, why: `${to}, which is not a native executable` } };
  }
  if (sameName(file, resolved.file, os)) return resolved;
  return { refused: { entry: file, why: `${to}, a program of another name` } };
}

const native = (ext: string) => NATIVE.includes(ext.toUpperCase());
const isNative = (file: string) => native(windows.extname(file));

/**
 * Whether `resolved` is the program the hit `file` names: its name equal, the extension aside and
 * case ignored on Windows. A link to a shell, or to a program that picks what it does from the
 * name it was started by, would otherwise run something else than the program asked for.
 */
function sameName(file: string, resolved: string, os: Os): boolean {
  if (os !== "windows") return posix.basename(resolved) === posix.basename(file);
  const stem = (f: string) => {
    const n = windows.basename(f);
    return n.slice(0, n.length - windows.extname(n).length).toUpperCase();
  };
  return stem(resolved) === stem(file);
}

/**
 * `name` alone when it ends in an extension PATHEXT lists (none when that one is not native), else
 * `name` with each PATHEXT extension that is native.
 */
function withExtensions(name: string, host: LookupHost, api: PathApi): string[] {
  const pathext = host.pathext ?? Deno.env.get("PATHEXT");
  const exts = (pathext ?? DEFAULT_PATHEXT).split(";").filter((e) => EXTENSION.test(e));
  const ext = api.extname(name).toUpperCase();
  if (ext !== "" && exts.some((e) => e.toUpperCase() === ext)) return isNative(name) ? [name] : [];
  return exts.filter(native).map((e) => name + e);
}
