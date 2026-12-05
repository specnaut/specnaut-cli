import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { exists } from "@std/fs/exists";
import { fromFileUrl, join } from "@std/path";

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

/**
 * cli#847 — the `/ship` skill is `/release` now, because Claude Code's
 * built-in `/ship` shadows it. A project installed before the rename has the
 * skill's router and phases under `skills/ship/`; `upgrade` moves every one of
 * them to `skills/release/` as ONE event, so an untouched copy takes the
 * update and a customised one arrives at the address the agent reads, and is
 * named.
 *
 * The assertions are on CONTENT at the new address and on what the run says:
 * a customised file left behind at `skills/ship/` keeps its bytes but is never
 * read again, and an upgrade that does that while reporting success is the
 * failure this exists to prevent.
 */

const NEW_ROOT = ".claude/skills/release/";
const OLD_ROOT = ".claude/skills/ship/";
const DOCS = ["SKILL.md", "phases/tag.md", "phases/release.md"];

/** A string only the planted customisation can produce. */
const USER_EDIT = "NEVER PUBLISH ON A FRIDAY — house rule, do not remove";

async function runSpecnaut(args: string[], cwd: string) {
  const { code, stdout, stderr } = await new Deno.Command("deno", {
    args: ["run", "--allow-read", "--allow-write", "--allow-run", "--allow-env", MAIN, ...args],
    cwd,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);
  return { code, stdout: decode(stdout), stderr: decode(stderr) };
}

/**
 * A project as it stood before the rename: every document of the skill at
 * `skills/ship/`, the lock keyed there with the vanilla hashes, nothing at
 * `skills/release/`. `customise` appends an edit to the router only.
 */
async function projectBeforeRename(dir: string, opts: { customise: boolean }): Promise<void> {
  const init = await runSpecnaut(
    ["init", "--here", "--no-git", "--ai", "claude", "--backlog", "local"],
    dir,
  );
  assertEquals(init.code, 0, `init failed: ${init.stderr}`);
  await Deno.mkdir(join(dir, OLD_ROOT, "phases"), { recursive: true });
  for (const doc of DOCS) await Deno.rename(join(dir, NEW_ROOT, doc), join(dir, OLD_ROOT, doc));
  await Deno.remove(join(dir, NEW_ROOT), { recursive: true });
  if (opts.customise) {
    const router = join(dir, OLD_ROOT, "SKILL.md");
    await Deno.writeTextFile(router, `${await Deno.readTextFile(router)}\n${USER_EDIT}\n`);
  }
  // A project addendum at the old skill's address.
  await Deno.mkdir(join(dir, ".specnaut/addenda/ship"), { recursive: true });
  await Deno.writeTextFile(
    join(dir, ".specnaut/addenda/ship/tag.md"),
    "Run the migration check.\n",
  );
  const lockPath = join(dir, ".specnaut/installed.lock");
  const lock = await Deno.readTextFile(lockPath);
  await Deno.writeTextFile(lockPath, lock.replaceAll(`  ${NEW_ROOT}`, `  ${OLD_ROOT}`));
}

/** The bytes `init` writes for a document today. */
async function vanilla(doc: string): Promise<string> {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-rename-ref-" });
  try {
    const init = await runSpecnaut(
      ["init", "--here", "--no-git", "--ai", "claude", "--backlog", "local"],
      dir,
    );
    assertEquals(init.code, 0, `init failed: ${init.stderr}`);
    return await Deno.readTextFile(join(dir, NEW_ROOT, doc));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("upgrade moves an untouched ship skill to release, every document of it", async () => {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-skill-rename-clean-" });
  try {
    await projectBeforeRename(dir, { customise: false });
    const up = await runSpecnaut(["upgrade"], dir);
    assertEquals(up.code, 0, `upgrade failed: ${up.stderr}\n${up.stdout}`);

    for (const doc of DOCS) {
      assertEquals(
        await Deno.readTextFile(join(dir, NEW_ROOT, doc)),
        await vanilla(doc),
        `${NEW_ROOT}${doc} is not the shipped document`,
      );
    }
    assertEquals(await exists(join(dir, OLD_ROOT)), false, "skills/ship/ survived the upgrade");
    const lock = await Deno.readTextFile(join(dir, ".specnaut/installed.lock"));
    assert(!lock.includes(OLD_ROOT), "the lock still tracks skills/ship/");
    for (const doc of DOCS) assertStringIncludes(lock, `  ${NEW_ROOT}${doc}:`);
    assertEquals(
      await Deno.readTextFile(join(dir, ".specnaut/addenda/release/tag.md")),
      "Run the migration check.\n",
      "the addendum stayed at an address no router reads",
    );
    assertEquals(await exists(join(dir, ".specnaut/addenda/ship/tag.md")), false);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("upgrade carries a customised ship skill to release, and says so", async () => {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-skill-rename-custom-" });
  try {
    await projectBeforeRename(dir, { customise: true });
    const up = await runSpecnaut(["upgrade"], dir);
    assertEquals(up.code, 0, `upgrade failed: ${up.stderr}\n${up.stdout}`);

    assertStringIncludes(
      await Deno.readTextFile(join(dir, NEW_ROOT, "SKILL.md")),
      USER_EDIT,
      "the customisation did not travel to the router the agent reads",
    );
    assertEquals(await exists(join(dir, OLD_ROOT)), false, "skills/ship/ survived the upgrade");
    const output = up.stdout + up.stderr;
    assertStringIncludes(
      output,
      `your edits to ${OLD_ROOT}SKILL.md moved to ${NEW_ROOT}SKILL.md`,
      "the move of a customised file was not reported",
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
