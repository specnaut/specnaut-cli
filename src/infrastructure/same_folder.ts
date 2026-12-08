import { exactFileId } from "./file_id.ts";
import { attempt } from "./fs_attempt.ts";

/** How a folder is stat-ed: the system's, or a test's that reports what another platform would. */
export type Stat = (path: string) => Deno.FileInfo;

/**
 * Whether a path names the folder `top` names, compared as `-ef` compares, by device and file id,
 * so neither case nor a spelling hides it; by resolved path where the platform gives no exact id.
 * An id past 2^53 is not one: Deno reads Windows' 64-bit file index into a number, which rounds
 * it, and a folder made beside the top would share its id and be judged in the tree (cli#880).
 */
export function sameAs(top: string, stat: Stat): (p: string) => boolean {
  const want = identity(top, stat);
  return (p) => want !== undefined && identity(p, stat) === want;
}

function identity(p: string, stat: Stat): string | undefined {
  const info = attempt(() => stat(p));
  if (info === undefined) return undefined;
  return exactFileId(info) ? `${info.dev}:${info.ino}` : attempt(() => Deno.realPathSync(p));
}
