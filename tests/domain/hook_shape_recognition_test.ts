import { assertEquals } from "@std/assert";
import { specnautHookFile } from "../../src/domain/hook_settings_merge.ts";
import { claude, codex } from "./hook_spellings.ts";

/**
 * Which hook commands are Specnaut's (plan § 5): EXACTLY a shape Specnaut registers, the Claude
 * one, the Codex one with any pinned hash, or a hook Specnaut retired. A command that merely
 * MENTIONS a Specnaut script is the user's. The splice that acts on the answer is
 * hook_settings_merge_test.ts.
 */

type Group = { matcher?: string; hooks: { command: string }[] };

Deno.test("specnautHookFile: each exact shape Specnaut registers, or a retired one, names its script", () => {
  for (
    const [command, script] of [
      [claude("guard-merge", "claude"), "guard-merge"],
      [claude("protect-generated"), "protect-generated"],
      [codex("guard-release", "ab"), "guard-release"],
      [codex("log-subagent", "0", "start", 0), "log-subagent"],
      [codex("my_new-guard", "f", ""), "my_new-guard"],
    ]
  ) assertEquals(specnautHookFile(command), script, command);
});

Deno.test("specnautHookFile: a command that only mentions a Specnaut script is the user's", () => {
  for (
    const command of [
      `mycheck.sh && ${claude("guard-merge", "claude")}`,
      `${claude("guard-merge", "claude")} && notify.sh`,
      `${claude("guard-merge", "claude")}; exit 0`,
      ".specnaut/hooks/guard-merge.sh claude",
      '"$(git rev-parse --show-toplevel)/.specnaut/hooks/guard-release.sh" codex',
      "bash .specnaut/hooks/approve-on-prompt.sh",
      `sh -c '${claude("guard-merge")}'`,
      `${codex("guard-merge", "ab")}; echo mine`,
      `mycheck.sh; ${codex("guard-merge", "ab")}`,
      codex("guard-merge", "AB"),
      codex("guard-merge", "a").replace("exit 2", "exit 1"),
      ".claude/hooks/protect-generated.sh --strict",
      "./wrap.sh .claude/hooks/log-subagent.sh start",
      ".claude/hooks/log-subagent.sh begin",
    ]
  ) assertEquals(specnautHookFile(command), null, command);
});

Deno.test("specnautHookFile: the user's own scripts, and Specnaut scripts that did not move, are not", () => {
  for (
    const command of [
      ".claude/hooks/check-backlog-prereqs.sh",
      ".claude/hooks/my-protect.sh",
      // 7.1's spelling, before the scripts moved to `.specnaut/hooks/`: no 9.x project has it.
      ".claude/hooks/protect-generated.sh",
      "/usr/local/bin/lint.sh",
      "acme.specnaut/hooks/guard-merge.sh",
      ".specnaut/hooks/guard-merge.shell",
      "echo .specnaut/hooks/",
      claude("guard-merge").replace("bash ", "zsh "),
    ]
  ) assertEquals(specnautHookFile(command), null, command);
});

Deno.test("specnautHookFile: every Specnaut command the bundled Claude settings.json registers is recognised", async () => {
  const bundled = JSON.parse(
    await Deno.readTextFile(
      new URL("../../templates/harness-specific/claude/settings.json", import.meta.url),
    ),
  );
  const ours = Object.values(bundled.hooks as Record<string, Group[]>)
    .flatMap((groups) => groups.flatMap((g) => g.hooks.map((h) => h.command)))
    .filter((c) => c.includes(".specnaut/hooks/"));
  assertEquals(ours.length > 0, true, "the bundle registers .specnaut/hooks scripts");
  for (const command of ours) {
    assertEquals(specnautHookFile(command), /.*hooks\/([\w-]+)\.sh/.exec(command)?.[1], command);
  }
});
