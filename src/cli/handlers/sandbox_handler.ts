import { red } from "@std/fmt/colors";
import type { ExecOutcome, ExecRequest } from "../../application/sandbox_exec.ts";
import type { RunOutcome } from "../../application/sandbox_ports.ts";
import type { FilterRecord } from "../../domain/sandbox_filter_probe.ts";
import {
  assessBackends,
  type BackendProbe,
  chooseBackend,
  type SandboxedBackend,
} from "../../domain/sandbox.ts";
import {
  CAP_NAMES,
  capsWithout,
  type ReportedCap,
  STOP_LIMIT,
} from "../../domain/sandbox_limits.ts";
import { terminalText } from "../../domain/terminal_text.ts";
import type { SandboxIntent } from "../intent.ts";
import { sandboxHostDeps } from "./sandbox_host_deps.ts";

type SandboxExecIntent = Extract<SandboxIntent, { sub: "exec" }>;

/**
 * `specnaut sandbox`: the one entry through which a branch's code is run. The output contract and
 * the exit codes live here:
 *
 *   probe  one line per backend in selection order, `AVAILABLE <backend>` or
 *          `UNAVAILABLE <backend> <reason>`; under an available one, `UNCAPPED <backend> <cap,...>`
 *          when it runs without a resource cap, and `LIMIT <backend> <what>` when stopping a run
 *          on it cannot reach every process. Then `BACKEND <backend|static>`: the one a run would
 *          use. Exit 0 when a backend is available, 1 when a run would be static.
 *   exec   the command's own exit code, whatever caps it ran without; after a run, its backend's
 *          `UNCAPPED` and `LIMIT` lines on stderr, prefixed `notice: specnaut sandbox exec: `, so
 *          stdout stays the command's. A container run then says what its probe observed of the
 *          syscall filter in force: `SECCOMP container applied <name,...>` (`applied none`,
 *          prefixed `warning:`, when it saw no name applied), and, prefixed
 *          `warning:`, `SECCOMP container dropped <name,...>` for the names the OCI runtime left
 *          out, or `SECCOMP container unobserved <why>` when the probe could not tell; then, as
 *          warnings, `the filter probe's container may be left: <why>` and `the filter probe's
 *          folder may be left: <why>` for what the probe could not remove.
 *          124: the wall clock ran out and the run was stopped; a stop that failed (a container
 *          left behind) is said on a second line.
 *          125: nothing ran (static only, no such export, a layout the policy refuses, a
 *          launcher that could not start, a `--log` whose folder does not resolve, or a run the
 *          checkout's review lock refuses: under it,
 *          a `--log` below the folder `review start` made, the session's own where
 *          `CLAUDE_CODE_SESSION_ID` names it, and only `--toolchain` folders that review
 *          recorded from the base's `gates.yml`). Every 124 and 125
 *          says why on stderr; a scratch volume left after a run is warned of there, and the
 *          command's code stands. The command's own
 *          output is passed through unchanged, or, with `--log <file>`, written to that new file
 *          with every control but tab and line feed dropped, every invisible format character and
 *          line or paragraph separator too (`inert_log.ts`), and cut at `LOG_CAP_BYTES`: a review
 *          briefs the file by path, and reads the result from the exit code alone.
 *
 * Usage errors are the parser's: exit 2 with the help, before anything is probed.
 */
const EXIT = { available: 0, staticOnly: 1, timedOut: 124, notRun: 125 } as const;

export type SandboxDeps = {
  readonly out: (s: string) => void;
  readonly err: (s: string) => void;
  readonly probe: () => Promise<BackendProbe>;
  /** Where a `--log` file would be made (`realLogPath`); `null` if its folder does not resolve. */
  readonly realLog: (path: string) => Promise<string | null>;
  /** Runs the request; its `log` is the resolved path the lock judged. */
  readonly exec: (request: ExecRequest & { readonly log: string | null }) => Promise<ExecOutcome>;
  /** Why the checkout's review lock refuses the run (`execLockRefusal`), or `null`. */
  readonly lockRefusal: (request: SandboxExecIntent) => Promise<string | null>;
};

export async function runSandbox(
  intent: SandboxIntent,
  deps: SandboxDeps = sandboxHostDeps(),
): Promise<number> {
  if (intent.sub === "probe") return probe(deps);
  try {
    const request = await resolvedLog(intent, deps.realLog);
    const locked = await deps.lockRefusal(request);
    if (locked !== null) return notRun(deps, locked);
    return answer(await deps.exec(request), deps);
  } catch (err) {
    return notRun(deps, err instanceof Error ? err.message : String(err));
  }
}

/**
 * The request with its `--log` resolved once, to the one path the lock judges and the run opens:
 * a folder link repointed between the two cannot move the file somewhere the lock did not judge.
 */
async function resolvedLog(
  intent: SandboxExecIntent,
  realLog: SandboxDeps["realLog"],
): Promise<SandboxExecIntent> {
  if (intent.log === null) return intent;
  const log = await realLog(intent.log);
  if (log === null) throw new Error(`--log ${intent.log}: its folder does not resolve`);
  return { ...intent, log };
}

async function probe(deps: SandboxDeps): Promise<number> {
  const found = await deps.probe();
  const lines = assessBackends(found).flatMap((s) =>
    "offered" in s
      ? [`AVAILABLE ${s.kind}`, ...gaps(s.kind, capsWithout(s.offered))]
      : [`UNAVAILABLE ${s.kind} ${terminalText(s.why)}`]
  );
  const chosen = chooseBackend(found).kind;
  deps.out([...lines, `BACKEND ${chosen}`].join("\n"));
  return chosen === "static" ? EXIT.staticOnly : EXIT.available;
}

/**
 * What a run on `backend` goes without, one line each, the same on probe and after exec: the caps
 * it runs without (`UNCAPPED`), then what stopping it cannot reach (`LIMIT`).
 */
function gaps(backend: SandboxedBackend, unenforced: readonly ReportedCap[]): string[] {
  const caps = unenforced.map((cap) => CAP_NAMES[cap]).join(",");
  const limit = STOP_LIMIT[backend];
  return [
    ...(caps === "" ? [] : [`UNCAPPED ${backend} ${caps}`]),
    ...(limit === null ? [] : [`LIMIT ${backend} ${limit}`]),
  ];
}

function answer(outcome: ExecOutcome, deps: SandboxDeps): number {
  if (outcome.kind === "not_run") return notRun(deps, outcome.why);
  for (const line of gaps(outcome.backend, outcome.unenforced)) {
    deps.err(`notice: specnaut sandbox exec: ${line}`);
  }
  const run = outcome.outcome;
  if (run.filter !== undefined) filterLines(run.filter).forEach((line) => deps.err(line));
  if (run.volumeLeft !== undefined) {
    const why = terminalText(run.volumeLeft);
    deps.err(`warning: specnaut sandbox exec: the sandbox's scratch volume may be left: ${why}`);
  }
  return run.kind === "exited" ? exited(run, deps) : timedOut(run, deps);
}

/**
 * What a container run's probe observed of its syscall filter, what held and what was dropped,
 * then what the probe left behind.
 */
function filterLines(record: FilterRecord): string[] {
  const say = (level: string, what: string) => `${level}: specnaut sandbox exec: SECCOMP ${what}`;
  if (record.kind === "unobserved") {
    return [say("warning", `container unobserved ${terminalText(record.why)}`), ...left(record)];
  }
  const { applied, dropped } = record;
  return [
    applied.length === 0
      ? say("warning", "container applied none")
      : say("notice", `container applied ${applied.join(",")}`),
    ...(dropped.length === 0 ? [] : [say("warning", `container dropped ${dropped.join(",")}`)]),
    ...left(record),
  ];
}

/** The probe's container, then its folder, when either could not be removed. */
function left({ probeLeft, probeFolderLeft }: FilterRecord): string[] {
  const say = (what: string, why: string) =>
    `warning: specnaut sandbox exec: the filter probe's ${what} may be left: ${terminalText(why)}`;
  return [
    ...(probeLeft === undefined ? [] : [say("container", probeLeft)]),
    ...(probeFolderLeft === undefined ? [] : [say("folder", probeFolderLeft)]),
  ];
}

/** The command's own code; a container its run left behind is warned of first. */
function exited(run: Extract<RunOutcome, { kind: "exited" }>, deps: SandboxDeps): number {
  if (run.removalFailed !== undefined) {
    const why = terminalText(run.removalFailed);
    deps.err(`warning: specnaut sandbox exec: the sandbox's container may be left: ${why}`);
  }
  return run.code;
}

function timedOut(run: Extract<RunOutcome, { kind: "timed_out" }>, deps: SandboxDeps): number {
  deps.err(red(`error: specnaut sandbox exec: the wall clock ran out after ${run.seconds} s`));
  if (run.haltFailed !== undefined) {
    const why = terminalText(run.haltFailed);
    deps.err(red(`error: specnaut sandbox exec: the run was not stopped cleanly: ${why}`));
  }
  return EXIT.timedOut;
}

function notRun(deps: SandboxDeps, why: string): number {
  deps.err(red(`error: specnaut sandbox exec: not run: ${terminalText(why)}`));
  return EXIT.notRun;
}
