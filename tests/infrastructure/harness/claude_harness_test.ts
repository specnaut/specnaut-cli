import { assert, assertEquals } from "@std/assert";
import { ClaudeHarness } from "../../../src/infrastructure/harness/claude_harness.ts";
import { CORE_BUNDLE, HARNESS_STATIC } from "../../../src/templates_bundle.ts";
import { renderBackend } from "../../../src/domain/conditional_render.ts";
import { orphanScope } from "../../../src/domain/orphan_scope.ts";

Deno.test("ClaudeHarness.key and displayName", () => {
  const h = new ClaudeHarness();
  assertEquals(h.key, "claude");
  assertEquals(h.displayName, "Claude Code");
});

Deno.test("ClaudeHarness.mapBundle emits the Claude tree", () => {
  const h = new ClaudeHarness();
  const mapped = h.mapBundle(CORE_BUNDLE, {
    backlogBackend: "local",
    versionScheme: "semver",
    specBackend: "local",
  });
  // Router skill + 11 phase docs +
  // backlog skill + 1 backlog cmd + 9 agents + 5 agent-memory stubs +
  // 16 spec-root entries + AGENTS.md + .gitignore + the backlog scripts +
  // .claude/CLAUDE.md + dispatch-agent.sh + loop.md + settings.json + 3 hooks.
  const keys = Object.keys(mapped);
  assert(keys.length > 50, `expected ~58 entries, got ${keys.length}`);
  assert(".claude/skills/specnaut/SKILL.md" in mapped);
  assert(".claude/skills/task/phases/plan.md" in mapped);
  assert(".claude/skills/task/groom.md" in mapped);
  assert(!(".claude/skills/board/SKILL.md" in mapped), "cli#683 retired /board");
  // #534 retired the auto-invoke alias; the router is model-invocable itself.
  assert(!(".claude/skills/specnaut-review/SKILL.md" in mapped));
  // #533 retired the command shims; /task is the skill.
  assert(!(".claude/commands/backlog.md" in mapped));
  // Old per-phase skill folders are gone post-consolidation
  assert(!(".claude/skills/specnaut-plan/SKILL.md" in mapped));
  assert(!(".claude/skills/specnaut-groom/SKILL.md" in mapped));
  assert(!(".claude/commands/specnaut-plan.md" in mapped));
  // Bundled assets unchanged
  assert(".claude/loop.md" in mapped);
  assert(".claude/settings.json" in mapped);
  assert(".specnaut/hooks/protect-generated.sh" in mapped);
  assert(".specnaut/hooks/log-subagent.sh" in mapped);
  assert(!(".claude/hooks/protect-generated.sh" in mapped), "moved to .specnaut/hooks/ (spec 036)");
  assert(".claude/hooks/check-backlog-prereqs.sh" in mapped);
  assert(".claude/agents/product-owner.md" in mapped);
  // Deprecated specnaut-auto alias was removed (#409) — must no longer scaffold
  assert(!(".claude/skills/specnaut-auto/SKILL.md" in mapped));
  assert(".claude/skills/task/SKILL.md" in mapped);
  assert(".specnaut/scripts/backlog/read-items.sh" in mapped);
  assert(".specnaut/scripts/backlog/secret-scan.sh" in mapped);
  assert(
    !(".specnaut/scripts/backlog/list.sh" in mapped),
    "cli#846: list is a command in backlog.md",
  );
  assert("docs/constitution.md" in mapped);
  assert("AGENTS.md" in mapped);
  assert(".claude/CLAUDE.md" in mapped);
  assert(!("CLAUDE.md" in mapped), "CLAUDE.md must not live at project root");
});

Deno.test("ClaudeHarness writes .claude/CLAUDE.md as a link to the root AGENTS.md (cli#680)", () => {
  const mapped = new ClaudeHarness().mapBundle(CORE_BUNDLE, {
    backlogBackend: "local",
    versionScheme: "semver",
    specBackend: "local",
  });
  // Claude Code reads AGENTS.md natively only when no CLAUDE.md exists, so the
  // one always-on file reaches Claude through this link — or, where links are
  // refused, through the one-line import that is its fallback.
  assertEquals(mapped[".claude/CLAUDE.md"]?.symlinkTo, "../AGENTS.md");
  assertEquals(mapped[".claude/CLAUDE.md"]?.content, "@../AGENTS.md\n");
  assert("AGENTS.md" in mapped);
});

Deno.test("ClaudeHarness includes HARNESS_STATIC claude files (.claude/CLAUDE.md)", () => {
  const h = new ClaudeHarness();
  const mapped = h.mapBundle(CORE_BUNDLE, {
    backlogBackend: "local",
    versionScheme: "semver",
    specBackend: "local",
  });
  const claudeMd = mapped[".claude/CLAUDE.md"];
  const staticClaude = HARNESS_STATIC.claude[".claude/CLAUDE.md"];
  // Rendered for the active backend (#612), otherwise the static source verbatim.
  assertEquals(claudeMd?.content, renderBackend(staticClaude?.content ?? "", "local"));
});

Deno.test("ClaudeHarness retires the security-guidance files by exact name only (cli#679)", () => {
  const h = new ClaudeHarness();
  const mapped = h.mapBundle(CORE_BUNDLE, {
    backlogBackend: "local",
    versionScheme: "semver",
    specBackend: "local",
  });
  const scope = (dest: string) => orphanScope(dest, h.managedRoots, h.managedFiles);
  for (const retired of [".claude/claude-security-guidance.md", ".claude/security-patterns.yaml"]) {
    assert(
      !(retired in mapped),
      `${retired} is retired: Specnaut's hooks and settings read neither`,
    );
    assertEquals(scope(retired), "in-scope", `an older lock could not retire ${retired}`);
  }
  // Their neighbours are the project's: a `.claude/` root would reach them.
  for (const own of [".claude/settings.json", ".claude/settings.local.json", ".claude/CLAUDE.md"]) {
    assertEquals(scope(own), "outside-managed-roots", `${own} came under lock-driven deletion`);
  }
});
