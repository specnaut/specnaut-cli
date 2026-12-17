// What `specnaut upgrade` does to the project before it re-renders the templates:
// the backend values renamed since the project was scaffolded, then the backlog
// backend switch `--backlog` asks for. Each says what it changed.

import { dim, red, yellow } from "@std/fmt/colors";
import { type BacklogBackend, RemovedHarnessError } from "../../domain/installed_lock.ts";
import { NEW_BACKEND, OLD_BACKEND } from "../../domain/backend_rename.ts";
import { errorText } from "../../domain/terminal_text.ts";
import { renameBackendInProject } from "../../infrastructure/fs_backend_rename.ts";
import { switchBacklogBackend } from "./upgrade_backlog_switch.ts";

type PreStepIntent = { dryRun: boolean; force: boolean; backlog: BacklogBackend | null };

/** Runs both steps; a non-zero return is the exit code, the error already printed. */
export async function runPreSteps(projectDir: string, intent: PreStepIntent): Promise<number> {
  try {
    await renameBackendValues(projectDir, intent.dryRun);
    if (!intent.dryRun && intent.backlog !== null) {
      await switchBacklog(projectDir, intent.backlog, intent.force);
    }
  } catch (err) {
    if (err instanceof RemovedHarnessError) throw err; // main says it, exit 1
    console.error(red(`error: ${errorText(err)}`));
    return 2;
  }
  return 0;
}

async function renameBackendValues(projectDir: string, dryRun: boolean): Promise<void> {
  const files = await renameBackendInProject(projectDir, dryRun);
  if (files.length === 0) return;
  const what = files.map((f) => `${f.path} (${f.keys.join(", ")})`).join(", ");
  const verb = dryRun ? "would rename" : "renamed";
  console.log(dim(`↳ ${verb} backend ${OLD_BACKEND} → ${NEW_BACKEND}: ${what}`));
}

async function switchBacklog(
  projectDir: string,
  backlog: BacklogBackend,
  force: boolean,
): Promise<void> {
  const { switched, from, backups, notes } = await switchBacklogBackend(projectDir, backlog, force);
  if (!switched) {
    console.log(dim(`↳ already using backend: ${backlog} — nothing to switch`));
    return;
  }
  console.log(dim(`↳ switched backlog backend: ${from} → ${backlog}`));
  console.log(dim(`  existing items in the previous backend were NOT migrated automatically.`));
  for (const b of backups) console.log(dim(`  kept a copy at ${b}`));
  for (const note of notes) console.log(yellow(`ℹ ${note}`));
}
