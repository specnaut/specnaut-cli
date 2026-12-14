import { assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { parseLock } from "../../src/domain/installed_lock.ts";

// A project scaffolded before the rename says `backend: cloud` in its
// backlog-config and `cloud` in its lock. `specnaut upgrade` rewrites both to
// `project`, keeps every other byte, says what it rewrote, and a second run
// changes nothing. Driven through the real CLI.

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

async function runSpecnaut(
  args: string[],
  cwd: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const { code, stdout, stderr } = await new Deno.Command("deno", {
    args: ["run", "--allow-read", "--allow-write", "--allow-run", "--allow-env", MAIN, ...args],
    cwd,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const d = new TextDecoder();
  return { code, stdout: d.decode(stdout), stderr: d.decode(stderr) };
}

/** A project initialised on `project`, then wound back to before the rename. */
async function withOldProject(
  fn: (p: { dir: string; cfgPath: string; lockPath: string; linked: string }) => Promise<void>,
): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-upgrade-rename-" });
  try {
    const init = await runSpecnaut(
      [
        "init",
        "--here",
        "--no-git",
        "--ai",
        "claude",
        "--backlog",
        "project",
        "--spec-backend",
        "project",
      ],
      dir,
    );
    assertEquals(init.code, 0, `init failed: ${init.stderr}`);
    const cfgPath = join(dir, ".specnaut/backlog-config.yml");
    const lockPath = join(dir, ".specnaut/installed.lock");
    const linked = (await Deno.readTextFile(cfgPath)).replace(
      /^project_key: .*$/m,
      'project_key: "ACME"    # set by login',
    );
    await Deno.writeTextFile(cfgPath, linked.replace(/^backend: project$/m, "backend: cloud"));
    const oldLock = (await Deno.readTextFile(lockPath))
      .replace(/^backlog_backend: project$/m, "backlog_backend: cloud")
      .replace(/^spec_backend: project$/m, "spec_backend: cloud");
    await Deno.writeTextFile(lockPath, oldLock);
    await fn({ dir, cfgPath, lockPath, linked });
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("upgrade rewrites the pre-rename backend values to project, once", async () => {
  await withOldProject(async ({ dir, cfgPath, lockPath, linked }) => {
    const up = await runSpecnaut(["upgrade", "--force"], dir);
    assertEquals(up.code, 0, `upgrade failed: ${up.stderr}`);
    assertStringIncludes(up.stdout, ".specnaut/backlog-config.yml (backend)");
    assertStringIncludes(up.stdout, ".specnaut/installed.lock (backlog_backend, spec_backend)");

    // Only the backend line moved in the config.
    assertEquals(await Deno.readTextFile(cfgPath), linked);
    const lock = await Deno.readTextFile(lockPath);
    assertEquals(/^backlog_backend: project$/m.test(lock), true, lock);
    assertEquals(/^spec_backend: project$/m.test(lock), true, lock);
    assertEquals(parseLock(lock).backlogBackend, "project");

    const again = await runSpecnaut(["upgrade", "--force"], dir);
    assertEquals(again.code, 0, `second upgrade failed: ${again.stderr}`);
    assertEquals(again.stdout.includes("cloud → project"), false, again.stdout);
    assertEquals(await Deno.readTextFile(cfgPath), linked);
  });
});

Deno.test("upgrade --dry-run on a cloud project says what it would rename, writes neither file", async () => {
  await withOldProject(async ({ dir, cfgPath, lockPath }) => {
    const cfgBefore = await Deno.readTextFile(cfgPath);
    const lockBefore = await Deno.readTextFile(lockPath);
    const dry = await runSpecnaut(["upgrade", "--dry-run"], dir);
    assertEquals(dry.code, 0, `dry-run failed: ${dry.stderr}`);
    assertStringIncludes(dry.stdout, "would rename backend cloud → project");
    assertEquals(await Deno.readTextFile(cfgPath), cfgBefore);
    assertEquals(await Deno.readTextFile(lockPath), lockBefore);
  });
});
