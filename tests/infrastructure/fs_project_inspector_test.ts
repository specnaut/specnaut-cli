import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { PLUGIN_COVERED_PATHS_CLAUDE } from "../../src/domain/plugin_coverage.ts";
import { FsProjectInspector } from "../../src/infrastructure/fs_project_inspector.ts";
import { FsPluginDetector } from "../../src/infrastructure/fs_plugin_detector.ts";

const CONSTITUTION_FILLED = `# Project Constitution

## Principles

- No silent catches.
`;

const CONSTITUTION_EMPTY_PLACEHOLDER = `# Project Constitution

> Replace this placeholder with your own constitution.

## Principles

(none defined yet)
`;

/** `docs/constitution.md` holding `text`, and the `.specnaut/` the lock goes in. */
async function writeConstitution(dir: string, text: string) {
  await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
  await Deno.mkdir(join(dir, "docs"), { recursive: true });
  await Deno.writeTextFile(join(dir, "docs/constitution.md"), text);
}

async function withProjectDir(
  fill: (dir: string) => Promise<void>,
  fn: (dir: string) => Promise<void>,
) {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-inspect-" });
  try {
    await fill(dir);
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

async function filledProject(dir: string) {
  await writeConstitution(dir, CONSTITUTION_FILLED);
  await Deno.mkdir(join(dir, ".claude/commands"), { recursive: true });
  await Deno.writeTextFile(
    join(dir, ".specnaut/installed.lock"),
    `version: 2
harness: claude
templates_version: 0.2.0
entries: {}
`,
  );
}

Deno.test("inspect returns all-pass for well-formed project", async () => {
  await withProjectDir(filledProject, async (dir) => {
    const inspector = new FsProjectInspector();
    const outcomes = await inspector.inspect(dir, "0.2.0");
    for (const o of outcomes) {
      assertEquals(
        o.status === "pass" || o.status === "warn",
        true,
        `${o.name} should be pass/warn`,
      );
    }
    const specify = outcomes.find((o) => o.name === ".specnaut/");
    assertEquals(specify?.status, "pass");
    const harness = outcomes.find((o) => o.name === "harness");
    assertEquals(harness?.status, "pass");
    assertEquals(harness?.message.includes("claude"), true);
  });
});

Deno.test("inspect reports fail when .specnaut missing", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.2.0");
      const specify = outcomes.find((o) => o.name === ".specnaut/");
      assertEquals(specify?.status, "fail");
    },
  );
});

Deno.test("inspect reports warn for empty placeholder constitution", async () => {
  await withProjectDir(
    async (dir) => {
      await writeConstitution(dir, CONSTITUTION_EMPTY_PLACEHOLDER);
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.2.0");
      const constitution = outcomes.find((o) => o.name === "constitution");
      assertEquals(constitution?.status, "warn");
    },
  );
});

Deno.test("inspect passes when lock templates_version matches bundled", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 1
templates_version: 0.2.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.2.0");
      const tv = outcomes.find((o) => o.name === "templates version");
      assertEquals(tv?.status, "pass");
    },
  );
});

Deno.test("inspect warns when lock templates_version differs from bundled", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 1
templates_version: 0.1.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.2.0");
      const tv = outcomes.find((o) => o.name === "templates version");
      assertEquals(tv?.status, "warn");
      assertEquals(tv?.message.includes("specnaut upgrade"), true);
    },
  );
});

Deno.test("inspect warns when no installed.lock is present", async () => {
  await withProjectDir(
    async (_dir) => {},
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.2.0");
      const tv = outcomes.find((o) => o.name === "templates version");
      assertEquals(tv?.status, "warn");
      assertEquals(tv?.message.includes("installed.lock"), true);
    },
  );
});

Deno.test("inspect surfaces harness=claude when lock says claude and .claude/ exists", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: claude
templates_version: 0.3.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.3.0");
      const h = outcomes.find((o) => o.name === "harness");
      assertEquals(h?.status, "pass");
      assertEquals(h?.message.includes("claude"), true);
    },
  );
});

Deno.test("inspect reports fail when lock harness does not match folder on disk", async () => {
  await withProjectDir(
    async (dir) => {
      // lock says cursor but only .claude/ is present
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: cursor
templates_version: 0.3.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.3.0");
      const h = outcomes.find((o) => o.name === "harness");
      assertEquals(h?.status, "fail");
    },
  );
});

Deno.test("inspect surfaces harness=codex when lock says codex and .agents/ exists", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".agents/skills"), { recursive: true });
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: codex
templates_version: 0.4.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.4.0");
      const h = outcomes.find((o) => o.name === "harness");
      assertEquals(h?.status, "pass");
      assertEquals(h?.message.includes("codex"), true);
    },
  );
});

Deno.test("inspect reports fail for codex lock when .agents/ missing", async () => {
  await withProjectDir(
    async (dir) => {
      // Lock says codex but no .agents/ directory on disk.
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: codex
templates_version: 0.4.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.4.0");
      const h = outcomes.find((o) => o.name === "harness");
      assertEquals(h?.status, "fail");
    },
  );
});

Deno.test("inspect fails the harness check on a removed harness, with the removal message", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".windsurf/workflows"), { recursive: true });
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: windsurf
templates_version: 0.6.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.6.0");
      const h = outcomes.find((o) => o.name === "harness");
      assertEquals(h?.status, "fail");
      assertEquals(h?.message.includes("no longer supports"), true, h?.message);
      assertEquals(h?.message.includes("corrupt lock"), false, h?.message);
    },
  );
});

Deno.test("inspect surfaces harness=copilot when lock says copilot and .github/instructions/ exists", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".github/instructions"), { recursive: true });
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: copilot
templates_version: 0.7.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const h = outcomes.find((o) => o.name === "harness");
      assertEquals(h?.status, "pass");
      assertEquals(h?.message.includes("copilot"), true);
    },
  );
});

Deno.test("inspect reports fail for copilot lock when .github/instructions/ missing", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: copilot
templates_version: 0.7.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const h = outcomes.find((o) => o.name === "harness");
      assertEquals(h?.status, "fail");
    },
  );
});

// Helper: write a Claude-harness lock so checkClaudeConfig kicks in.
async function writeClaudeLock(dir: string) {
  await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
  await Deno.writeTextFile(
    join(dir, ".specnaut/installed.lock"),
    `version: 2
harness: claude
templates_version: 0.7.0
entries: {}
`,
  );
}

Deno.test("inspect skips Claude-config checks for non-Claude harnesses", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".cursor"), { recursive: true });
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: cursor
templates_version: 0.7.0
entries: {}
`,
      );
      // Even with a malformed settings.json sitting around, cursor harness
      // means we don't lint it.
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".claude/settings.json"),
        `{ "hooks": { "PostToolUse": [ { "matcher": ["Edit"] } ] } }`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      assertEquals(
        outcomes.find((o) => o.name.includes("settings.json")),
        undefined,
      );
    },
  );
});

Deno.test("inspect passes when .claude/settings.json has valid hooks", async () => {
  await withProjectDir(
    async (dir) => {
      await writeClaudeLock(dir);
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".claude/settings.json"),
        JSON.stringify({
          hooks: {
            PostToolUse: [
              { matcher: "Edit|Write", hooks: [{ type: "command", command: "echo" }] },
            ],
          },
        }),
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((o) => o.name === ".claude/settings.json hooks");
      assertEquals(o?.status, "pass");
    },
  );
});

Deno.test("inspect fails when hooks matcher is an array (common mistake)", async () => {
  await withProjectDir(
    async (dir) => {
      await writeClaudeLock(dir);
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".claude/settings.json"),
        JSON.stringify({
          hooks: {
            PostToolUse: [
              { matcher: ["Edit", "Write"], hooks: [{ type: "command", command: "echo" }] },
            ],
          },
        }),
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((o) => o.name === ".claude/settings.json hooks");
      assertEquals(o?.status, "fail");
      assertEquals(o?.message.includes("matcher must be a string"), true);
    },
  );
});

Deno.test("inspect fails when hooks entries[].hooks is missing", async () => {
  await withProjectDir(
    async (dir) => {
      await writeClaudeLock(dir);
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".claude/settings.json"),
        JSON.stringify({
          hooks: {
            PostToolUse: [{ matcher: "Edit" }], // forgot the inner hooks array
          },
        }),
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((o) => o.name === ".claude/settings.json hooks");
      assertEquals(o?.status, "fail");
    },
  );
});

Deno.test("inspect fails when settings.json is invalid JSON", async () => {
  await withProjectDir(
    async (dir) => {
      await writeClaudeLock(dir);
      await Deno.mkdir(join(dir, ".claude"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".claude/settings.json"),
        `{ "hooks": [`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((o) => o.name === ".claude/settings.json");
      assertEquals(o?.status, "fail");
      assertEquals(o?.message.includes("invalid JSON"), true);
    },
  );
});

Deno.test("inspect warns on .mcp.json with relative command path", async () => {
  await withProjectDir(
    async (dir) => {
      await writeClaudeLock(dir);
      await Deno.writeTextFile(
        join(dir, ".mcp.json"),
        JSON.stringify({
          mcpServers: {
            github: { command: "./bin/github-mcp", args: [] },
          },
        }),
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((o) => o.name === ".mcp.json");
      assertEquals(o?.status, "warn");
      assertEquals(o?.message.includes("relative path"), true);
    },
  );
});

Deno.test("inspect passes on .mcp.json with absolute / npx command", async () => {
  await withProjectDir(
    async (dir) => {
      await writeClaudeLock(dir);
      await Deno.writeTextFile(
        join(dir, ".mcp.json"),
        JSON.stringify({
          mcpServers: {
            github: { command: "npx", args: ["-y", "@github/mcp"] },
          },
        }),
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((o) => o.name === ".mcp.json");
      assertEquals(o?.status, "pass");
    },
  );
});

Deno.test("inspect fails on invalid JSON in .mcp.json", async () => {
  await withProjectDir(
    async (dir) => {
      await writeClaudeLock(dir);
      await Deno.writeTextFile(join(dir, ".mcp.json"), `{ broken`);
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((o) => o.name === ".mcp.json");
      assertEquals(o?.status, "fail");
    },
  );
});

Deno.test("inspect reports pass when opencode harness is set and .opencode/ exists", async () => {
  await withProjectDir(
    async (dir) => {
      await Deno.mkdir(join(dir, ".specnaut"), { recursive: true });
      await Deno.mkdir(join(dir, ".opencode/agents"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: opencode
templates_version: 0.7.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const harness = outcomes.find((o) => o.name === "harness");
      assertEquals(harness?.status, "pass");
      assertEquals(harness?.message, "opencode — .opencode/ present");
    },
  );
});

// ── backlog backend (#104) ─────────────────────────────────────────────────

async function backlogProject(
  dir: string,
  backend: "local" | "github" | "gitlab" | "project",
  configYml?: string,
): Promise<void> {
  await writeConstitution(dir, CONSTITUTION_FILLED);
  await Deno.mkdir(join(dir, ".claude"), { recursive: true });
  await Deno.writeTextFile(
    join(dir, ".specnaut/installed.lock"),
    `version: 2
harness: claude
backlog_backend: ${backend}
templates_version: 0.7.0
entries: {}
`,
  );
  if (configYml !== undefined) {
    await Deno.writeTextFile(
      join(dir, ".specnaut/backlog-config.yml"),
      configYml,
    );
  }
}

Deno.test("inspect surfaces backlog backend = local with pass status (zero-config)", async () => {
  await withProjectDir(
    (dir) => backlogProject(dir, "local"),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "pass");
      assertEquals(o?.message, "local — zero-config");
    },
  );
});

Deno.test("inspect warns when github backend has empty repo and project_number", async () => {
  // Deliberately the PRE-#566 config shape, keys and all. Those two keys were
  // removed from the generated stub because nothing ever read them, and this
  // fixture is the standing proof that an existing config still carrying them
  // inspects exactly as before — which is what UPGRADING.md promises.
  await withProjectDir(
    (dir) =>
      backlogProject(
        dir,
        "github",
        `repo: ""
project_number: ""
project_node_id: ""
status_field_id: ""
`,
      ),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "warn");
      assertEquals(o?.message.includes("repo"), true);
      assertEquals(o?.message.includes("project_number"), true);
      assertEquals(o?.message.includes("PO will fail at runtime"), true);
    },
  );
});

Deno.test("inspect warns when github backend has only repo filled (project_number still empty)", async () => {
  await withProjectDir(
    (dir) =>
      backlogProject(
        dir,
        "github",
        `repo: myorg/myproject
project_number: ""
`,
      ),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "warn");
      assertEquals(o?.message.includes("project_number"), true);
      assertEquals(o?.message.includes("repo"), false);
    },
  );
});

Deno.test("inspect passes when github backend has both required fields filled", async () => {
  await withProjectDir(
    (dir) =>
      backlogProject(
        dir,
        "github",
        `repo: myorg/myproject
project_number: 4
`,
      ),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "pass");
      assertEquals(o?.message, "github — backlog-config.yml configured");
    },
  );
});

Deno.test("inspect warns when gitlab backend has empty project_id", async () => {
  await withProjectDir(
    (dir) =>
      backlogProject(
        dir,
        "gitlab",
        `host: gitlab.com
project_id: ""
`,
      ),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "warn");
      assertEquals(o?.message.includes("project_id"), true);
    },
  );
});

Deno.test("inspect passes when gitlab backend has project_id filled", async () => {
  await withProjectDir(
    (dir) =>
      backlogProject(
        dir,
        "gitlab",
        `host: gitlab.com
project_id: 12345
`,
      ),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "pass");
      assertEquals(o?.message, "gitlab — backlog-config.yml configured");
    },
  );
});

// A Specnaut Project config holds no token (it lives in the keychain) and its
// api_url is optional (it defaults to the hosted API): only project_key is needed.
Deno.test("inspect passes a linked project backend config with no api_token or api_url", async () => {
  await withProjectDir(
    (dir) =>
      backlogProject(
        dir,
        "project",
        `backend: project
api_url: ""
project_key: "ACME"
`,
      ),
    async (dir) => {
      const outcomes = await new FsProjectInspector().inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "pass", o?.message);
      assertEquals(o?.message, "project — backlog-config.yml configured");
    },
  );
});

Deno.test("inspect warns when the project backend config has no project_key yet", async () => {
  await withProjectDir(
    (dir) => backlogProject(dir, "project", `backend: project\napi_url: ""\nproject_key: ""\n`),
    async (dir) => {
      const outcomes = await new FsProjectInspector().inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "warn");
      assertEquals(o?.message?.includes("empty project_key "), true, o?.message);
      assertEquals(o?.message?.includes("api_token"), false, o?.message);
    },
  );
});

Deno.test("inspect warns when github backend lock is set but backlog-config.yml is missing", async () => {
  await withProjectDir(
    (dir) => backlogProject(dir, "github" /* no configYml */),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "warn");
      assertEquals(o?.message.includes("backlog-config.yml missing"), true);
      assertEquals(o?.message.includes("specnaut upgrade --backlog github"), true);
    },
  );
});

Deno.test("inspect fails when backlog-config.yml is invalid YAML", async () => {
  await withProjectDir(
    (dir) =>
      backlogProject(
        dir,
        "github",
        `repo: "myorg/myproject
project_number: 4
`, // unterminated quote
      ),
    async (dir) => {
      const inspector = new FsProjectInspector();
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const o = outcomes.find((x) => x.name === "backlog backend");
      assertEquals(o?.status, "fail");
      assertEquals(o?.message.includes("invalid YAML"), true);
    },
  );
});

// ── Plugin gap detection (#73 slice 7) ─────────────────────────────────────

import type { PluginDetector } from "../../src/application/ports.ts";

function fakePluginDetector(installed: boolean): PluginDetector {
  return {
    isPluginInstalled: (_n: string) => Promise.resolve(installed),
    // An installed plugin serves everything it covers. `checkPluginGap` does
    // not consult this, but the port requires it, and answering `installed`
    // keeps the fake honest rather than quietly denying every path.
    pluginHasPath: (_n: string, _p: string) => Promise.resolve(installed),
  };
}

Deno.test("inspect: plugin gap check skipped when no pluginDetector is configured", async () => {
  await withProjectDir(filledProject, async (dir) => {
    const inspector = new FsProjectInspector();
    const outcomes = await inspector.inspect(dir, "0.2.0");
    const covered = new Set(PLUGIN_COVERED_PATHS_CLAUDE);
    const gapOutcomes = outcomes.filter((o) => covered.has(o.name));
    assertEquals(gapOutcomes.length, 0);
  });
});

Deno.test("inspect: plugin gap check emits no warnings when plugin IS installed", async () => {
  await withProjectDir(filledProject, async (dir) => {
    const inspector = new FsProjectInspector(fakePluginDetector(true));
    const outcomes = await inspector.inspect(dir, "0.2.0");
    const covered = new Set(PLUGIN_COVERED_PATHS_CLAUDE);
    const gapOutcomes = outcomes.filter((o) => covered.has(o.name));
    assertEquals(gapOutcomes.length, 0);
  });
});

Deno.test("inspect: plugin gap check warns for each missing covered path when plugin NOT installed", async () => {
  await withProjectDir(filledProject, async (dir) => {
    const inspector = new FsProjectInspector(fakePluginDetector(false));
    const outcomes = await inspector.inspect(dir, "0.2.0");
    // Filter by MEMBERSHIP in the covered list, not by a `specnaut` path
    // prefix. The prefix was the thing this filter was always trying to say,
    // spelled as a guess about the paths — and it stops being true the moment a
    // second skill is covered: the new paths drop out of the filter while
    // `PLUGIN_COVERED_PATHS_CLAUDE.length` grows, so the assertion below goes
    // red for a reason that has nothing to do with the inspector.
    const covered = new Set(PLUGIN_COVERED_PATHS_CLAUDE);
    const gapOutcomes = outcomes.filter((o) => covered.has(o.name) && o.status === "warn");
    // Derived, not hardcoded. This assertion used to read `37` under a comment
    // enumerating the covered set by hand — so when #455 removed six phases and
    // added two, the constant drifted and this test agreed with it. A magic
    // number that has to be re-derived by a human on every change is a copy of
    // the thing it is meant to check.
    //
    // `plugin_coverage_parity_test.ts` pins the constant to CORE_BUNDLE; this
    // pins the inspector to the constant. Neither can drift alone.
    assertEquals(gapOutcomes.length, PLUGIN_COVERED_PATHS_CLAUDE.length);
    for (const o of gapOutcomes) {
      assertEquals(o.message.includes("missing"), true);
      assertEquals(o.message.includes("specnaut upgrade"), true);
      assertEquals(o.message.includes("/plugin install specnaut-plugin"), true);
    }
  });
});

Deno.test("inspect: plugin gap check skipped on non-claude harnesses", async () => {
  await withProjectDir(
    async (dir) => {
      await writeConstitution(dir, CONSTITUTION_FILLED);
      await Deno.mkdir(join(dir, ".cursor"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".specnaut/installed.lock"),
        `version: 2
harness: cursor
templates_version: 0.7.0
entries: {}
`,
      );
    },
    async (dir) => {
      const inspector = new FsProjectInspector(fakePluginDetector(false));
      const outcomes = await inspector.inspect(dir, "0.7.0");
      const gapOutcomes = outcomes.filter((o) => o.name.startsWith(".claude/"));
      assertEquals(gapOutcomes.length, 0);
    },
  );
});

Deno.test("inspect: plugin gap check warns ONLY for the agents the user actually deleted", async () => {
  await withProjectDir(
    async (dir) => {
      await filledProject(dir);
      await Deno.mkdir(join(dir, ".claude/agents"), { recursive: true });
      // Scaffold every covered agent EXCEPT product-owner (simulating
      // that one alone got deleted post-migration). The set tracks
      // PLUGIN_COVERED_PATHS_CLAUDE — 9 agents plus the agents README,
      // minus product-owner = 9 files.
      //
      // `README.md` joined the covered list under specnaut-cli#605. It was
      // always matched by `isPluginCoveredPath`'s agent regex, so `upgrade`
      // would migrate it while this list left `check --project` blind to it;
      // listing it made the two consumers agree. Omitting it here would make
      // this fixture report a second gap and hide the one it is asserting.
      await Deno.writeTextFile(join(dir, ".claude/agents/README.md"), "stub");
      for (
        const name of [
          "code-reviewer",
          "developer",
          "security-expert",
          "specnaut-guide",
          "performance-expert",
          "accessibility-expert",
          "architect-expert",
          "dependency-expert",
        ]
      ) {
        await Deno.writeTextFile(join(dir, `.claude/agents/${name}.md`), "stub");
      }
      // Scaffold all skills + commands too (only the agent gap should warn)
      await Deno.mkdir(join(dir, ".claude/skills/specnaut-groom"), { recursive: true });
      await Deno.writeTextFile(
        join(dir, ".claude/skills/specnaut-groom/SKILL.md"),
        "stub",
      );
      for (
        const name of [
          "analyze",
          "checklist",
          "clarify",
          "constitution",
          "implement",
          "merge",
          "plan",
          "review",
          "specify",
          "tasks",
        ]
      ) {
        await Deno.mkdir(join(dir, `.claude/skills/specnaut-${name}`), {
          recursive: true,
        });
        await Deno.writeTextFile(
          join(dir, `.claude/skills/specnaut-${name}/SKILL.md`),
          "stub",
        );
      }
    },
    async (dir) => {
      const inspector = new FsProjectInspector(fakePluginDetector(false));
      const outcomes = await inspector.inspect(dir, "0.2.0");
      const gapOutcomes = outcomes.filter((o) =>
        o.name.startsWith(".claude/agents/") && o.status === "warn"
      );
      assertEquals(gapOutcomes.length, 1);
      assertEquals(gapOutcomes[0].name, ".claude/agents/product-owner.md");
    },
  );
});

// ── The gap check against the REAL detector (cli#606 AC5) ─────────────────

/**
 * Every plugin-gap test above injects a boolean fake, so the real probe logic
 * was exercised in exactly one place — its own unit test, whose fixture was
 * built to match the implementation it was testing. That is how
 * `FsPluginDetector` came to return `false` for every real installation while
 * `check --project` told plugin users their files were missing, for the entire
 * life of the feature, with a green suite.
 *
 * So this one wires the real detector to a real-shaped cache. It is the only
 * test that can notice the two drifting apart again.
 */
async function withRealDetector(
  installPlugin: boolean,
  fn: (detector: FsPluginDetector) => Promise<void>,
) {
  const home = await Deno.makeTempDir({ prefix: "specnaut-inspect-home-" });
  try {
    if (installPlugin) {
      const root = join(
        home,
        ".claude/plugins/cache/specnaut-marketplace/specnaut-plugin/4.3.0",
      );
      await Deno.mkdir(root, { recursive: true });
      await Deno.mkdir(join(home, ".claude/plugins"), { recursive: true });
      await Deno.writeTextFile(
        join(home, ".claude/plugins/installed_plugins.json"),
        JSON.stringify({
          version: 2,
          plugins: {
            "specnaut-plugin@specnaut-marketplace": [
              { scope: "user", installPath: root, version: "4.3.0" },
            ],
          },
        }),
      );
    }
    await fn(new FsPluginDetector(home));
  } finally {
    await Deno.remove(home, { recursive: true });
  }
}

Deno.test("inspect: a genuinely installed plugin silences the gap check", async () => {
  await withProjectDir(
    async (dir) => {
      await filledProject(dir);
      // Every covered path absent — the post-migration state.
    },
    async (dir) => {
      await withRealDetector(true, async (detector) => {
        const outcomes = await new FsProjectInspector(detector).inspect(dir, "0.7.0");
        const gaps = outcomes.filter((o) =>
          o.status === "warn" && o.message.includes("install the plugin")
        );
        assertEquals(
          gaps.length,
          0,
          "a plugin user was told their files are missing — the detector could " +
            "not see an installation laid out the way Claude Code lays them out",
        );
      });
    },
  );
});

Deno.test("inspect: with no plugin installed the same project DOES report gaps", async () => {
  // The discriminator. Without it the test above passes on a detector that
  // reports "installed" for everything, which is the opposite defect.
  await withProjectDir(
    async (dir) => {
      await filledProject(dir);
    },
    async (dir) => {
      await withRealDetector(false, async (detector) => {
        const outcomes = await new FsProjectInspector(detector).inspect(dir, "0.7.0");
        const gaps = outcomes.filter((o) =>
          o.status === "warn" && o.message.includes("install the plugin")
        );
        assertEquals(
          gaps.length > 0,
          true,
          "no gap reported for a project missing every covered path with no plugin installed",
        );
      });
    },
  );
});
