import type { Bundle, TemplateFile } from "../domain/template.ts";
import type { InstalledLock } from "../domain/installed_lock.ts";
import { sha256Hex } from "../domain/sha256.ts";
import {
  type SupersedeContext,
  type SupersededEdits,
  supersededVerbEdits,
} from "./superseded_verb_rows.ts";

/**
 * Every file planned as unedited although its hash moved: a router whose only edit is a verb row
 * the bundle now ships (cli#803), and a copy whose only difference is CRLF line ends (cli#878).
 */
export async function editsPlannedUnedited(
  ctx: SupersedeContext,
  bundle: Bundle,
  lock: InstalledLock,
  diskShas: ReadonlyMap<string, string>,
): Promise<SupersededEdits> {
  const verbs = await supersededVerbEdits(ctx, bundle, lock, diskShas);
  const crlf = await lineEndingOnlyEdits(ctx, bundle, lock, diskShas);
  return { ...verbs, dests: new Set([...verbs.dests, ...crlf]) };
}

/**
 * The files Specnaut wrote whose only difference from the lock is CRLF line ends (cli#878).
 *
 * A checkout under `core.autocrlf=true` (Git for Windows' default) writes every text file no
 * `.gitattributes` covers with CRLF. Each such copy hashes apart from its lock entry, so upgrade
 * read it as the user's own edit and kept it, and a hook folder a CRLF checkout broke stayed broken
 * however often upgrade ran. With each CRLF read back as LF the copy hashes to its lock entry: it
 * is the file Specnaut wrote, so it is planned as unedited and rewritten from the bundle. A copy
 * with any other change still differs and is still kept.
 *
 * Whole files only: a merge block, a JSON merge, a managed section and a link are compared on
 * something other than the file's text.
 */
export async function lineEndingOnlyEdits(
  ctx: SupersedeContext,
  bundle: Bundle,
  lock: InstalledLock,
  diskShas: ReadonlyMap<string, string>,
): Promise<ReadonlySet<string>> {
  const dests = new Set<string>();
  for (const [dest, file] of Object.entries(bundle)) {
    const lockSha = lock.entries.get(dest)?.sha256;
    const diskSha = diskShas.get(dest);
    if (lockSha === undefined || diskSha === undefined || diskSha === lockSha) continue;
    if (!wholeFile(file) || ctx.isDeclaredPreserved(dest)) continue;
    const disk = await ctx.reader.readText(ctx.projectDir, dest);
    if (disk === null || !disk.includes("\r\n")) continue;
    if (await sha256Hex(disk.replaceAll("\r\n", "\n")) === lockSha) dests.add(dest);
  }
  return dests;
}

/** A file whose lock hash is of its whole text. */
function wholeFile(file: TemplateFile): boolean {
  return file.mergeBlock === undefined && file.mergeJson === undefined &&
    file.managedSection === undefined && file.symlinkTo === undefined;
}
