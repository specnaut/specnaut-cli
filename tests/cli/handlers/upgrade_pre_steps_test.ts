import { assertEquals, assertNotEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { runPreSteps } from "../../../src/cli/handlers/upgrade_pre_steps.ts";

// The backend rename is `specnaut upgrade`'s first step, before any template is
// rendered. Asserted on the step alone, on files the lock serializer would never
// write (a comment, an unsorted key, odd spacing): bytes kept here are the text
// rewrite's work, not a re-serialized lock.

const OLD_LOCK = [
  "# written by hand",
  "version: 2",
  "harness: claude",
  "templates_version: 10.3.0",
  "backlog_backend:   cloud    # the old name",
  "version_scheme: semver",
  "spec_backend: 'cloud'",
  "entries: {}",
  "",
].join("\n");

const OLD_CONFIG = '# header\nbackend: cloud\napi_url: ""\nproject_key: "ACME"\n';

async function withOldProject(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-pre-steps-" });
  try {
    await Deno.mkdir(join(dir, ".specnaut"));
    await Deno.writeTextFile(join(dir, ".specnaut/installed.lock"), OLD_LOCK);
    await Deno.writeTextFile(join(dir, ".specnaut/backlog-config.yml"), OLD_CONFIG);
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

async function captured(fn: () => Promise<number>): Promise<{ code: number; out: string }> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...a: unknown[]) => lines.push(a.join(" "));
  try {
    return { code: await fn(), out: lines.join("\n") };
  } finally {
    console.log = original;
  }
}

Deno.test("the pre-step rewrites the lock's backend values and nothing else in it", async () => {
  await withOldProject(async (dir) => {
    const { code, out } = await captured(() =>
      runPreSteps(dir, { dryRun: false, force: false, backlog: null })
    );
    assertEquals(code, 0);
    assertEquals(
      await Deno.readTextFile(join(dir, ".specnaut/installed.lock")),
      OLD_LOCK.replace("backlog_backend:   cloud", "backlog_backend:   project")
        .replace("spec_backend: 'cloud'", "spec_backend: 'project'"),
    );
    assertEquals(
      await Deno.readTextFile(join(dir, ".specnaut/backlog-config.yml")),
      OLD_CONFIG.replace("backend: cloud", "backend: project"),
    );
    assertStringIncludes(out, "renamed backend cloud → project");
    assertStringIncludes(out, ".specnaut/installed.lock (backlog_backend, spec_backend)");
    // No temporary file is left beside the lock.
    const left = [...Deno.readDirSync(join(dir, ".specnaut"))].map((e) => e.name).sort();
    assertEquals(left, ["backlog-config.yml", "installed.lock"]);
  });
});

Deno.test("under --dry-run the pre-step says what it would rename and writes nothing", async () => {
  await withOldProject(async (dir) => {
    const { code, out } = await captured(() =>
      runPreSteps(dir, { dryRun: true, force: false, backlog: null })
    );
    assertEquals(code, 0);
    assertStringIncludes(out, "would rename backend cloud → project");
    assertEquals(await Deno.readTextFile(join(dir, ".specnaut/installed.lock")), OLD_LOCK);
    assertEquals(await Deno.readTextFile(join(dir, ".specnaut/backlog-config.yml")), OLD_CONFIG);
  });
});

Deno.test("the rewritten lock replaces the old one whole: never written in place", async () => {
  await withOldProject(async (dir) => {
    const lock = join(dir, ".specnaut/installed.lock");
    const before = (await Deno.stat(lock)).ino;
    await captured(() => runPreSteps(dir, { dryRun: false, force: false, backlog: null }));
    const after = (await Deno.stat(lock)).ino;
    // A temp file renamed over the lock is a new inode; an interrupted in-place
    // write would leave a half-written lock. Windows reports no inode: nothing to compare.
    if (before !== null && after !== null) assertNotEquals(after, before);
  });
});
