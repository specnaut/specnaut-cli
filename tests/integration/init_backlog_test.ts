import { assertEquals, assertStringIncludes } from "@std/assert";
import { exists } from "@std/fs/exists";
import { fromFileUrl, join } from "@std/path";

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

async function runSpecnaut(
  args: string[],
  opts: { cwd: string },
): Promise<{ code: number; stdout: string; stderr: string }> {
  const p = new Deno.Command("deno", {
    args: [
      "run",
      "--allow-read",
      "--allow-write",
      "--allow-run",
      "--allow-env",
      MAIN,
      ...args,
    ],
    cwd: opts.cwd,
    stdout: "piped",
    stderr: "piped",
  });
  const { code, stdout, stderr } = await p.output();
  return {
    code,
    stdout: new TextDecoder().decode(stdout),
    stderr: new TextDecoder().decode(stderr),
  };
}

async function withTempDir(fn: (dir: string) => Promise<void>) {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-board-" });
  try {
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("init --backlog local renders the local backlog skill", async () => {
  await withTempDir(async (parent) => {
    const r = await runSpecnaut(
      ["init", "demo", "--no-git", "--ai", "claude", "--backlog", "local"],
      { cwd: parent },
    );
    assertEquals(r.code, 0, r.stderr);

    const skill = await Deno.readTextFile(
      join(parent, "demo/.claude/skills/task/backlog.md"),
    );
    assertStringIncludes(skill, "Backend: local Markdown files");
    assertEquals(skill.includes("Backend: GitHub"), false);
    assertEquals(skill.includes("BEGIN: backend="), false);
    assertEquals(skill.includes("END: backend="), false);

    // The Markdown index indexes `.specnaut/backlog/`, local only (#525).
    assertEquals(await exists(join(parent, "demo/.specnaut/backlog.md")), true);

    // Local backend: the read and the scan, the writes are file edits (cli#846)
    for (const kept of ["read-items.sh", "item-record.sh", "secret-scan.sh", "plan-check.sh"]) {
      assertEquals(
        await exists(join(parent, `demo/.specnaut/scripts/backlog/${kept}`)),
        true,
        kept,
      );
    }
    assertEquals(await exists(join(parent, "demo/.specnaut/scripts/backlog/add.sh")), false);
    // No backlog-config.yml for the local backend
    assertEquals(
      await exists(join(parent, "demo/.specnaut/backlog-config.yml")),
      false,
    );

    // Lock records the backend
    const lock = await Deno.readTextFile(
      join(parent, "demo/.specnaut/installed.lock"),
    );
    assertStringIncludes(lock, "backlog_backend: local");

    // #407: for a non-project backend, the Specnaut Project funnel keeps its full
    // "Start free: specnaut project login" call-to-action (genuine upsell).
    assertStringIncludes(r.stdout, "Start free:");
    assertStringIncludes(r.stdout, "specnaut project login");
  });
});

Deno.test("init --backlog github renders the github skill + writes config stub", async () => {
  await withTempDir(async (parent) => {
    const r = await runSpecnaut(
      [
        "init",
        "demo",
        "--no-git",
        "--ai",
        "claude",
        "--backlog",
        "github",
        "--backlog-url",
        "https://github.com/orgs/myorg/projects/42",
        "--backlog-repo",
        "myorg/myrepo",
      ],
      { cwd: parent },
    );
    assertEquals(r.code, 0, r.stderr);

    const skill = await Deno.readTextFile(
      join(parent, "demo/.claude/skills/task/backlog.md"),
    );
    assertStringIncludes(skill, "Backend: GitHub Issues + Project");
    assertEquals(skill.includes("Backend: local Markdown"), false);
    assertStringIncludes(skill, "## The session protocol");
    assertEquals(skill.includes("mcp__github__"), false);
    assertStringIncludes(skill, "gh issue create --repo <repo>"); // the commands live in the doc (cli#846)
    assertEquals(skill.includes("@modelcontextprotocol/server-github"), false);

    // GitHub's kept scripts present, no per-operation script
    for (
      const kept of [
        "_config.sh",
        "set-status.sh",
        "read-items.sh",
        "secret-scan.sh",
        "plan-check.sh",
      ]
    ) {
      assertEquals(
        await exists(join(parent, `demo/.specnaut/scripts/backlog/${kept}`)),
        true,
        kept,
      );
    }
    assertEquals(await exists(join(parent, "demo/.specnaut/scripts/backlog/add.sh")), false);

    // Config stub written + populated from --backlog-url + --backlog-repo
    const config = await Deno.readTextFile(
      join(parent, "demo/.specnaut/backlog-config.yml"),
    );
    assertStringIncludes(config, `repo: "myorg/myrepo"`);
    assertStringIncludes(config, `project_number: "42"`);
    // No "Fill in" reminder when populated stub renders
    assertEquals(config.includes("Fill in"), false);

    const lock = await Deno.readTextFile(
      join(parent, "demo/.specnaut/installed.lock"),
    );
    assertStringIncludes(lock, "backlog_backend: github");
  });
});

Deno.test("init --backlog project renders the project skill + writes config stub (no URL needed)", async () => {
  await withTempDir(async (parent) => {
    const r = await runSpecnaut(
      ["init", "demo", "--no-git", "--ai", "claude", "--backlog", "project"],
      { cwd: parent },
    );
    assertEquals(r.code, 0, r.stderr);

    const skill = await Deno.readTextFile(
      join(parent, "demo/.claude/skills/task/backlog.md"),
    );
    assertStringIncludes(skill, "Backend: Specnaut Project");
    assertEquals(skill.includes("Backend: local Markdown"), false);
    assertEquals(skill.includes("Backend: GitHub"), false);

    // Specnaut Project reaches the API through request.sh alone, which takes a fresh token from
    // `specnaut project token` (credentials live in the keychain, not the yml).
    assertEquals(await exists(join(parent, "demo/.specnaut/scripts/backlog/add.sh")), false);
    assertStringIncludes(skill, "bash .specnaut/scripts/backlog/request.sh POST /tasks");
    const request = await Deno.readTextFile(
      join(parent, "demo/.specnaut/scripts/backlog/request.sh"),
    );
    assertStringIncludes(request, "/api/v1");
    assertStringIncludes(request, "specnaut project token");
    assertEquals(request.includes("extract api_token"), false);

    // Config stub: backend + non-secret coordinates only. No api_token field —
    // the secret is obtained via `specnaut project login` and stored securely.
    const config = await Deno.readTextFile(
      join(parent, "demo/.specnaut/backlog-config.yml"),
    );
    assertStringIncludes(config, "backend: project");
    assertStringIncludes(config, "api_url:");
    assertStringIncludes(config, "project_key:");
    assertEquals(config.includes("api_token:"), false);

    const lock = await Deno.readTextFile(
      join(parent, "demo/.specnaut/installed.lock"),
    );
    assertStringIncludes(lock, "backlog_backend: project");

    // #407: the project strategy already prints `specnaut project login`, so the
    // funnel footer drops its duplicate and just links the site.
    assertEquals(r.stdout.includes("Start free:"), false);
    assertStringIncludes(r.stdout, "Learn more:");
    assertEquals(r.stdout.split("specnaut project login").length - 1, 1);
  });
});

Deno.test("init --backlog gitlab renders the gitlab skill + writes config stub", async () => {
  await withTempDir(async (parent) => {
    const r = await runSpecnaut(
      [
        "init",
        "demo",
        "--no-git",
        "--ai",
        "claude",
        "--backlog",
        "gitlab",
        "--backlog-url",
        "https://gitlab.com/mygroup/myproject",
      ],
      { cwd: parent },
    );
    assertEquals(r.code, 0, r.stderr);

    const skill = await Deno.readTextFile(
      join(parent, "demo/.claude/skills/task/backlog.md"),
    );
    assertStringIncludes(skill, "Backend: GitLab Issues + scoped Status labels");
    assertEquals(skill.includes("Backend: local Markdown"), false);
    assertEquals(skill.includes("Backend: GitHub"), false);
    assertStringIncludes(skill, 'glab issue close "$(jq -j .target <l>)" --repo <p>'); // the commands live in the doc (cli#846)

    // GitLab's kept scripts present, no per-operation script
    for (
      const kept of [
        "_config.sh",
        "item-record.sh",
        "read-items.sh",
        "secret-scan.sh",
        "plan-check.sh",
      ]
    ) {
      assertEquals(
        await exists(join(parent, `demo/.specnaut/scripts/backlog/${kept}`)),
        true,
        kept,
      );
    }
    assertEquals(await exists(join(parent, "demo/.specnaut/scripts/backlog/add.sh")), false);

    // Config stub populated from --backlog-url
    const config = await Deno.readTextFile(
      join(parent, "demo/.specnaut/backlog-config.yml"),
    );
    assertStringIncludes(config, `host: gitlab.com`);
    assertStringIncludes(config, `project_id: "mygroup/myproject"`);
    assertEquals(config.includes("Fill in"), false);

    const lock = await Deno.readTextFile(
      join(parent, "demo/.specnaut/installed.lock"),
    );
    assertStringIncludes(lock, "backlog_backend: gitlab");
  });
});

Deno.test(
  "init --backlog github without --backlog-url fails fast in non-TTY",
  async () => {
    await withTempDir(async (parent) => {
      const r = await runSpecnaut(
        ["init", "demo", "--no-git", "--ai", "claude", "--backlog", "github"],
        { cwd: parent },
      );
      assertEquals(r.code, 2, r.stdout + r.stderr);
      assertStringIncludes(
        r.stderr,
        "--backlog github requires --backlog-url",
      );
    });
  },
);

Deno.test(
  "init --backlog github with malformed --backlog-url fails with clear message",
  async () => {
    await withTempDir(async (parent) => {
      const r = await runSpecnaut(
        [
          "init",
          "demo",
          "--no-git",
          "--ai",
          "claude",
          "--backlog",
          "github",
          "--backlog-url",
          "not-a-url",
        ],
        { cwd: parent },
      );
      assertEquals(r.code, 2, r.stdout + r.stderr);
      assertStringIncludes(r.stderr, "not a recognised project URL");
    });
  },
);

Deno.test("upgrade --backlog github switches a local project to github", async () => {
  await withTempDir(async (parent) => {
    const init = await runSpecnaut(
      ["init", "demo", "--no-git", "--ai", "claude", "--backlog", "local"],
      { cwd: parent },
    );
    assertEquals(init.code, 0, init.stderr);

    const projectDir = join(parent, "demo");

    const upgrade = await runSpecnaut(
      ["upgrade", "--backlog", "github"],
      { cwd: projectDir },
    );
    assertEquals(upgrade.code, 0, upgrade.stderr);
    assertStringIncludes(upgrade.stdout, "switched backlog backend: local → github");

    // Skill re-rendered
    const skill = await Deno.readTextFile(
      join(projectDir, ".claude/skills/task/backlog.md"),
    );
    assertStringIncludes(skill, "Backend: GitHub Issues + Project");
    assertEquals(skill.includes("Backend: local Markdown"), false);

    // Old local-backend scripts removed, github scripts present
    assertEquals(
      await exists(join(projectDir, ".specnaut/scripts/backlog/_config.sh")),
      true,
    );

    // Lock updated
    const lock = await Deno.readTextFile(
      join(projectDir, ".specnaut/installed.lock"),
    );
    assertStringIncludes(lock, "backlog_backend: github");
  });
});

Deno.test("upgrade --backlog <same> is a no-op", async () => {
  await withTempDir(async (parent) => {
    const init = await runSpecnaut(
      ["init", "demo", "--no-git", "--ai", "claude", "--backlog", "local"],
      { cwd: parent },
    );
    assertEquals(init.code, 0, init.stderr);

    const projectDir = join(parent, "demo");
    const upgrade = await runSpecnaut(
      ["upgrade", "--backlog", "local"],
      { cwd: projectDir },
    );
    assertEquals(upgrade.code, 0, upgrade.stderr);
    assertStringIncludes(upgrade.stdout, "already using backend: local");
  });
});
