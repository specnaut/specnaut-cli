import type { BackupReport, FsWriter } from "./ports.ts";
import type { Bundle } from "../domain/template.ts";

/**
 * Write `bundle` over the project, keeping a `*.specnaut.bak` of every file when
 * `all` is set, and otherwise only of the dests in `some`.
 *
 * `FsWriter.writeBundle` backs up all of a bundle or none of it, so the two
 * groups are two writes.
 */
export async function writeBackedUp(
  writer: FsWriter,
  bundle: Bundle,
  projectDir: string,
  backUp: { readonly all: boolean; readonly some: ReadonlySet<string> },
): Promise<Pick<BackupReport, "backups" | "links">> {
  const backups: BackupReport["backups"][number][] = [];
  const links: NonNullable<BackupReport["links"]>[number][] = [];
  for (const backupExisting of [true, false]) {
    const part = Object.fromEntries(
      Object.entries(bundle).filter(([d]) => (backUp.all || backUp.some.has(d)) === backupExisting),
    );
    if (Object.keys(part).length === 0) continue;
    const report = await writer.writeBundle(part, projectDir, { overwrite: true, backupExisting });
    backups.push(...report.backups);
    links.push(...(report.links ?? []));
  }
  return { backups, links };
}
