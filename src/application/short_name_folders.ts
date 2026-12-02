import { namesIn } from "../domain/path_index.ts";
import type { CommitEntry } from "../domain/script_trust.ts";
import { type FolderNames, shortNameFolders } from "../domain/win32_path.ts";
import { indexAt, type Walk } from "./head_targets.ts";

/**
 * The names, with their kinds, HEAD and the base's tip hold in each folder holding a short name of
 * HEAD's `listing`: the facts `foldersHeld` (`win32_path.ts`) judges. It reads, and decides
 * nothing: a folder a commit does not hold is left out of that commit's map.
 */
export async function readFolderNames(
  walk: Walk,
  listing: readonly CommitEntry[],
): Promise<FolderNames> {
  const folders = [...new Set(listing.flatMap((e) => shortNameFolders(e.path)))];
  const at = async (commit: string) => {
    if (folders.length === 0) return new Map();
    const index = await indexAt(walk, commit);
    return new Map(folders.flatMap((f) => {
      const names = namesIn(index, f);
      return names === undefined ? [] : [[f, names] as const];
    }));
  };
  return { head: await at(walk.base.head), tip: await at(walk.base.tip) };
}
