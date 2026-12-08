import { exactFileId } from "./file_id.ts";
import { attempt } from "./fs_attempt.ts";

/** How folders are read: the system's, or a test's that reports what another platform would. */
export type FolderProbe = {
  readonly stat: (path: string) => Deno.FileInfo;
  readonly realPath: (path: string) => string;
};

export const SYSTEM_FOLDERS: FolderProbe = { stat: Deno.statSync, realPath: Deno.realPathSync };

/**
 * Whether a path names the folder `top` names, compared as `-ef` compares, by device and file id,
 * so neither case nor a spelling hides it; by resolved path where the platform gives no exact id.
 * An id past 2^53 is not one: Deno reads Windows' 64-bit file index into a number, which rounds
 * it, and a folder made beside the top would share its id and be judged in the tree (cli#880).
 */
export function sameAs(top: string, fs: FolderProbe): (p: string) => boolean {
  const info = attempt(() => fs.stat(top));
  // No folder there: none is it, and nothing under it is there to be found on a PATH.
  if (info === undefined) return () => false;
  const want = identity(top, info, fs);
  // There, but neither its id nor its path names it: every folder counts as it, so the PATH is
  // refused ("no PATH entry outside the repository") rather than kept whole.
  if (want === undefined) return () => true;
  return (p) => {
    const at = attempt(() => fs.stat(p));
    return at !== undefined && identity(p, at, fs) === want;
  };
}

function identity(p: string, info: Deno.FileInfo, fs: FolderProbe): string | undefined {
  return exactFileId(info) ? `${info.dev}:${info.ino}` : attempt(() => fs.realPath(p));
}
