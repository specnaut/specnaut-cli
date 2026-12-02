import { encodeHex } from "@std/encoding/hex";
import {
  type RunnableBackend,
  type RunOutcome,
  SandboxRefused,
  type SandboxRunner,
} from "../application/sandbox_ports.ts";
import type { Engine, SandboxPolicy } from "../domain/sandbox.ts";
import { containerArgs, type ContainerRun } from "../domain/sandbox_args.ts";
import { armExitTrap } from "./exit_trap.ts";
import { removalOf, removed, thenRemoved } from "./sandbox_container_removal.ts";
import { BwrapRunner } from "./sandbox_bwrap_runner.ts";
import { engineRunEnv, type RunEnv } from "./sandbox_engine_env.ts";
import { type FilterObserver, filterObserver } from "./sandbox_filter_observer.ts";
import type { ProcessLauncher, ProcessSpec } from "./sandbox_process.ts";
import { type FilteredPath, gitMissing } from "./git_path.ts";
import { programOnPath } from "./program_on_path.ts";
import { SeatbeltRunner } from "./sandbox_seatbelt_runner.ts";
import { DRAIN_GRACE_SECONDS } from "./sandbox_wall_clock.ts";
import { watched } from "./sandbox_watched.ts";
import { watchdogSpec } from "./sandbox_watchdog.ts";

/**
 * One runner per backend. Each launches exactly what the domain generated for the policy, adds
 * nothing to it, and applies the wall clock, which no backend's own options can. The other caps
 * are applied where `CAP_ENFORCEMENT` puts them in the arguments, and nowhere else: what a
 * backend runs without is `unenforcedCaps`. A run that would outlive us were we killed (a
 * container, `sandbox-exec`) has a watchdog beside it that ends it at the wall clock plus the
 * drain grace.
 */

export type ContainerRunnerOptions = {
  readonly engine: Engine;
  /** The engine's file, as the probe found it. */
  readonly program: string;
  readonly image: string;
  readonly launcher: ProcessLauncher;
  /** The caps the engine drops on this host and its CPUs, as the offered backend carries them. */
  readonly caps: Pick<ContainerRun, "dropped" | "cpus">;
  /** The run's container name; a fresh random one when not given. */
  readonly name?: () => string;
  /** The environment the engine's is read from; ours when not given. */
  readonly hostEnv?: () => Readonly<Record<string, string>>;
  /** What the run observes of its syscall filter first; `runnerFor` hands it the engine's. */
  readonly observe?: FilterObserver;
};

/**
 * The run's container, named so it can be removed when the wall clock runs out or we are stopped.
 * The engine's client, and each removal, start with `engineRunEnv` of ours, read at the run, the
 * client with the options it gives before `run`. What it wrote is released once the run is over,
 * and on an interrupt as `releaseOnExit` says: podman's is left for the watchdog's removal. The
 * client and each removal are started at `program`, the engine's file as the probe found it, so
 * neither the spawn nor the watchdog's shell looks it up again.
 */
export class ContainerRunner implements SandboxRunner {
  constructor(readonly options: ContainerRunnerOptions) {}

  /**
   * The run's engine environment is written first: the arguments name the syscall profile in it.
   * The filter probe runs next, in that environment, and its record goes on the outcome. What was
   * written goes once the run is over, however it ends, a refused run included.
   */
  async run(policy: SandboxPolicy, command: readonly string[]): Promise<RunOutcome> {
    const { engine, program, image, launcher, caps: { dropped, cpus }, observe } = this.options;
    const name = (this.options.name ?? containerName)();
    const runEnv = await engineRunEnv(engine, (this.options.hostEnv ?? ours)());
    const guard = this.#guarded(name, runEnv);
    try {
      const run = { image, name, engine, dropped, cpus, seccomp: runEnv.seccomp };
      const filter = await observe?.({ launcher, program, runEnv, policy, run });
      const args = containerArgs(policy, run, command);
      const outcome = await this.#removed(guard, runEnv, args, policy.limits.wallClockSeconds);
      return filter === undefined ? outcome : { ...outcome, filter };
    } finally {
      guard.disarm();
      runEnv.release();
    }
  }

  /**
   * The run's exit trap, armed from the moment its environment is written, so an interrupt in the
   * filter probe, or before it, still removes what was written: the run's container goes, then
   * the folder, all of it before the client starts (no watchdog reads it yet), and after that as
   * `releaseOnExit` says. The probe's own trap, armed later, runs first.
   */
  #guarded(name: string, runEnv: RunEnv): Guard {
    const { engine, program, launcher } = this.options;
    const remove = removalOf(engine, program, name, runEnv.env);
    let clientStarted = false;
    const disarm = armExitTrap(
      () => launcher.runSync(remove),
      () => clientStarted ? runEnv.releaseOnExit() : runEnv.release(),
    );
    return { remove, disarm, clientStarts: () => void (clientStarted = true) };
  }

  /**
   * A container outlives its client, so it is removed however the run ends: at the wall clock, on
   * an interrupt (`#guarded`), and once the run is over, which covers a client that ended early
   * and a watchdog that never started. A container left is said once, by the run's outcome or its
   * error.
   */
  #removed(guard: Guard, runEnv: RunEnv, args: string[], seconds: number): Promise<RunOutcome> {
    const { program, launcher } = this.options;
    const { env, globals } = runEnv;
    const { remove } = guard;
    return thenRemoved(launcher, remove, () => {
      guard.clientStarts();
      const started = launcher.start({ cmd: program, args: [...globals, ...args], env });
      const halt = () => removed(launcher, remove);
      return watched(launcher, started, seconds, watchdogOf(remove, seconds), halt);
    });
  }
}

/** A run's exit trap: the removal it runs, its disarm, and the word that the client starts. */
type Guard = { remove: ProcessSpec; disarm: () => void; clientStarts: () => void };

const ours = () => Deno.env.toObject();

/** The watchdog of a container's run: it ends with `remove`, in the removal's environment. */
function watchdogOf(remove: ProcessSpec, seconds: number): (pid: number) => ProcessSpec {
  const removal = [remove.cmd, ...remove.args];
  return (pid) => watchdogSpec(pid, seconds + DRAIN_GRACE_SECONDS, removal, remove.env);
}

function containerName(): string {
  return `specnaut-sandbox-${encodeHex(crypto.getRandomValues(new Uint8Array(8)))}`;
}

/**
 * The host facts a runner needs: the architecture its filter is for, the PATH that finds its
 * engine (the probe's), and the user bus (`userBus`) a systemd user scope is reached through.
 * Each program a runner starts by name is found on that PATH here, as the probe found it, and
 * handed to the runner as that file.
 */
export type RunnerHost = {
  readonly arch: string;
  readonly path: FilteredPath;
  readonly bus: Readonly<Record<string, string>>;
};

export function runnerFor(
  backend: RunnableBackend,
  launcher: ProcessLauncher,
  host: RunnerHost,
): SandboxRunner {
  switch (backend.kind) {
    case "container":
      return containerRunner(backend, launcher, host.path);
    case "bwrap": {
      const systemdRun = backend.scope ? programAt("systemd-run", host.path) : null;
      const bwrap = programAt("bwrap", host.path);
      return new BwrapRunner(host.arch, launcher, host.path.kept, bwrap, systemdRun, host.bus);
    }
    case "seatbelt":
      return new SeatbeltRunner(launcher);
  }
}

/**
 * The engine's client and each removal start with ours, PATH the probe's, at the engine's file;
 * the run observes its filter with a probe built for the engine's machine.
 */
function containerRunner(
  backend: Extract<RunnableBackend, { kind: "container" }>,
  launcher: ProcessLauncher,
  path: FilteredPath,
): ContainerRunner {
  const hostEnv = () => ({ ...Deno.env.toObject(), PATH: path.kept });
  const { engine, image } = backend;
  const program = programAt(engine, path);
  const observe = filterObserver(backend.arch);
  return new ContainerRunner({ engine, program, image, launcher, caps: backend, hostEnv, observe });
}

/** The file `name` is on `path`, as the probe found it; one gone since is refused, never guessed. */
function programAt(name: string, path: FilteredPath): string {
  const { program, refused } = programOnPath(name, path);
  const missing = gitMissing(`${name} is no longer on the PATH`, undefined, refused);
  if (program === undefined) throw new SandboxRefused(missing);
  return program;
}
