import { enginePath } from "../../src/cli/handlers/sandbox_host_deps.ts";
import type { BackendProbe, Engine } from "../../src/domain/sandbox.ts";
import { containerEngine } from "../../src/domain/sandbox_container.ts";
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
 * Each engine's file, as a run finds it (`enginePath`): what a live test starts, as a run does.
 * An engine this host lacks keeps its name, and every test that would start it is skipped.
 */
export const ENGINE_FILE: Readonly<Record<Engine, string>> = {
  podman: programOnPath("podman", enginePath()).program ?? "podman",
  docker: programOnPath("docker", enginePath()).program ?? "docker",
};
