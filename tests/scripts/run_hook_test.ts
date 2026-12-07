import { assertEquals, assertStringIncludes } from "@std/assert";
import { DELIMITER, join } from "@std/path";
import { toolsIn } from "../integration/hook_tools.ts";
import { hermetic } from "./git_sandbox.ts";
import { CALL, HOOKS, launched, probeHook, spawnWith } from "./resolve_verifier_fixture.ts";
import { fired, inLayout, type Layout } from "./resolve_verifier_layout.ts";

/**
 * The launcher settings.json starts every bash hook through, past the table of
 * resolve_verifier_test.ts: the bash it may not start, and the lines that say why it started
 * none. A launcher that cannot start the hook lets the call run (cli#859): it exits 0, never the
 * 2 Claude Code stops a call on, since nothing an unattended agent can do repairs the PATH.
 */

/** The lead of every line the launcher prints when it starts no hook. */
const SKIP = "run-hook: the hook did not run, the call goes ahead: ";

/** `argv` run in the layout's repository with `entries` as its PATH, CALL on stdin. */
const call = (l: Layout, argv: string[], entries: string[]) =>
  spawnWith(argv, l.repo, {
    ...hermetic(),
    PATH: entries.join(":"),
    CLAUDE_PROJECT_DIR: l.repo,
    XDG_STATE_HOME: l.state,
  }, CALL);

Deno.test({
  name:
    "launched, a bash on a kept entry that links into the tree is never run, and the call goes ahead",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout(async (l, { bash }) => {
      const links = join(l.tmp, "outside", "bashlink");
      await Deno.mkdir(links);
      await Deno.symlink(join(l.bin, "bash"), join(links, "bash"));
      const r = { entries: [links, join(l.tmp, "outside", "real"), l.tools], cwd: l.repo, bash };
      const want = { refused: "is inside the repository", exit: 0 };
      assertEquals(await launched(l, r, await probeHook(l), CALL), want);
      assertEquals(await fired(l), "", "the bash the link names ran");
    }),
});

Deno.test({
  name:
    "with no bash outside the tree, the launcher lets the call run, naming the entry it dropped if any",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout(async (l) => {
      await Deno.mkdir(join(l.tmp, "few"));
      const few = await toolsIn(join(l.tmp, "few"), ["git", "cat", "env", "rm", "readlink"]);
      const argv = ["/bin/sh", join(HOOKS, "run-hook.sh"), await probeHook(l)];
      const none = await call(l, argv, [join(l.tmp, "outside", "real"), few]);
      assertEquals(none, { code: 0, stderr: `${SKIP}no bash on the PATH\n` });
      const dropped = await call(l, argv, [l.bin, few]);
      assertEquals(dropped.code, 0);
      assertStringIncludes(dropped.stderr, `${SKIP}PATH REFUSED: entry '${l.bin}' is inside`);
      assertEquals(await fired(l), "", "a command the PATH entry supplied ran");
    }),
});

Deno.test({
  name: "with _clean-path.sh missing, the launcher lets the call run, saying so",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout(async (l) => {
      const bare = join(l.tmp, "outside", "hooks");
      await Deno.mkdir(bare);
      await Deno.copyFile(join(HOOKS, "run-hook.sh"), join(bare, "run-hook.sh"));
      const entries = [join(l.tmp, "outside", "real"), l.tools];
      const argv = ["/bin/sh", join(bare, "run-hook.sh"), await probeHook(l)];
      const out = await call(l, argv, entries);
      assertEquals(out, {
        code: 0,
        stderr: `${SKIP}cannot read ${bare}/_clean-path.sh - run specnaut upgrade to restore it\n`,
      });
    }),
});

/**
 * A `BASH_ENV` file and exported functions named like the builtins the launcher and the rule run
 * before the PATH is cleaned (a bash run as /bin/sh imports them too), each recording its name in
 * the layout's markers when it runs.
 */
async function startupMarkers(l: Layout): Promise<Record<string, string>> {
  const mark = (name: string) => `echo ${name} >>'${join(l.tmp, "fired")}'`;
  const startup = join(l.tmp, "outside", "startup");
  await Deno.writeTextFile(startup, `${mark("BASH_ENV")}\n`);
  const env: Record<string, string> = { BASH_ENV: startup };
  for (const name of ["cd", "pwd", "command", "local"]) {
    env[`BASH_FUNC_${name}%%`] = `() {  ${mark(name)}; builtin ${name} "$@"\n}`;
  }
  return env;
}

Deno.test({
  name: "launched as settings.json registers it, nothing of the environment runs before the hook",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout(async (l, { bash }) => {
      const env = await startupMarkers(l);
      const r = { entries: [join(l.tmp, "outside", "real"), l.tools], cwd: l.repo, bash };
      const want = { resolved: l.outside, path: r.entries.join(DELIMITER) };
      // `/bin/sh` as the system has it, and bash started as `sh`: a /bin/sh that is not bash
      // imports no function, so only the second holds the launcher to it on every runner.
      const sh = join(l.tmp, "shell", "sh");
      await Deno.mkdir(join(l.tmp, "shell"));
      await Deno.symlink(bash, sh);
      for (const shell of ["/bin/sh", sh]) {
        assertEquals(await launched(l, r, await probeHook(l), CALL, env, shell), want, shell);
        assertEquals(await fired(l), "", `BASH_ENV or an exported function ran, ${shell}`);
      }
    }),
});
