import { assert, assertEquals } from "@std/assert";
import { dirname, join } from "@std/path";
import { containerArgs } from "../../src/domain/sandbox_args.ts";
import { answerOf, probeCalls } from "../../src/domain/sandbox_filter_probe.ts";
import { probeElf } from "../../src/domain/sandbox_filter_probe_elf.ts";
import { removalOf } from "../../src/infrastructure/sandbox_container_removal.ts";
import { filterObserver, PROBE } from "../../src/infrastructure/sandbox_filter_observer.ts";
import type { ProcessSpec } from "../../src/infrastructure/sandbox_process.ts";
import type { SandboxPolicy } from "../../src/domain/sandbox.ts";
import { policyOf } from "../domain/sandbox_fixture.ts";
import { type Fake, probeLauncher } from "./sandbox_filter_observer_fixture.ts";
import { containerTest, IMAGE } from "./sandbox_runner_fixture.ts";

/**
 * The filter observer: the probe written for the engine's machine, run in a container started as
 * the run's is, its folder mounted beside the run's, its container removed after; what it prints
 * read into the record, and a probe that could not run or answer recorded as unobserved.
 */

const PROGRAM = "/opt/engines/docker";
const RUN = {
  image: IMAGE,
  name: "specnaut-sandbox-x1",
  engine: "docker",
  dropped: [],
  cpus: null,
  seccomp: "/tmp/specnaut-engine-x/seccomp.json",
} as const;
const FILTER = `${RUN.name}-filter`;
const RUN_ENV = { env: { PATH: "/usr/bin:/bin" }, globals: ["--global"] };
const CALLS = probeCalls("x86_64");
const HELD = CALLS.map((c) => answerOf(c.refusal)).join("");

/** The record the observer makes of a run on `fake`; it must write nothing to the terminal. */
async function observed(fake: Fake, seconds?: number) {
  const launched = probeLauncher(fake);
  const policy = policyOf("container");
  const observe = filterObserver("x86_64", seconds);
  const errors: unknown[][] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    const run = { ...launched, program: PROGRAM, runEnv: RUN_ENV, policy, run: RUN };
    const record = await observe(run);
    assertEquals(errors, [], "the observer wrote to the terminal");
    return { ...launched, policy, record };
  } finally {
    console.error = real;
  }
}

/** The probe's launch for the run, its folder `dir` mounted beside the run's. */
function probeLaunch(policy: SandboxPolicy, dir: string): ProcessSpec {
  const reads = [...policy.reads, dir];
  const args = containerArgs({ ...policy, reads }, { ...RUN, name: FILTER }, [join(dir, PROBE)]);
  const env = RUN_ENV.env;
  return { cmd: PROGRAM, args: ["--global", ...args], env, stdout: "captured", stderr: "captured" };
}

containerTest(
  "filterObserver: the probe runs as the run's container would, then is removed",
  async () => {
    const { launches, policy, probe, record } = await observed({
      answer: { code: 0, stdout: HELD },
    });
    const dir = dirname(launches[0].args.at(-1)!);
    assertEquals(launches[0], probeLaunch(policy, dir));
    assertEquals(probe.bytes, probeElf("x86_64", CALLS));
    assertEquals([(probe.mode ?? 0) & 0o777, (probe.dirMode ?? 0) & 0o777], [0o755, 0o755]);
    assertEquals(launches.slice(1), [removalOf("docker", PROGRAM, FILTER, RUN_ENV.env)]);
    assertEquals(record, { kind: "observed", applied: CALLS.map((c) => c.name), dropped: [] });
    assert(!(await exists(dir)), "the probe's folder is removed after the run");
  },
);

containerTest(
  "filterObserver: a name the probe saw pass the profile is recorded dropped",
  async () => {
    const printed = [...HELD];
    printed[CALLS.findIndex((c) => c.name === "mount")] = answerOf(38);
    const { record } = await observed({ answer: { code: 0, stdout: printed.join("") } });
    assertEquals(record.kind === "observed" && record.dropped, ["mount"]);
  },
);

containerTest("filterObserver: a probe that failed is unobserved, with what it said", async () => {
  const { record } = await observed({
    answer: { code: 126, stdout: "", stderr: "exec format error\n" },
  });
  assertEquals(record, {
    kind: "unobserved",
    why: "the filter probe exited 126: exec format error",
  });
});

containerTest(
  "filterObserver: a probe that cannot start is unobserved, and its folder goes",
  async () => {
    const { record, launches } = await observed({ answer: new Error("no such file") });
    assertEquals(record, {
      kind: "unobserved",
      why: "the filter probe could not run: no such file",
    });
    assertEquals(launches.length, 2, "the removal still runs");
    assert(!(await exists(dirname(launches[0].args.at(-1)!))), "the probe's folder is removed");
  },
);

const FAILED = { code: 1, stderr: "boom" };
const REMOVAL_FAILED = `${PROGRAM} rm --force ${FILTER} exited 1: boom`;

containerTest(
  "filterObserver: a probe out of time whose halt failed is unobserved, its container named left",
  async () => {
    const { record } = await observed({ answer: "hangs", removal: FAILED }, 0.01);
    assertEquals(record, {
      kind: "unobserved",
      why: "the filter probe did not end within 0.01 s",
      probeLeft: REMOVAL_FAILED,
    });
  },
);

containerTest("filterObserver: a probe whose removal failed names its container left", async () => {
  const { record } = await observed({ answer: { code: 0, stdout: HELD }, removal: FAILED });
  assertEquals(record, {
    kind: "observed",
    applied: CALLS.map((c) => c.name),
    dropped: [],
    probeLeft: REMOVAL_FAILED,
  });
});

containerTest("filterObserver: a probe folder that cannot be removed is named left", async () => {
  const { record, launches } = await observed({ answer: { code: 0, stdout: HELD }, stuck: true });
  const dir = dirname(launches[0].args.at(-1)!);
  try {
    assert(record.probeFolderLeft?.startsWith(`${dir}: `), JSON.stringify(record));
    assertEquals(record.kind, "observed");
  } finally {
    await Deno.chmod(join(dir, "stuck"), 0o700);
    await Deno.remove(dir, { recursive: true });
  }
});

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return false;
    throw err;
  }
}
