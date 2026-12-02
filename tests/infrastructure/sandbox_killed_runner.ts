import { join } from "@std/path";
import { type Engine, type SandboxedBackend, sandboxPolicy } from "../../src/domain/sandbox.ts";
import { DenoProcessLauncher } from "../../src/infrastructure/sandbox_process.ts";
import { ENGINE_FILE } from "./sandbox_live_engine.ts";
import { containerRunner } from "./sandbox_runner_fixture.ts";
import { SeatbeltRunner } from "../../src/infrastructure/sandbox_seatbelt_runner.ts";

/**
 * A stand-in for the CLI, for the live tests that kill it with SIGKILL, in folders made under
 * `<base>` (so the test can remove what a killed process cannot). Not a test file.
 *
 *   <base> seatbelt <seconds>                runs `/bin/sleep <seconds>` under a 1 s wall clock
 *   <base> container <engine> <image> <name> runs a command printing a line every 0.2 s for 30 s,
 *                                            in container <name>, under a 60 s wall clock
 */

const [base, backend, ...rest] = Deno.args;
const tree = join(base, "tree");
const scratch = join(base, "scratch");
await Deno.mkdir(tree);
await Deno.mkdir(scratch);
const result = sandboxPolicy(backend as SandboxedBackend, {
  tree,
  scratch,
  toolchain: [],
  path: [],
  home: await Deno.realPath(Deno.env.get("HOME")!),
  checkout: join(base, "checkout"),
  receipts: [],
});
if (!result.ok) throw new Error(result.why);
const launcher = new DenoProcessLauncher();
const timed = (seconds: number) => ({
  ...result.policy,
  limits: { ...result.policy.limits, wallClockSeconds: seconds },
});
if (backend === "seatbelt") {
  await new SeatbeltRunner(launcher).run(timed(1), ["/bin/sleep", rest[0]]);
} else {
  const [engine, image, name] = rest;
  const ticks = "i=0; while [ $i -lt 150 ]; do echo tick; sleep 0.2; i=$((i+1)); done";
  const program = ENGINE_FILE[engine as Engine];
  const options = { engine: engine as Engine, program, image, name: () => name };
  const runner = containerRunner(launcher, options);
  await runner.run(timed(60), ["/bin/sh", "-c", ticks]);
}
