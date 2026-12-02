import { assertEquals } from "@std/assert";
import { dirname, join } from "@std/path";
import type { FilterRecord } from "../../src/domain/sandbox_filter_probe.ts";
import { podmanGlobals, SECCOMP } from "../../src/infrastructure/sandbox_engine_env.ts";
import type { ObservedRun } from "../../src/infrastructure/sandbox_filter_observer.ts";
import { policyOf } from "../domain/sandbox_fixture.ts";
import {
  COMMAND,
  containerRunner,
  containerTest,
  fakeLauncher,
  IMAGE,
} from "./sandbox_runner_fixture.ts";

/**
 * A container run observes its syscall filter before the command runs, in the run's own engine
 * environment and with the run's own profile file, and carries the record on its outcome.
 */

const PODMAN = "/opt/engines/podman";
const RECORD: FilterRecord = { kind: "observed", applied: ["mount"], dropped: ["open_tree_attr"] };

/** The run the observer is handed, its profile file aside. */
const RUN = {
  image: IMAGE,
  name: "specnaut-sandbox-x9",
  engine: "podman",
  dropped: [],
  cpus: null,
} as const;

/** A runner whose observer records what it is handed, and how many launches came before. */
function observing() {
  const { launcher, launches } = fakeLauncher(5);
  const seen: { observed: ObservedRun; launchesBefore: number }[] = [];
  const observe = (observed: ObservedRun) => {
    seen.push({ observed, launchesBefore: launches.length });
    return Promise.resolve(RECORD);
  };
  const [name, hostEnv] = [() => "specnaut-sandbox-x9", () => ({ PATH: "/usr/bin:/bin" })];
  const runner = containerRunner(launcher, { engine: "podman", name, hostEnv, observe });
  return { runner, launcher, launches, seen };
}

containerTest(
  "ContainerRunner: the filter is observed first, in the run's environment",
  async () => {
    const { runner, launcher, launches, seen } = observing();
    const policy = policyOf("container");
    assertEquals(await runner.run(policy, COMMAND), { kind: "exited", code: 5, filter: RECORD });
    assertEquals(seen.map((s) => s.launchesBefore), [0], "observed once, before the command");
    const [{ observed }] = seen;
    const dir = dirname(observed.run.seccomp);
    assertEquals(observed.run, { ...RUN, seccomp: join(dir, SECCOMP) });
    assertEquals([observed.program, observed.launcher, observed.policy], [
      PODMAN,
      launcher,
      policy,
    ]);
    assertEquals(observed.runEnv.globals, podmanGlobals(dir));
    assertEquals(observed.runEnv.env, launches[0].spec.env, "the command's own environment");
  },
);

containerTest("ContainerRunner: a run with no observer carries no filter record", async () => {
  const { launcher } = fakeLauncher(0);
  const runner = containerRunner(launcher);
  assertEquals(await runner.run(policyOf("container"), COMMAND), { kind: "exited", code: 0 });
});
