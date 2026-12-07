import { assertEquals, assertStringIncludes } from "@std/assert";
import { DELIMITER, fromFileUrl, join } from "@std/path";
import { HOOK_PATH_RULE } from "../../../src/domain/hook_path_rule.ts";
import {
  HOOKS_DIR,
  makeRepo,
  payload,
  type Run,
  runHook,
  type Sandbox,
  sandbox,
} from "./hook_sandbox.ts";

/**
 * The guards look their commands up on a PATH cleaned by the hooks' rule (`_clean-path.sh`): an
 * entry inside the project is dropped before the first lookup, on Claude Code (the launcher, then
 * `_guard.sh`) and on Codex (the registered command, then `_guard.sh`). Each run plants a `jq`, a
 * `sha256sum` and a `shasum` in such an entry, first on the PATH; the guard must reach the verdict it
 * reaches without them, and none of them may run.
 */

const TEMPLATES = new URL("../../../templates/harness-specific/", import.meta.url);
const LAUNCHER = fromFileUrl(new URL("claude/hooks/run-hook.sh", TEMPLATES));
const CODEX_HOOKS = fromFileUrl(new URL("codex/hooks.json", TEMPLATES));

/** A project with the hooks installed in `.specnaut/hooks`, as `specnaut init` lays them out. */
async function installed(sb: Sandbox): Promise<string> {
  const repo = await makeRepo(sb);
  const hooks = join(repo, ".specnaut", "hooks");
  await Deno.mkdir(hooks, { recursive: true });
  for await (const e of Deno.readDir(HOOKS_DIR)) {
    if (e.isFile) await Deno.copyFile(join(HOOKS_DIR, e.name), join(hooks, e.name));
  }
  return repo;
}

/** The Codex command registered for agent dispatches. */
async function codexCommand(): Promise<string> {
  const json = JSON.parse(await Deno.readTextFile(CODEX_HOOKS));
  return json.hooks.PreToolUse.find((g: { matcher?: string }) => g.matcher === "Agent").hooks[0]
    .command;
}

/** Stubs in `<repo>/bin`, each recording that it ran; the checksum ones print the pinned hash. */
async function plant(sb: Sandbox, repo: string, pinned: string): Promise<string> {
  const bin = join(repo, "bin");
  await Deno.mkdir(bin);
  const fired = join(sb.dir, "fired");
  const stubs: Record<string, string> = {
    jq: "",
    sha256sum: `echo '${pinned}  -'`,
    shasum: `echo '${pinned}  -'`,
  };
  for (const [name, out] of Object.entries(stubs)) {
    const body = `#!/bin/sh\necho ${name} >>'${fired}'\n${out}\nexit 0\n`;
    await Deno.writeTextFile(join(bin, name), body, { mode: 0o755 });
  }
  return bin;
}

async function exec(argv: string[], cwd: string, env: Record<string, string>, input: unknown) {
  const child = new Deno.Command(argv[0], {
    args: argv.slice(1),
    cwd,
    env,
    clearEnv: true,
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const w = child.stdin.getWriter();
  await w.write(new TextEncoder().encode(JSON.stringify(input)));
  await w.close();
  const out = await child.output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

/** A dispatch of a Specnaut agent with a model chosen: refused on both harnesses. */
const DISPATCH = {
  claude: { tool_name: "Agent", tool_input: { subagent_type: "architect-expert", model: "haiku" } },
  codex: { tool_name: "spawn_agent", tool_input: { agent_type: "architect-expert", model: "m" } },
};

/** Runs `argv` with and without the planted entry first on the PATH; returns both runs. */
async function both(
  sb: Sandbox,
  repo: string,
  bin: string,
  argv: string[],
  input: unknown,
): Promise<[Run, Run]> {
  const env = { ...sb.env, CLAUDE_PROJECT_DIR: repo };
  const clean = await exec(argv, repo, env, input);
  const planted = await exec(
    argv,
    repo,
    { ...env, PATH: `${bin}${DELIMITER}${sb.env.PATH}` },
    input,
  );
  return [clean, planted];
}

async function fired(sb: Sandbox): Promise<string> {
  return await Deno.readTextFile(join(sb.dir, "fired")).catch(() => "");
}

Deno.test({
  name: "a guard launched on Claude Code reaches the same verdict with tools planted in the tree",
  ignore: Deno.build.os === "windows", // the stubs need POSIX exec bits
  fn: async () => {
    const sb = await sandbox();
    try {
      const repo = await installed(sb);
      const bin = await plant(sb, repo, "0".repeat(64));
      const hook = join(repo, ".specnaut", "hooks", "guard-dispatch-model.sh");
      const input = { cwd: repo, ...DISPATCH.claude };
      const [clean, planted] = await both(
        sb,
        repo,
        bin,
        ["/bin/sh", LAUNCHER, hook, "claude"],
        input,
      );
      assertEquals(clean.code, 2, clean.stderr);
      assertEquals(planted.code, clean.code, planted.stderr);
      assertStringIncludes(planted.stderr, "is a Specnaut agent");
      assertEquals(await fired(sb), "", "a tool planted in the tree ran");
    } finally {
      await sb.cleanup();
    }
  },
});

Deno.test({
  name: "a guard run by the Codex command reaches the same verdict with tools planted in the tree",
  ignore: Deno.build.os === "windows",
  fn: async () => {
    const sb = await sandbox();
    try {
      const repo = await installed(sb);
      const command = await codexCommand();
      const pinned = /[0-9a-f]{64}/.exec(command)![0];
      const bin = await plant(sb, repo, pinned);
      const input = { cwd: repo, ...DISPATCH.codex };
      const [clean, planted] = await both(sb, repo, bin, ["sh", "-c", command], input);
      assertEquals(clean.code, 2, clean.stderr);
      assertEquals(planted.code, clean.code, planted.stderr);
      assertStringIncludes(planted.stderr, "is a Specnaut agent");
      assertEquals(await fired(sb), "", "a tool planted in the tree ran");
    } finally {
      await sb.cleanup();
    }
  },
});

Deno.test({
  name: "a guard run by its own path cleans the PATH it was given before its first lookup",
  ignore: Deno.build.os === "windows",
  fn: async () => {
    // No launcher and no registered command before it: `_guard.sh` alone drops the entry.
    const sb = await sandbox();
    try {
      const repo = await installed(sb);
      const bin = await plant(sb, repo, "0".repeat(64));
      const hook = join(repo, ".specnaut", "hooks", "guard-dispatch-model.sh");
      const input = await payload("claude", "pre_tool_use_agent", {
        cwd: repo,
        ...DISPATCH.claude,
      });
      const env = { PATH: `${bin}${DELIMITER}${sb.env.PATH}` };
      const r = await runHook(sb, "guard-dispatch-model.sh", "claude", input, { path: hook, env });
      assertEquals(r.code, 2, r.stderr);
      assertStringIncludes(r.stderr, "is a Specnaut agent");
      assertEquals(await fired(sb), "", "a tool planted in the tree ran");
    } finally {
      await sb.cleanup();
    }
  },
});

Deno.test("the guards' copy of the PATH rule is the launcher's, and the Codex command carries its lines", async () => {
  const guards = await Deno.readTextFile(join(HOOKS_DIR, "_clean-path.sh"));
  const launcher = await Deno.readTextFile(
    fromFileUrl(new URL("claude/hooks/_clean-path.sh", TEMPLATES)),
  );
  assertEquals(guards, launcher);
  // A Windows checkout may hold the file with CRLF line ends.
  const lines = guards.replaceAll("\r\n", "\n").split("\n").map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
  assertEquals(HOOK_PATH_RULE, lines.join("\n"));
});
