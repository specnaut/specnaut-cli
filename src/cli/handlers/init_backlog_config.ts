import { dim, red } from "@std/fmt/colors";
import type { BacklogBackend } from "../../domain/installed_lock.ts";
import { findBacklogStrategy } from "../../domain/backlog_strategies/registry.ts";
import {
  type ParsedKanbanURL,
  parseKanbanURL,
} from "../../domain/backlog_strategies/kanban_url_parser.ts";
import { promptKanbanURL } from "../backlog_picker.ts";
import { FsBacklogConfigStore } from "../../infrastructure/fs_backlog_config_store.ts";

/**
 * What `init` decides and writes about a remote backlog: the Kanban URL it
 * resolves, and the `.specnaut/backlog-config.yml` stub it leaves for the user
 * to finish, with the repository read off the git remote (`github_remote.ts`).
 */

export async function writeBacklogConfigStub(
  targetDir: string,
  backend: BacklogBackend,
  url: ParsedKanbanURL | null,
  repo: string | null,
): Promise<void> {
  const strategy = findBacklogStrategy(backend);
  const ctx = {
    ...(url !== null ? { url } : {}),
    ...(repo !== null ? { repo } : {}),
  };
  const stub = strategy.initConfigStub(ctx);
  if (stub === null) return; // local: zero-config, nothing to write

  // The store never clobbers an existing config and refuses a path outside the
  // project (cli#574); the messages are only for a stub it actually wrote.
  if (!(await new FsBacklogConfigStore().writeStubIfAbsent(targetDir, stub))) return;
  for (const msg of strategy.initConfigMessages(ctx)) {
    console.log(dim(msg));
  }
}

/**
 * Resolves the parsed Kanban URL for a remote backlog backend.
 *
 *   - `local` always returns `null` — no URL needed.
 *   - Non-local + explicit `intent.backlogUrl` → parse it; on failure,
 *     print an error and return `null` (handler decides whether to
 *     abort or fall through to empty stub).
 *   - Non-local + TTY → prompt interactively (max 3 retries).
 *   - Non-local + non-TTY + no flag → print an actionable error and
 *     return `null` (handler aborts with exit 2).
 */
export function resolveKanbanURL(
  backend: BacklogBackend,
  rawUrlFlag: string | null,
): { ok: true; url: ParsedKanbanURL | null } | { ok: false; reason: string } {
  if (backend === "local") return { ok: true, url: null };
  // Specnaut Project is configured by API endpoint + token (filled into backlog-config.yml
  // post-init), not a Kanban URL — so there's no URL to resolve or prompt for.
  if (backend === "project") return { ok: true, url: null };
  if (rawUrlFlag !== null) {
    const parsed = parseKanbanURL(rawUrlFlag);
    if (parsed === null) {
      return {
        ok: false,
        reason: `--backlog-url "${rawUrlFlag}" is not a recognised project URL ` +
          `(expected https://github.com/orgs/<org>/projects/<N> for github, ` +
          `or https://<host>/<group>/<project> for gitlab)`,
      };
    }
    if (parsed.kind !== backend) {
      return {
        ok: false,
        reason: `--backlog-url is a ${parsed.kind} URL but --backlog is ${backend}`,
      };
    }
    return { ok: true, url: parsed };
  }
  if (Deno.stdin.isTerminal()) {
    const url = promptKanbanURL(backend as "github" | "gitlab", {
      readLine: () => prompt(""),
      log: (s) => console.log(s),
      errLog: (s) => console.error(red(s)),
    });
    return { ok: true, url };
  }
  return {
    ok: false,
    reason: `--backlog ${backend} requires --backlog-url <project-url> in non-interactive mode`,
  };
}
