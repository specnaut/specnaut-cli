import { enginePath } from "../../src/cli/handlers/sandbox_host_deps.ts";
import type { BackendProbe, Engine } from "../../src/domain/sandbox.ts";
import { containerEngine } from "../../src/domain/sandbox_container.ts";
import { gitMissing } from "../../src/infrastructure/git_path.ts";
import { programOnPath } from "../../src/infrastructure/program_on_path.ts";

/**
 * The engine a live container test runs on, on a host `probe` describes: the one a run would be
 * offered (`containerEngine`, so the live tests and a run never disagree), else any podman, which
 * a test can still drive by hand.
 */
export function liveEngine(probe: BackendProbe): Engine | null {
  return containerEngine(probe) ?? (probe.podman !== "absent" ? "podman" : null);
}

/**
 * The engine's file, as a run finds it (`enginePath`): what a live test starts, as a run does. An
 * engine not found, or found and refused, fails the test that asks, saying why: started by its
 * bare name, it would be looked up again, past the rules a run is held to.
 */
export function engineFile(engine: Engine): string {
  const { program, refused } = programOnPath(engine, enginePath());
  if (program !== undefined) return program;
  throw new Error(gitMissing(`${engine} is not on the PATH`, undefined, refused));
}
