import { exactFileId } from "./file_id.ts";
import { attempt } from "./fs_attempt.ts";

/** How folders are read: the system's, or a test's that reports what another platform would. */
export type FolderProbe = {
  readonly stat: (path: string) => Deno.FileInfo;
  readonly realPath: (path: string) => string;
  readonly readDir: (path: string) => Iterable<Deno.DirEntry>;
};

export const SYSTEM_FOLDERS: FolderProbe = {
  stat: Deno.statSync,
  realPath: Deno.realPathSync,
  readDir: Deno.readDirSync,
};

/**
 * Whether a path names the folder `top` names. By device and file id where the id is exact, as
 * `-ef` compares, so neither case nor a spelling hides it. An id past 2^53 is not exact: Deno
 * reads Windows' 64-bit file index into a number, which rounds it, and a folder made beside the
 * top would share its id and be judged in the tree (cli#880); such a top is `roundedAs`.
 */
export function sameAs(top: string, fs: FolderProbe): (p: string) => boolean {
  const info = attempt(() => fs.stat(top));
  // No folder there: none is it, and nothing under it is there to be found on a PATH.
  if (info === undefined) return () => false;
  if (!exactFileId(info)) return roundedAs(top, info, fs);
  return (p) => {
    const at = attempt(() => fs.stat(p));
    return at !== undefined && at.dev === info.dev && at.ino === info.ino;
  };
}

/**
 * `sameAs` for a top whose id is rounded: its resolved path names it, case and short names folded
 * and links followed. A second mount or share name for the same folder resolves elsewhere, which
 * the id used to catch; so a folder resolving elsewhere with the top's device and rounded id is
 * ambiguous, and its listing decides: the same names of the same kinds count it as the top. A
 * neighbour the rounding joined to the top differs there, since the top holds `.git`. What cannot
 * be resolved or listed counts in, so git's PATH is refused rather than kept whole.
 */
function roundedAs(top: string, info: Deno.FileInfo, fs: FolderProbe): (p: string) => boolean {
  const real = attempt(() => fs.realPath(top));
  if (real === undefined) return () => true;
  return (p) => {
    const at = attempt(() => fs.stat(p));
    if (at === undefined) return false;
    if (attempt(() => fs.realPath(p)) === real) return true;
    if (at.dev !== info.dev || at.ino !== info.ino) return false;
    const [mine, theirs] = [listing(top, fs), listing(p, fs)];
    return mine === undefined || theirs === undefined || mine === theirs;
  };
}

/** The names in `dir` with their kinds, in one order; undefined when it cannot be listed. */
function listing(dir: string, fs: FolderProbe): string | undefined {
  const kind = (e: Deno.DirEntry) => e.isSymlink ? "l" : e.isDirectory ? "d" : e.isFile ? "f" : "?";
  const entries = attempt(() => [...fs.readDir(dir)]);
  return entries?.map((e) => `${kind(e)}/${e.name}`).sort().join("\0");
}
