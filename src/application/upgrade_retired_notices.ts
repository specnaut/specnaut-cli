import type { FsReader } from "./ports.ts";

/**
 * Where the phase docs used to look for extension hooks (`hooks.before_plan`
 * and the like). No release read it in code: the phases did, in prose, and
 * spec 041 removed those blocks. A project that wrote one would otherwise lose
 * its hook with nothing said.
 */
export const RETIRED_EXTENSIONS_PATH = ".specnaut/extensions.yml";

/**
 * Where 9.x recorded the customised shipped skills a merge's instruction check had approved. 10.0
 * shows a changed instruction file at merge and asks instead, so nothing reads it. The project
 * committed it and the lock never recorded it, so upgrade says so and deletes nothing.
 */
export const RETIRED_APPROVALS_PATH = ".specnaut/approved-skills.txt";

/**
 * What upgrade says about project files a retired mechanism used to read. The
 * lock never recorded them, so they are named, never deleted.
 */
export async function retiredConfigNotices(
  reader: FsReader,
  projectDir: string,
): Promise<string[]> {
  const out: string[] = [];
  if ((await reader.readEntry(projectDir, RETIRED_EXTENSIONS_PATH)) !== null) {
    out.push(
      `${RETIRED_EXTENSIONS_PATH} is no longer read — the /task phases dropped their extension ` +
        `hooks. Move each hook into the phase's addendum, .specnaut/addenda/task/<phase>.md`,
    );
  }
  if ((await reader.readEntry(projectDir, RETIRED_APPROVALS_PATH)) !== null) {
    out.push(
      `${RETIRED_APPROVALS_PATH} is no longer read — merge now lists a changed agent ` +
        `instruction file, and asks about it under merge: manual. You can delete it`,
    );
  }
  return out;
}
