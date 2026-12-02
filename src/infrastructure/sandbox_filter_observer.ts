import { join } from "@std/path";
import type { SandboxPolicy } from "../domain/sandbox.ts";
import { containerArgs, type ContainerRun } from "../domain/sandbox_args.ts";
import {
  type FilterRecord,
  type ProbeCall,
  probeCalls,
  readProbe,
} from "../domain/sandbox_filter_probe.ts";
import { probeElf } from "../domain/sandbox_filter_probe_elf.ts";
import type { FilterArch } from "../domain/sandbox_syscalls.ts";
import { armExitTrap } from "./exit_trap.ts";
import { removalOf, removed, thenRemoved } from "./sandbox_container_removal.ts";
import type { RunEnv } from "./sandbox_engine_env.ts";
import type { ProcessLauncher, ProcessSpec, Started } from "./sandbox_process.ts";
import { untilWallClock } from "./sandbox_wall_clock.ts";

/**
 * What a container run observed of its syscall filter: the filter probe (`probeElf`), run in a
 * container started as the run's is, with the same engine, environment, profile file and
 * arguments, the probe's folder mounted read-only beside the run's and its file the command. What
 * it prints is read by `readProbe`; a probe that could not run, or ran out of time, is recorded
 * unobserved with why, never as a filter in force.
 *
 * The probe's container is named after the run's and removed once it ends. It has no watchdog:
 * its command ends on its own in a moment, unlike a branch's gates.
 */

export type ObservedRun = {
  readonly launcher: ProcessLauncher;
  /** The engine's file, as the run starts it. */
  readonly program: string;
  readonly runEnv: Pick<RunEnv, "env" | "globals">;
  readonly policy: SandboxPolicy;
  readonly run: ContainerRun;
};

export type FilterObserver = (observed: ObservedRun) => Promise<FilterRecord>;

/** The probe's file, in a folder of its own. */
export const PROBE = "filter-probe";
/** How long the probe's container may take, image start included. */
export const PROBE_SECONDS = 60;

/**
 * The observer of a run on an engine of `arch`, its probe given `seconds`. What the probe leaves
 * behind, its container or its folder, goes on the record (`probeLeft`, `probeFolderLeft`), which
 * the handler prints: nothing here writes to the terminal.
 */
export function filterObserver(arch: FilterArch, seconds = PROBE_SECONDS): FilterObserver {
  return async (observed) => {
    const calls = probeCalls(arch);
    let folder: ProbeFolder;
    try {
      folder = await probeFolder(probeElf(arch, calls));
    } catch (err) {
      return couldNotRun(err);
    }
    const record = await probed(folder.dir, calls, seconds, observed).catch(couldNotRun);
    const left = await folderLeft(folder.dir);
    folder.disarm();
    return left === undefined ? record : { ...record, probeFolderLeft: left };
  };
}

const couldNotRun = (err: unknown): FilterRecord => ({
  kind: "unobserved",
  why: `the filter probe could not run: ${messageOf(err)}`,
});

/** The probe in `dir` run as the run's container would be, under its own exit trap. */
async function probed(
  dir: string,
  calls: readonly ProbeCall[],
  seconds: number,
  observed: ObservedRun,
): Promise<FilterRecord> {
  const { launcher } = observed;
  const probe = probeRun(dir, seconds, observed);
  // From here the probe's container may exist: an interrupt removes it, then the probe's folder
  // and the run's container, whose traps were armed earlier (`exit_trap.ts` runs newest first).
  const disarm = armExitTrap(() => launcher.runSync(probe.remove));
  try {
    return await answered(launcher, probe, calls);
  } finally {
    disarm();
  }
}

/**
 * The probe's container, started as the run's is, named after it, the probe's folder mounted
 * beside the run's and its file the command; and its removal.
 */
function probeRun(dir: string, seconds: number, observed: ObservedRun): ProbeRun {
  const { program, runEnv: { env, globals }, policy, run } = observed;
  const name = `${run.name}-filter`;
  const reads = [...policy.reads, dir];
  const args = containerArgs({ ...policy, reads }, { ...run, name }, [join(dir, PROBE)]);
  const spec: ProcessSpec = {
    ...{ cmd: program, args: [...globals, ...args], env },
    ...{ stdout: "captured", stderr: "captured" },
  };
  return { spec, remove: removalOf(run.engine, program, name, env), seconds };
}

/**
 * `undefined` once the probe's folder is gone; else why it could not be removed, which the record
 * carries to the handler rather than a warning printed here.
 */
async function folderLeft(dir: string): Promise<string | undefined> {
  try {
    await Deno.remove(dir, { recursive: true });
    return undefined;
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return undefined;
    return `${dir}: ${messageOf(err)}`;
  }
}

/** The probe's folder, and the disarm of the exit trap that removes it. */
type ProbeFolder = { readonly dir: string; readonly disarm: () => void };

/**
 * A new folder holding the probe, both readable and executable by anyone: the container runs it
 * as `nobody`. Nothing in it is secret. An exit trap removes it from the moment it exists; one
 * that cannot be made whole is removed at once, and what is left of it named in the error.
 */
async function probeFolder(probe: Uint8Array): Promise<ProbeFolder> {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-filter-probe-" });
  const disarm = armExitTrap(() => Deno.removeSync(dir, { recursive: true }));
  try {
    const file = join(dir, PROBE);
    await Deno.writeFile(file, probe, { mode: 0o755 });
    await Deno.chmod(file, 0o755);
    await Deno.chmod(dir, 0o755);
    return { dir, disarm };
  } catch (err) {
    const left = await folderLeft(dir);
    disarm();
    throw left === undefined ? err : new Error(`${messageOf(err)}; ${left}`, { cause: err });
  }
}

/** The probe's launch, the removal of its container, and how long it may take. */
type ProbeRun = { spec: ProcessSpec; remove: ProcessSpec; seconds: number };

/**
 * The record of the probe's run, its container removed once it ends. A container a halt or a
 * removal could not remove is carried on the record, whatever the probe answered.
 */
async function answered(
  launcher: ProcessLauncher,
  { spec, remove, seconds }: ProbeRun,
  calls: readonly ProbeCall[],
): Promise<FilterRecord> {
  let started: Started | undefined;
  const outcome = await thenRemoved(launcher, remove, () => {
    started = launcher.start(spec);
    return untilWallClock(started, seconds, () => removed(launcher, remove));
  });
  const left = outcome.kind === "exited" ? outcome.removalFailed : outcome.haltFailed;
  const record: FilterRecord = outcome.kind === "timed_out" || started === undefined
    ? { kind: "unobserved", why: `the filter probe did not end within ${seconds} s` }
    : await told(calls, started, outcome.code);
  return left === undefined ? record : { ...record, probeLeft: left };
}

/** What a probe that ended with `code` answered, and, when unobserved, what it said of why. */
async function told(calls: readonly ProbeCall[], started: Started, code: number) {
  const record = readProbe(calls, await started.stdout, code);
  const said = (await started.stderr).trim();
  return record.kind === "observed" || said === ""
    ? record
    : { ...record, why: `${record.why}: ${said}` };
}

const messageOf = (err: unknown) => err instanceof Error ? err.message : String(err);
