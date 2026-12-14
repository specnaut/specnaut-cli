import { dirname, join } from "@std/path";
import { assertInsideProject, resolveProjectRoot } from "./fs_containment.ts";
import { parseProjectConfig, renderProjectConfig } from "../domain/project/project_config.ts";
import type { ProjectConfig } from "../domain/project/project_config.ts";
import type {
  BacklogConfigStore,
  ProjectConfigStore,
} from "../application/backlog_config_ports.ts";

/**
 * A `backlog-config.yml` that exists but cannot be read. Distinct from absent:
 * the project commands report it and exit 1 instead of "not linked to Specnaut Project".
 */
export class ProjectConfigUnreadable extends Error {
  override name = "ProjectConfigUnreadable";
}

/**
 * Reads and writes the project's `.specnaut/backlog-config.yml`. Mirrors
 * `FsLockStore`: the store owns the path, the containment guard in front of
 * every write, and the rule that only `NotFound` means "absent".
 */
export class FsBacklogConfigStore implements BacklogConfigStore, ProjectConfigStore {
  configPath(projectDir: string): string {
    return join(projectDir, ".specnaut", "backlog-config.yml");
  }

  async readProjectConfig(projectDir: string): Promise<ProjectConfig | null> {
    let text: string;
    try {
      text = await Deno.readTextFile(this.configPath(projectDir));
    } catch (err) {
      if (err instanceof Deno.errors.NotFound) return null;
      throw new ProjectConfigUnreadable(
        `cannot read .specnaut/backlog-config.yml: ${err instanceof Error ? err.message : err}`,
      );
    }
    return parseProjectConfig(text);
  }

  async writeProjectConfig(projectDir: string, apiUrl: string, projectKey: string): Promise<void> {
    await this.write(projectDir, renderProjectConfig(apiUrl, projectKey));
  }

  async writeStubIfAbsent(projectDir: string, stub: string): Promise<boolean> {
    try {
      await Deno.stat(this.configPath(projectDir));
      return false; // never clobber an existing config
    } catch (err) {
      if (!(err instanceof Deno.errors.NotFound)) throw err;
    }
    await this.write(projectDir, stub);
    return true;
  }

  /** The one write path: the guard, then the directory, then the file (cli#574). */
  private async write(projectDir: string, body: string): Promise<void> {
    const path = this.configPath(projectDir);
    await assertInsideProject(await resolveProjectRoot(projectDir), path);
    await Deno.mkdir(dirname(path), { recursive: true });
    await Deno.writeTextFile(path, body);
  }
}
