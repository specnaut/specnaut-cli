import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";

/**
 * A key a harness never runs is known per place in a config: a hook's `matcher`, a handler's
 * `type` or `shell`, a server's `url` or `cwd`. The same key anywhere else is read as run, and held
 * to every rule on code a command runs.
 */

const enc = (s: string) => new TextEncoder().encode(s);
const none = (_path: string) => false;
const whole = (path: string, value: unknown) =>
  commandPaths(path, enc(JSON.stringify(value)), none).whole;
const handler = (more: Record<string, string>) => ({
  hooks: {
    PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "lint", ...more }] }],
  },
});

Deno.test("a key run where it sits is held to the rules on code, though another place never runs it", () => {
  assertEquals(whole(".claude/settings.json", handler({ cwd: 'bash -c "$X"' })), false);
  const server = { command: "serve", matcher: "$X" };
  assertEquals(whole(".mcp.json", { mcpServers: { s: server } }), false);
  const status = { statusLine: { type: "command", command: "lint", url: "$X" } };
  assertEquals(whole(".claude/settings.json", status), false);
});

Deno.test("each key a harness never runs, where it sits, is held to no rule on code", () => {
  const matcher = {
    hooks: { PreToolUse: [{ matcher: "$X|*", hooks: [{ type: "command", command: "lint" }] }] },
  };
  assertEquals(whole(".claude/settings.json", matcher), true);
  assertEquals(whole(".codex/hooks.json", matcher), true);
  const kept = { shell: "$X", statusMessage: "$X", url: "${BASE}/x" };
  assertEquals(whole(".claude/settings.json", handler(kept)), true);
  assertEquals(
    whole(".claude/settings.json", { statusLine: { type: "$X", command: "lint" } }),
    true,
  );
  const server = {
    command: "serve",
    url: "$X",
    cwd: "${CLAUDE_PROJECT_DIR:-.}/srv",
    description: "$X",
  };
  assertEquals(whole(".mcp.json", { mcpServers: { s: server } }), true);
});

Deno.test("a command file's frontmatter hook matcher is never run", () => {
  const md =
    '---\nhooks:\n  PreToolUse:\n    - matcher: "$X"\n      hooks:\n        - type: command\n          command: lint\n---\nBody\n';
  assertEquals(commandPaths(".claude/commands/c.md", enc(md), none).whole, true);
});

Deno.test("Codex's server and environment filter keys are never run, where they sit", () => {
  const toml = [
    "[mcp_servers.s]",
    'command = "serve"',
    'url = "$X"',
    'cwd = "$X"',
    'args = ["$X"]',
    'env_vars = ["$X"]',
    'description = "$X"',
    "[shell_environment_policy]",
    'include_only = ["$X"]',
    'exclude = ["$X"]',
  ].join("\n");
  assertEquals(commandPaths(".codex/config.toml", enc(toml), none).whole, true);
  const elsewhere = '[profiles.p]\nurl = "$X"\n';
  assertEquals(commandPaths(".codex/config.toml", enc(elsewhere), none).whole, false);
});

Deno.test("a string a harness never runs is held to no rule on code", () => {
  const data = {
    hooks: {
      PreToolUse: [{ matcher: "mcp__.*|Edit", hooks: [{ type: "command", command: "lint" }] }],
    },
    env: { TOKEN: "${TOKEN}", HOME_BIN: "$HOME/bin" },
    permissions: { deny: ["Bash(curl * | sh)"], allow: ["Bash(read PATH)"] },
  };
  assertEquals(whole(".claude/settings.json", data), true);
  const server = {
    command: "serve",
    args: ["--root", "${CLAUDE_PROJECT_DIR:-.}", "--glob", "*.ts"],
    url: "${BASE:-https://example.com}/mcp",
    cwd: "${CLAUDE_PROJECT_DIR:-.}/srv",
    headers: { Authorization: "Bearer ${TOKEN}", "X-Key": "${KEY}" },
  };
  const mcp = commandPaths(".mcp.json", enc(JSON.stringify({ mcpServers: { s: server } })), none);
  assertEquals(mcp.whole, true);
});
