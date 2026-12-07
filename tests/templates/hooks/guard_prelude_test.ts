import { assertEquals, assertMatch } from "@std/assert";
import { join } from "@std/path";
import {
  bashPath,
  type Harness,
  HOOKS_DIR,
  makeRepo,
  payload,
  runHook,
  runScript,
  type Sandbox,
  sandbox,
} from "./hook_sandbox.ts";
import { pathWithoutJq } from "./hook_path.ts";
import { assertSkipped } from "./skipped.ts";

/**
 * cli#859 — a guard that cannot run lets the call through. Both harnesses refuse a tool call on
 * exit 2 only, and nothing an unattended agent can do repairs a missing jq or a payload of another
 * shape: refusing there left it stopped. So every failure that is not a violation ends in exit 0
 * with one warning line naming the cause, and a 2 comes from guard_deny alone. Exercised through
 * each real guard, not through `_guard.sh` alone: the prelude is only as good as the guards that
 * source it.
 */

const GUARDS: ReadonlyArray<[hook: string, harness: Harness, fixture: string]> = [
  ["guard-dispatch-model.sh", "claude", "pre_tool_use_agent"],
  ["guard-dispatch-model.sh", "codex", "pre_tool_use_spawn_agent"],
  ["protect-generated.sh", "claude", "pre_tool_use_edit"],
  ["protect-generated.sh", "codex", "pre_tool_use_apply_patch"],
];

Deno.test("every guard lets the call through, warning once, on bad JSON, an unknown shape, a missing jq or harness", async () => {
  const sb = await sandbox();
  try {
    const repo = await makeRepo(sb, { mode: "manual" });
    const noJq = await pathWithoutJq(sb);
    for (const [hook, harness, fixture] of GUARDS) {
      const good = await payload(harness, fixture, { cwd: repo });
      const guard = hook.replace(/\.sh$/, "");
      const label = `${hook} ${harness}`;

      const bad = await runHook(sb, hook, harness, "{not json");
      assertSkipped(bad, guard, /the payload is not JSON/, `${label}: bad JSON`);

      for (
        const shape of [[], "a string", { ...good, tool_input: "not an object" }, {
          ...good,
          cwd: 7,
        }]
      ) {
        const r = await runHook(sb, hook, harness, JSON.stringify(shape));
        assertSkipped(r, guard, /payload/, `${label}: ${JSON.stringify(shape).slice(0, 60)}`);
      }

      const empty = await runHook(sb, hook, harness, "");
      assertSkipped(empty, guard, /payload/, `${label}: empty stdin`);

      const r = await runHook(sb, hook, harness, good, { env: { PATH: noJq } });
      assertSkipped(r, guard, /jq is not on PATH/, `${label}: jq missing`);

      // A cause carrying a newline still prints one line.
      for (const arg of ["", "cursor", "cur\nsor"]) {
        const h = await runHook(sb, hook, arg as Harness, good);
        assertSkipped(h, guard, /harness/, `${hook}: harness argument ${JSON.stringify(arg)}`);
      }
    }
  } finally {
    await sb.cleanup();
  }
});

/** `body` run after `_guard.sh` is sourced, as a guard runs it. */
async function probe(sb: Sandbox, body: string) {
  const script = join(sb.dir, "probe.sh");
  await Deno.writeTextFile(script, `. "${bashPath(join(HOOKS_DIR, "_guard.sh"))}"\n${body}\n`);
  return runScript(sb, script, sb.dir);
}

Deno.test("a crash, a set -u abort or a stray exit 2 lets the call through; guard_deny alone refuses", async () => {
  const sb = await sandbox();
  try {
    // `set -u` aborts with status 1 (0 under bash 3.2) and skips the ERR trap: the EXIT net
    // reports it, under the line bash itself prints for the unbound variable.
    const unset = await probe(sb, 'echo "$NEVER_SET"');
    assertEquals([unset.code, unset.stdout], [0, ""], unset.stderr);
    assertMatch(unset.stderr, /NEVER_SET: unbound variable\n.*: unexpected exit [01]\n$/);
    // The ERR trap names the command that failed.
    assertSkipped(await probe(sb, "false"), "hook", /unexpected error .*: false$/m, "ERR");
    // A 2 that no deny said is a crash, not a refusal.
    assertSkipped(await probe(sb, "exit 2"), "hook", /unexpected exit 2$/m, "stray 2");
    const deny = await probe(sb, 'guard_deny "use the other door"');
    assertEquals([deny.code, deny.stderr], [2, "specnaut hook: use the other door\n"]);
    // A deny whose message cannot be written still refuses: the verdict is set first.
    const mute = await probe(sb, 'exec 2>&-; guard_deny "use the other door"');
    assertEquals(mute.code, 2, mute.stderr);
  } finally {
    await sb.cleanup();
  }
});

Deno.test("a guard whose _guard.sh is missing lets the call through, saying so on one line", async () => {
  const sb = await sandbox();
  try {
    const repo = await makeRepo(sb, { mode: "auto" });
    const bare = join(sb.dir, "bare");
    await Deno.mkdir(bare);
    for (const [hook, harness, fixture] of GUARDS) {
      await Deno.copyFile(join(HOOKS_DIR, hook), join(bare, hook));
      const r = await runHook(sb, hook, harness, await payload(harness, fixture, { cwd: repo }), {
        hooksDir: bare,
      });
      assertEquals([r.code, r.stdout], [0, ""], `${hook} ${harness}: ${r.stderr}`);
      assertEquals(r.stderr.split("\n").length, 2, r.stderr);
      assertEquals(r.stderr.includes("_guard.sh is missing"), true, r.stderr);
      assertEquals(r.stderr.includes("specnaut upgrade"), true, r.stderr);
    }
  } finally {
    await sb.cleanup();
  }
});

/** A refused call of each guard, carrying wrongly typed fields of the other harness's shape. */
const OTHER_SHAPE: ReadonlyArray<
  [hook: string, harness: Harness, fixture: string, extra: (repo: string) => object]
> = [
  ["guard-dispatch-model.sh", "claude", "pre_tool_use_agent", () => ({
    turn_id: 7,
    agent_id: [],
    tool_input: { subagent_type: "architect-expert", model: "haiku", agent_type: 7 },
  })],
  ["guard-dispatch-model.sh", "codex", "pre_tool_use_spawn_agent", () => ({
    permission_mode: {},
    tool_input: { agent_type: "architect-expert", model: "m", subagent_type: 7 },
  })],
  ["protect-generated.sh", "claude", "pre_tool_use_edit", (repo) => ({
    session_id: 7,
    tool_input: { file_path: `${repo}/.specnaut/installed.lock`, command: 7 },
  })],
  ["protect-generated.sh", "codex", "pre_tool_use_apply_patch", (repo) => ({
    hook_event_name: [],
    tool_input: {
      command:
        `*** Begin Patch\n*** Update File: ${repo}/.specnaut/installed.lock\n*** End Patch\n`,
      file_path: 7,
      notebook_path: {},
    },
  })],
];

Deno.test("a guard refuses on the fields its decision reads, whatever type the others have", async () => {
  const sb = await sandbox();
  try {
    const repo = await makeRepo(sb, { mode: "auto" });
    for (const [hook, harness, fixture, extra] of OTHER_SHAPE) {
      const r = await runHook(
        sb,
        hook,
        harness,
        await payload(harness, fixture, {
          cwd: repo,
          ...extra(repo),
        }),
      );
      assertEquals(r.code, 2, `${hook} ${harness}: ${r.stderr}`);
    }
  } finally {
    await sb.cleanup();
  }
});

Deno.test("a guard whose _clean-path.sh is missing lets the call through, saying so on one line", async () => {
  const sb = await sandbox();
  try {
    const repo = await makeRepo(sb);
    const bare = join(sb.dir, "bare");
    await Deno.mkdir(bare);
    for (const f of ["guard-dispatch-model.sh", "_guard.sh", "_agents.txt"]) {
      await Deno.copyFile(join(HOOKS_DIR, f), join(bare, f));
    }
    const input = await payload("claude", "pre_tool_use_agent", {
      cwd: repo,
      tool_name: "Agent",
      tool_input: { subagent_type: "architect-expert", model: "haiku" },
    });
    const r = await runHook(sb, "guard-dispatch-model.sh", "claude", input, { hooksDir: bare });
    assertSkipped(r, "guard-dispatch-model", /_clean-path\.sh is missing - run specnaut upgrade/);
  } finally {
    await sb.cleanup();
  }
});
