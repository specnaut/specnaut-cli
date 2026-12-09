import type { SpecBackendStrategy } from "../spec_backend_strategy.ts";

/**
 * Specs hosted on Specnaut Project via the versioned `/api/v1/specs*` contract.
 * The recommended default: parallelisable specs (no branch per spec), shareable,
 * no local file upkeep. Reuses the Specnaut Project-link file + credentials that
 * `specnaut project login` provisions, so init only points the user at that step.
 */
export class ProjectSpecStrategy implements SpecBackendStrategy {
  readonly key = "project" as const;
  readonly displayName = "Specnaut Project (hosted specs — browser login)";

  initMessages(): readonly string[] {
    return [
      "↳ specs will be hosted on Specnaut Project (spec_backend: project)",
      "  next: run `specnaut project login` to authenticate and link a project on Specnaut Project",
    ];
  }
}
