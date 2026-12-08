import { assertEquals } from "@std/assert";
import { specnautHookFile } from "../../src/domain/hook_settings_merge.ts";
import { codexHookCommand } from "../../src/domain/hook_command.ts";
import { claude, codex } from "./hook_spellings.ts";

/**
 * Which hook commands are Specnaut's (plan § 5): EXACTLY a shape Specnaut registers, the Claude
 * one, the Codex one with any pinned hash, or a hook Specnaut retired. A command that merely
 * MENTIONS a Specnaut script is the user's. The splice that acts on the answer is
 * hook_settings_merge_test.ts.
 */

type Group = { matcher?: string; hooks: { command: string }[] };

/**
 * The Codex command releases before cli#859 registered, verbatim: it refused the call (exit 2)
 * when the folder changed. Still Specnaut's, so an upgrade replaces it in place rather than leave
 * it beside the new one, refusing every call.
 */
const FAIL_CLOSED = 'r=$PWD; while [ -n "$r" ] && [ ! -e "$r/.specnaut/hooks" ] && ' +
  '[ ! -L "$r/.specnaut/hooks" ]; do r=${r%/*}; done; [ "$( (sha256sum 2>/dev/null || ' +
  'shasum -a 256) < "$r/.specnaut/hooks/SHA256SUMS" 2>/dev/null | cut -c1-64)" = ' +
  '"1f418a8c9295bdbaa4cdf4fd7047eeff0809b506c0269c40f46d0ec9f5781f75" ] && ' +
  '(cd "$r/.specnaut/hooks" && (sha256sum -c --status SHA256SUMS 2>/dev/null || ' +
  'shasum -a 256 -c --status SHA256SUMS)) && exec bash "$r/.specnaut/hooks/protect-generated.sh" ' +
  'codex; echo "specnaut: .specnaut/hooks changed since it was trusted \u2014 run specnaut ' +
  'upgrade, then /hooks" >&2; exit 2';

/**
 * The Codex command releases registered before the PATH rule found its tools, verbatim: it named
 * `bash`, `sha256sum`, `shasum` and `cut`. Still Specnaut's, so an upgrade replaces it in place.
 */
const NAMED_TOOLS =
  'r=$PWD; while [ -n "$r" ] && [ ! -e "$r/.specnaut/hooks" ] && [ ! -L "$r/.specnaut/hooks' +
  '" ]; do r=${r%/*}; done; h=$r/.specnaut/hooks; s=$( (sha256sum 2>/dev/null || shasum -a ' +
  '256) 2>/dev/null < "$h/SHA256SUMS" | cut -c1-64); [ "$s" = "f760379d1251fba729d79b37b346' +
  'ac4b39db9edb4603a36f37f663a9979ee875" ] && (cd "$h" && (sha256sum -c --status SHA256SUMS' +
  ' 2>/dev/null || shasum -a 256 -c --status SHA256SUMS)) 2>/dev/null && exec bash "$r/.spe' +
  'cnaut/hooks/protect-generated.sh" codex; f=SHA256SUMS; [ "$s" = "f760379d1251fba729d79b3' +
  '7b346ac4b39db9edb4603a36f37f663a9979ee875" ] && f=$(cd "$h" && while read -r x n; do [ "' +
  '$( (sha256sum 2>/dev/null || shasum -a 256) 2>/dev/null < "$n" | cut -c1-64)" = "$x" ] |' +
  '| { echo "$n"; break; }; done < SHA256SUMS); echo "specnaut: .specnaut/hooks/${f:-SHA256' +
  "SUMS} is missing or changed since Codex trusted the hooks, so a Specnaut hook was skippe" +
  "d - restore it with specnaut upgrade (--force if you edited it), then trust the hooks ag" +
  'ain in /hooks" >&2; exit 0';

Deno.test("specnautHookFile: each exact shape Specnaut registers, or a retired one, names its script", () => {
  for (
    const [command, script] of [
      [claude("guard-merge", "claude"), "guard-merge"],
      [claude("protect-generated"), "protect-generated"],
      [codex("guard-release", "ab"), "guard-release"],
      [codex("log-subagent", "0", "start"), "log-subagent"],
      [codex("my_new-guard", "f", ""), "my_new-guard"],
      [FAIL_CLOSED, "protect-generated"],
      [NAMED_TOOLS, "protect-generated"],
      // The backlog check as registered before the launcher: its bare path.
      [".claude/hooks/check-backlog-prereqs.sh", "check-backlog-prereqs"],
      [NAMED_TOOLS.replace(" codex; f=", " start; f="), "protect-generated"],
      [
        FAIL_CLOSED.replace(" codex; echo", " start; echo").replace("exit 2", "exit 0"),
        "protect-generated",
      ],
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
      codex("guard-merge", "a").replace("exit 0", "exit 1"),
      FAIL_CLOSED.replace("exit 2", "exit 1"),
      NAMED_TOOLS.replace("exit 0", "exit 1"),
      ".claude/hooks/protect-generated.sh --strict",
      "./wrap.sh .claude/hooks/log-subagent.sh start",
      ".claude/hooks/log-subagent.sh begin",
    ]
  ) assertEquals(specnautHookFile(command), null, command);
});

Deno.test("specnautHookFile: the user's own scripts, and Specnaut scripts that did not move, are not", () => {
  for (
    const command of [
      ".claude/hooks/my-protect.sh",
      ".claude/hooks/check-backlog-prereqs.sh --verbose",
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
    .flatMap((groups) => groups.flatMap((g) => g.hooks.map((h) => h.command)));
  assertEquals(ours.length > 0, true, "the bundle registers hooks");
  for (const command of ours) {
    assertEquals(specnautHookFile(command), /.*hooks\/([\w-]+)\.sh/.exec(command)?.[1], command);
  }
});

/**
 * The Codex hooks.json registered with the PATH rule as it read one top per tree, verbatim. Still
 * Specnaut's, every command.
 */
Deno.test("specnautHookFile: every command the Codex hooks.json of the one-top PATH rule registered is recognised", async () => {
  const before = JSON.parse(
    await Deno.readTextFile(
      new URL("../fixtures/codex_hooks/path_rule_one_top.json", import.meta.url),
    ),
  );
  const commands = Object.values(before.hooks as Record<string, Group[]>)
    .flatMap((groups) => groups.flatMap((g) => g.hooks.map((h) => h.command)));
  assertEquals(commands.length > 0, true, "the fixture registers hooks");
  for (const command of commands) {
    assertEquals(specnautHookFile(command), /hooks\/([\w-]+)\.sh"/.exec(command)?.[1], command);
  }
});

Deno.test("the Codex command is the one this test was written against: a new one freezes the old", async () => {
  // An installed command is known only by a shape listed in SPECNAUT_HOOK_SHAPES. Before changing
  // this digest, add the command it pinned there as a frozen shape in hook_command_frozen.ts.
  const command = codexHookCommand(
    { script: "protect-generated.sh", args: "codex" },
    "0".repeat(64),
  );
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(command));
  assertEquals(
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(""),
    "b854d72ec684109fd3b13e06b8d75b88a6e7ffbe723ed2843076e1f8ff268227",
  );
});
