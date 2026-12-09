import type { BacklogBackendStrategy } from "../backlog_backend_strategy.ts";
import { renderProjectConfig } from "../project/project_config.ts";

export class ProjectBacklogStrategy implements BacklogBackendStrategy {
  readonly key = "project" as const;
  readonly displayName = "Specnaut Project (real-time API — browser login)";

  // The config holds only non-secret coordinates (backend / api_url /
  // project_key). Credentials are obtained by `specnaut project login` (device
  // flow) and stored in the OS keychain — never written here. api_url +
  // project_key start empty and are filled in by `project login`.
  initConfigStub(): string {
    return renderProjectConfig();
  }

  initConfigMessages(): readonly string[] {
    return [
      "↳ wrote .specnaut/backlog-config.yml (backend: project)",
      "  next: run `specnaut project login` to authenticate and link a project on Specnaut Project",
    ];
  }
}
