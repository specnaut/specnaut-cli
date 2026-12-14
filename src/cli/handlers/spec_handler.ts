// `specnaut spec <push|pull> <task>` (spec 020) — sync a task's spec with
// Specnaut Project. `pull` materialises a project spec into the gitignored cache so
// downstream agents read plain files; `push` upserts local cache content back to
// the project. Both are project-backend-only: under the `local` backend they exit
// with a clear message (there is no remote spec to sync). Deps are built
// from FsBacklogConfigStore + defaultCredentialStore(); exit codes below.
//
//   pull  exit 0 (materialised / no-spec) · 1 (usage / local backend / bad api_url) · 5 (project/auth)
//         · 6 (Specnaut Project unreachable; the existing cache was left as it was — it may be stale)
//   push  exit 0 (upserted) · 1 (usage / local backend / bad api_url / nothing to push) · 5 (project/auth)
//
// Constitution § I: stdout/stderr carry only CLI-owned messages + public
// task/step data; a project failure is a status-derived reason, never a backend
// string or internal identifier.

import { dim, green, red, yellow } from "@std/fmt/colors";
import { defaultCredentialStore } from "../../infrastructure/credential_store.ts";
import { FsBacklogConfigStore } from "../../infrastructure/fs_backlog_config_store.ts";
import { isLocalFailure } from "./project_local_failure.ts";
import { bundledCredentialPatterns } from "../../application/credential_patterns.ts";
import { REDIRECT_REFUSED } from "../../domain/project/project_wire.ts";
import { makeSpecSession, type SpecSession } from "../../domain/project/spec_session.ts";
import { SpecApiError } from "../../domain/project/spec_client.ts";
import { ProjectSpecStore } from "../../infrastructure/spec/project_spec_store.ts";
import { SpecCacheWriter } from "../../infrastructure/spec/spec_cache_writer.ts";
import type { SpecCacheStore } from "../../application/ports.ts";
import { FsLockStore } from "../../infrastructure/fs_lock_store.ts";
import type { SpecBackend } from "../../domain/installed_lock.ts";
import type { SpecStep } from "../../domain/spec/spec_step.ts";

/**
 * `spec pull`'s exit when Specnaut Project could not be reached and an existing cache was
 * reused. Distinct from a fresh pull's 0: a push from a stale cache overwrites
 * every tab on Specnaut Project, so a caller must be able to tell the two apart without
 * reading the warning text.
 */
export const PULL_STALE_CACHE = 6;

export type SpecIntent = {
  kind: "spec";
  sub: "push" | "pull";
  task: number | null;
  apiUrl: string | null;
};

/** Injectable IO/deps seam — defaults to real stdio/cwd/lock/cache; tests override. */
export type SpecDeps = {
  out: (s: string) => void;
  err: (s: string) => void;
  projectDir: string;
  /** The project's persisted spec backend (absent lock → "local"). */
  readSpecBackend: () => Promise<SpecBackend>;
  /** Build a project spec session, or null when not linked to Specnaut Project. */
  buildSession: () => Promise<SpecSession | null>;
  cache: SpecCacheStore;
};

function defaultDeps(intent: SpecIntent): SpecDeps {
  const projectDir = Deno.cwd();
  return {
    out: (s) => console.log(s),
    err: (s) => console.error(s),
    projectDir,
    readSpecBackend: async () => {
      const lock = await new FsLockStore().read(projectDir);
      return lock?.specBackend ?? "local";
    },
    buildSession: async () => {
      const config = await new FsBacklogConfigStore().readProjectConfig(projectDir);
      if (!config) return null;
      const apiUrl = intent.apiUrl ?? config.apiUrl;
      if (!apiUrl) return null;
      return makeSpecSession({
        config: { ...config, apiUrl },
        store: defaultCredentialStore(),
        env: (k) => Deno.env.get(k),
        patterns: bundledCredentialPatterns(),
        warn: (msg) => console.error(yellow(`warning: ${msg}`)),
      });
    },
    cache: new SpecCacheWriter(),
  };
}

export async function runSpec(
  intent: SpecIntent,
  deps: SpecDeps = defaultDeps(intent),
): Promise<number> {
  try {
    return await runSpecUnguarded(intent, deps);
  } catch (e) {
    if (!isLocalFailure(e)) throw e;
    deps.err(red(`error: ${e.message}`));
    return 1;
  }
}

async function runSpecUnguarded(intent: SpecIntent, deps: SpecDeps): Promise<number> {
  if (intent.task === null) {
    deps.err(red(`error: \`specnaut spec ${intent.sub}\` requires a task number.`));
    return 1;
  }

  // Backend gate: spec push/pull are project-only verbs (contract § B). Under the
  // local backend there is no remote spec to sync — exit with a clear message.
  const backend = await deps.readSpecBackend();
  if (backend !== "project") {
    deps.err(
      red(
        "error: `spec push`/`spec pull` are commands of the `project` spec backend — this project uses the " +
          "local spec backend (.specnaut/specs/). Nothing to sync.",
      ),
    );
    return 1;
  }

  return intent.sub === "pull"
    ? await runPull(intent.task, deps)
    : await runPush(intent.task, deps);
}

async function runPull(task: number, deps: SpecDeps): Promise<number> {
  const session = await deps.buildSession();
  if (!session) {
    deps.err(
      red("error: project is not linked to Specnaut Project (run `specnaut project login`)."),
    );
    return 5;
  }

  let steps: readonly SpecStep[] | null;
  try {
    steps = await new ProjectSpecStore(session).pull(task);
  } catch (e) {
    return await pullFailed(e, task, deps);
  }

  if (steps === null || steps.length === 0) {
    deps.out(yellow(`no spec for task ${task} on Specnaut Project yet — nothing to materialise.`));
    return 0;
  }

  const written = await deps.cache.write(deps.projectDir, task, steps);
  deps.out(green(`✓ materialised ${written.length} step(s) for task ${task}:`));
  for (const p of written) deps.out(dim(`  ↳ ${p}`));
  return 0;
}

/**
 * A failed pull. Specnaut Project unreachable (FR-008) — a transient reason, nothing else —
 * falls back to an existing cache: exit 6. An answer Specnaut Project gave (401, 403, 409,
 * 422…) is never "unreachable", so it exits 5 with an actionable message, as does
 * a pull with no cache — never a partial or silently-empty spec.
 */
async function pullFailed(e: unknown, task: number, deps: SpecDeps): Promise<number> {
  const transient = e instanceof SpecApiError && e.reason === "transient";
  const cached = transient ? await deps.cache.read(deps.projectDir, task) : null;
  if (!cached || cached.length === 0) {
    deps.err(actionable(e, `pull spec for task ${task}`));
    return 5;
  }
  deps.err(
    yellow(
      `warning: could not reach Specnaut Project (${
        reasonOf(e)
      }); reusing the existing cache for task ${task}.`,
    ),
  );
  deps.out(dim(`↳ ${cached.length} cached step(s) under .specnaut/specs/.cache/${task}/`));
  return PULL_STALE_CACHE;
}

async function runPush(task: number, deps: SpecDeps): Promise<number> {
  const steps = await deps.cache.read(deps.projectDir, task);
  if (steps === null || steps.length === 0) {
    deps.err(
      red(
        `error: no cached spec content for task ${task} to push ` +
          `(run \`specnaut spec pull ${task}\` first, then edit the cached tabs).`,
      ),
    );
    return 1;
  }

  const session = await deps.buildSession();
  if (!session) {
    deps.err(
      red("error: project is not linked to Specnaut Project (run `specnaut project login`)."),
    );
    return 5;
  }

  try {
    await new ProjectSpecStore(session).push(task, steps);
  } catch (e) {
    if (isLocalFailure(e)) throw e;
    deps.err(actionable(e, `push spec for task ${task}`));
    return 5;
  }
  deps.out(green(`✓ pushed ${steps.length} step(s) for task ${task} to Specnaut Project.`));
  return 0;
}

/** The typed status-reason of a project failure (never a backend string — § I). */
function reasonOf(e: unknown): string {
  return e instanceof SpecApiError ? e.reason : "unknown";
}

/** An actionable, § I-safe error message for a project failure. */
function actionable(e: unknown, what: string): string {
  const reason = reasonOf(e);
  if (reason === "forbidden") {
    return red(
      `error: not allowed to ${what} — check this project's Specnaut Project access and retry.`,
    );
  }
  if (reason === "unauthorized") {
    return red(`error: not authenticated to ${what} — run \`specnaut project login\` and retry.`);
  }
  if (reason === "redirected") return red(`error: could not ${what}: ${REDIRECT_REFUSED}.`);
  return red(`error: could not ${what} (${reason}) — check your connection and retry.`);
}
