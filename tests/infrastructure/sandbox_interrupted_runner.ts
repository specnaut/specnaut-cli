import { dirname, join } from "@std/path";
import {
  DenoProcessLauncher,
  type ProcessLauncher,
} from "../../src/infrastructure/sandbox_process.ts";
import {
  type FilterObserver,
  filterObserver,
} from "../../src/infrastructure/sandbox_filter_observer.ts";
import { policyOf } from "../domain/sandbox_fixture.ts";
import { containerRunner } from "./sandbox_runner_fixture.ts";

/**
 * A stand-in for the CLI, for `sandbox_engine_interrupt_test.ts`, which stops it with SIGTERM: a
 * container run on `<engine>`, its file `/opt/engines/<engine>`, whose every launch is made by the
 * fake engine at `<fake>`, handed the file it was meant to start as its first word, under a 60 s
 * wall clock. Not a test file.
 *
 *   <engine> <fake> client   no filter probe: the run is stopped in its client
 *   <engine> <fake> probe    the filter probe runs first: the run is stopped in the probe
 *   <engine> <fake> before   the run is stopped once its environment is written, before the probe
 *                            starts; `<fake>`'s folder gets `handed`, as the engine would write it
 */

const [engine, fake, stage] = Deno.args;
const real = new DenoProcessLauncher();
const launcher: ProcessLauncher = {
  start: (spec) => real.start({ ...spec, cmd: fake, args: [spec.cmd, ...spec.args] }),
  runSync: (spec) => real.runSync({ ...spec, cmd: fake, args: [spec.cmd, ...spec.args] }),
};

/** An observer that says where the run's profile is, then never ends. */
const stalled: FilterObserver = async ({ run }) => {
  await Deno.writeTextFile(join(dirname(fake), "handed"), `seccomp=${run.seccomp}`);
  return await new Promise(() => setTimeout(() => {}, 60_000));
};

const observers: Record<string, FilterObserver | undefined> = {
  client: undefined,
  probe: filterObserver("x86_64"),
  before: stalled,
};
const policy = policyOf("container");
const timed = { ...policy, limits: { ...policy.limits, wallClockSeconds: 60 } };
const runner = containerRunner(launcher, {
  engine: engine as "podman" | "docker",
  program: `/opt/engines/${engine}`,
  name: () => "specnaut-sandbox-i1",
  observe: observers[stage],
});
await runner.run(timed, ["true"]);
