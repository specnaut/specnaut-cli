import { join } from "@std/path";
import { SandboxRefused } from "../../src/application/sandbox_ports.ts";
import type { SandboxPolicy } from "../../src/domain/sandbox.ts";
import type {
  ProcessLauncher,
  ProcessSpec,
  Started,
} from "../../src/infrastructure/sandbox_process.ts";
import {
  ContainerRunner,
  type ContainerRunnerOptions,
} from "../../src/infrastructure/sandbox_runners.ts";
import type { ScratchVolumes } from "../../src/infrastructure/sandbox_scratch_volume.ts";
import { programOnPath } from "../../src/infrastructure/program_on_path.ts";
import { policyOf } from "../domain/sandbox_fixture.ts";
import { plantGit } from "../helpers/planted_git.ts";

/** What the runner tests share: a launcher that records what it is asked to start. */

/** A macOS policy holds POSIX paths only: a Windows temp folder is refused by the profile. */
export const POSIX = Deno.build.os !== "windows";
export const COMMAND = ["deno", "task", "test"];
export const IMAGE = `acme/dev@sha256:${"c".repeat(64)}`;

/** A program's file as the probe found it, for a runner given its path: what it must start. */
export const BWRAP = "/opt/sandbox/bin/bwrap";
export const SYSTEMD_RUN = "/opt/sandbox/bin/systemd-run";

/**
 * A folder holding a stand-in of each program `names` names, for `runnerFor` to find with it as
 * the PATH (`path`, kept outside a tree that is not there); `at` is the file a name is found as
 * there. Nothing is run: the launcher is a fake.
 */
export async function plantedPrograms(names: readonly string[]) {
  const dir = await Deno.realPath(await Deno.makeTempDir({ prefix: "specnaut-programs-" }));
  for (const name of names) await plantGit(dir, join(dir, "fired"), name);
  const path = { kept: dir, dropped: undefined, top: join(dir, "no-tree") };
  const at = (name: string) => programOnPath(name, path).program ?? `${name} was not planted`;
  return { dir, path, at, [Symbol.asyncDispose]: () => Deno.remove(dir, { recursive: true }) };
}

export type Launch = { spec: ProcessSpec; pid: number; stopped: number; released: number };

/**
 * A launcher that records each launch. The first exits with `code`, or never when `null` (until
 * stopped); every later one (a watchdog, a removal) exits at once with 0.
 */
export function fakeLauncher(code: number | null = 0) {
  const launches: Launch[] = [];
  const synced: ProcessSpec[] = [];
  const launcher: ProcessLauncher = {
    start(spec): Started {
      const launch: Launch = { spec, pid: 4001 + launches.length, stopped: 0, released: 0 };
      launches.push(launch);
      let exit: (code: number) => void = () => {};
      const exited = new Promise<number>((ok) => (exit = ok));
      if (code !== null || launches.length > 1) exit(launches.length > 1 ? 0 : code ?? 0);
      const stop = () => {
        launch.stopped++;
        exit(137);
      };
      const release = () => launch.released++;
      const none = Promise.resolve("");
      return { pid: launch.pid, ended: exited, exited, stdout: none, stderr: none, stop, release };
    },
    runSync(spec) {
      synced.push(spec);
      return 0;
    },
  };
  return { launcher, launches, synced };
}

export const withWallClock = (policy: SandboxPolicy, seconds: number): SandboxPolicy => ({
  ...policy,
  limits: { ...policy.limits, wallClockSeconds: seconds },
});

/** A macOS policy whose writable folders sit in a real, empty scratch folder. */
export function seatbeltPolicy(scratch: string): SandboxPolicy {
  const real = Deno.realPathSync(scratch);
  const base = policyOf("seatbelt");
  return { ...base, scratch: real, writes: [join(real, "home"), join(real, "tmp")] };
}

/** The removal a {@link fakeVolumes} volume gives the run's watchdog, and its environment. */
export const VOLUME_REMOVAL = ["/bin/echo", "volume-removal"];
export const VOLUME_ENV = { PATH: "/opt/volume/bin" };

/**
 * Scratch volumes that record `attach <mount> <bytes>` and `detach <mount>` in `events`, and mount
 * nothing; `refusal` makes every attach refuse with it, `stuck` every detach fail with it.
 */
export function fakeVolumes(
  events: string[] = [],
  refusal?: string,
  stuck?: string,
): ScratchVolumes {
  return {
    attach(mount, bytes) {
      events.push(`attach ${mount} ${bytes}`);
      if (refusal !== undefined) return Promise.reject(new SandboxRefused(refusal));
      const detach = () => {
        events.push(`detach ${mount}`);
        return stuck === undefined ? Promise.resolve() : Promise.reject(new Error(stuck));
      };
      return Promise.resolve({ removal: VOLUME_REMOVAL, removalEnv: VOLUME_ENV, detach });
    },
  };
}

/** A container run's engine caps on a host that can apply every one and did not say its CPUs. */
export const NO_DROPS = { dropped: [], cpus: null } as const;

/**
 * The one way a test builds a `ContainerRunner`: docker at its file, {@link IMAGE}, no caps
 * dropped, `overrides` on top; the engine's file follows the engine unless given.
 */
export function containerRunner(
  launcher: ProcessLauncher,
  overrides: Partial<Omit<ContainerRunnerOptions, "launcher">> = {},
): ContainerRunner {
  const engine = overrides.engine ?? "docker";
  const defaults = { engine, program: `/opt/engines/${engine}`, image: IMAGE, caps: NO_DROPS };
  return new ContainerRunner({ ...defaults, ...overrides, launcher });
}

/**
 * A test that runs a `ContainerRunner`. No container is run on Windows (the backend probe offers
 * none there), and a run's syscall profile is written to the temporary folder, a Windows path no
 * container argument accepts: there the test is skipped, not failed. The skip holds only while no
 * container runs on Windows; the work that adds one removes it.
 */
export function containerTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({ name, ignore: !POSIX, fn });
}
