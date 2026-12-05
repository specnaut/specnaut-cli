import { assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

/**
 * cli#845 — `upgrade` migrates from the previous major only. A project an older
 * release wrote is refused before anything is read or written, and told which
 * release's `upgrade` to run first.
 */

async function run(args: string[], cwd: string) {
  const { code, stdout, stderr } = await new Deno.Command("deno", {
    args: ["run", "--allow-read", "--allow-write", "--allow-run", "--allow-env", MAIN, ...args],
    cwd,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);
  return { code, out: decode(stdout) + decode(stderr) };
}

Deno.test("upgrade refuses a project written before the previous major, and changes nothing", async () => {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-oldest-major-" });
  try {
    const init = await run(
      ["init", "--here", "--no-git", "--ai", "claude", "--backlog", "local"],
      dir,
    );
    assertEquals(init.code, 0, init.out);
    const lockPath = join(dir, ".specnaut/installed.lock");
    const lock = (await Deno.readTextFile(lockPath))
      .replace(/^templates_version: .*$/m, "templates_version: 8.0.1");
    await Deno.writeTextFile(lockPath, lock);
    const router = join(dir, ".claude/skills/task/SKILL.md");
    await Deno.writeTextFile(router, "stale\n");

    const up = await run(["upgrade"], dir);
    assertEquals(up.code, 2, up.out);
    assertStringIncludes(up.out, "templates 8.0.1");
    assertStringIncludes(up.out, "install specnaut 9.x, run `specnaut upgrade`");
    assertEquals(await Deno.readTextFile(lockPath), lock, "the lock was rewritten");
    assertEquals(await Deno.readTextFile(router), "stale\n", "a file was written");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
