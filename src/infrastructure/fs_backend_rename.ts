import { join } from "@std/path";
import { assertInsideProject, resolveProjectRoot } from "./fs_containment.ts";
import {
  CONFIG_BACKEND_KEYS,
  LOCK_BACKEND_KEYS,
  rewriteBackendValues,
} from "../domain/backend_rename.ts";

/** One file `specnaut upgrade` rewrote (or would), and the keys that moved. */
export type RenamedBackendFile = { readonly path: string; readonly keys: ReadonlyArray<string> };

const FILES: ReadonlyArray<{ path: string; keys: ReadonlyArray<string> }> = [
  { path: ".specnaut/backlog-config.yml", keys: CONFIG_BACKEND_KEYS },
  { path: ".specnaut/installed.lock", keys: LOCK_BACKEND_KEYS },
];

/**
 * Rewrites the pre-rename backend value (`cloud`) to `project` in the project's
 * backlog-config and lock, every other byte kept. Returns what it rewrote, or
 * would under `dryRun`, so the caller can say it. A file that is absent is
 * skipped; any other read error propagates.
 */
export async function renameBackendInProject(
  projectDir: string,
  dryRun: boolean,
): Promise<RenamedBackendFile[]> {
  const done: RenamedBackendFile[] = [];
  for (const file of FILES) {
    const abs = join(projectDir, file.path);
    let text: string;
    try {
      text = await Deno.readTextFile(abs);
    } catch (err) {
      if (err instanceof Deno.errors.NotFound) continue;
      throw err;
    }
    const out = rewriteBackendValues(text, file.keys);
    if (out.keys.length === 0) continue;
    if (!dryRun) await replaceWhole(projectDir, abs, out.text);
    done.push({ path: file.path, keys: out.keys });
  }
  return done;
}

/**
 * Writes `text` to a temp file beside `path`, then renames it over `path`, as
 * the credential file is written: an interrupted run leaves the old file or
 * the new one, never a half-written lock every later command would refuse.
 * It checks the target is inside the project first, as every project write does.
 */
async function replaceWhole(projectDir: string, path: string, text: string): Promise<void> {
  await assertInsideProject(await resolveProjectRoot(projectDir), path);
  const tmp = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await Deno.writeTextFile(tmp, text, { createNew: true });
    await Deno.rename(tmp, path);
  } catch (err) {
    // Nothing to clean when the write never created it; anything else is said.
    await Deno.remove(tmp).catch((cleanup) => {
      if (!(cleanup instanceof Deno.errors.NotFound)) {
        console.warn(`warning: could not remove ${tmp}: ${cleanup}`);
      }
    });
    throw err;
  }
}
