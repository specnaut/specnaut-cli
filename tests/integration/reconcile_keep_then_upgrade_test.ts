import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { parseLock, serializeLock } from "../../src/domain/installed_lock.ts";
import { sha256Hex } from "../../src/domain/sha256.ts";
import { switchBacklogBackend } from "../../src/cli/handlers/upgrade_backlog_switch.ts";
import { runSpecnaut } from "../helpers/run_specnaut.ts";

/**
 * cli#885: a file kept with `reconcile --accept-current` was overwritten by the next plain
 * `upgrade`, with no backup. Run through `main`, because each half was right on its own terms:
 * `reconcile` recorded the local text's sha, and `upgrade` trusts a file that matches its sha.
 */

const KEPT = ".claude/skills/task/phases/plan.md";
const LOCK = ".specnaut/installed.lock";
const STAGED = `.specnaut/upgrade-staging/${KEPT}`;
const BEHIND = "customized, and behind";
const MINE = "\n<!-- ours -->\n";

async function run(dir: string, ...args: string[]): Promise<string> {
  const { code, stdout, stderr } = await runSpecnaut(args, { cwd: dir });
  assertEquals(code, 0, `${args.join(" ")} failed: ${stderr}`);
  return stdout;
}

/**
 * Gives `rel` the entry `--accept-current` recorded for it up to 11.0.0: the local text's sha,
 * stamped at an instant of its own.
 */
async function plantAffectedEntry(dir: string, rel: string) {
  const lock = parseLock(await Deno.readTextFile(join(dir, LOCK)));
  const entries = new Map(lock.entries).set(rel, {
    sha256: await sha256Hex(await Deno.readTextFile(join(dir, rel))),
    installedAt: "2026-02-02T00:00:00.000Z",
    templatesVersion: "11.0.0",
  });
  await Deno.writeTextFile(join(dir, LOCK), serializeLock({ ...lock, entries }));
}

/** A fresh project whose `KEPT` file carries a local edit, for the length of `fn`. */
async function withEdit(fn: (dir: string, local: string) => Promise<void>) {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-keep-upgrade-" });
  try {
    await run(dir, "init", "--here", "--no-git", "--ai", "claude", "--backlog", "local");
    const local = await Deno.readTextFile(join(dir, KEPT)) + MINE;
    await Deno.writeTextFile(join(dir, KEPT), local);
    await fn(dir, local);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const pending = async (dir: string): Promise<string[]> =>
  JSON.parse(await run(dir, "reconcile", "--status")).pending;

Deno.test("a file kept with --accept-current survives every later plain upgrade", async () => {
  await withEdit(async (dir, local) => {
    await run(dir, "upgrade");
    await run(dir, "reconcile", KEPT, "--accept-current");
    assertEquals(await pending(dir), []);
    for (const n of [1, 2]) {
      const said = await run(dir, "upgrade");
      assertEquals(await Deno.readTextFile(join(dir, KEPT)), local, `upgrade ${n} lost the edit`);
      assert(!said.includes(BEHIND), "upstream has not moved since the review");
    }
  });
});

Deno.test("a kept file survives a newer upstream, which is still offered", async () => {
  await withEdit(async (dir, local) => {
    await run(dir, "upgrade");
    // The review happened under an older release, against an older text than this binary ships.
    const lock = parseLock(await Deno.readTextFile(join(dir, LOCK)));
    await Deno.writeTextFile(
      join(dir, LOCK),
      serializeLock({ ...lock, templatesVersion: "10.0.0" }),
    );
    const shipped = await Deno.readTextFile(join(dir, STAGED));
    await Deno.writeTextFile(join(dir, STAGED), "an older upstream\n");
    await run(dir, "reconcile", KEPT, "--accept-current");

    await run(dir, "upgrade");
    const said = await run(dir, "upgrade");
    assertEquals(await Deno.readTextFile(join(dir, KEPT)), local);
    assertStringIncludes(said, BEHIND);
    assertStringIncludes(said, `specnaut reconcile ${KEPT} --accept-upstream`);
    assertEquals(await pending(dir), [KEPT]);
    assertEquals(await Deno.readTextFile(join(dir, STAGED)), shipped);
  });
});

Deno.test("a lock an affected release wrote costs a backup, never the text", async () => {
  await withEdit(async (dir, local) => {
    await plantAffectedEntry(dir, KEPT);
    const said = await run(dir, "upgrade");
    const updated = await Deno.readTextFile(join(dir, KEPT));
    assert(!updated.includes(MINE), "the entry reads as vanilla, so the file is updated");
    assertEquals(await Deno.readTextFile(join(dir, `${KEPT}.specnaut.bak`)), local);
    assertStringIncludes(said, `${KEPT}: its previous text is in ${KEPT}.specnaut.bak`);

    // Put back as the note says, it is preserved from then on.
    await Deno.writeTextFile(join(dir, KEPT), local);
    await run(dir, "upgrade");
    assertEquals(await Deno.readTextFile(join(dir, KEPT)), local);
  });
});

Deno.test("switching backlog backend over such an entry backs up that file alone", async () => {
  await withEdit(async (dir) => {
    const rel = ".claude/skills/task/backlog.md";
    const local = await Deno.readTextFile(join(dir, rel)) + MINE;
    await Deno.writeTextFile(join(dir, rel), local);
    await plantAffectedEntry(dir, rel);

    const { switched, backups, notes } = await switchBacklogBackend(dir, "github");
    assert(switched);
    assertEquals(await Deno.readTextFile(join(dir, `${rel}.specnaut.bak`)), local);
    assertEquals(notes.length, 1);
    assertStringIncludes(notes[0], `${rel}: its previous text is in ${rel}.specnaut.bak`);
    const overwritten = [...parseLock(await Deno.readTextFile(join(dir, LOCK))).entries.keys()];
    assertEquals(backups.filter((b) => overwritten.includes(b.replace(".specnaut.bak", ""))), [
      `${rel}.specnaut.bak`,
    ]);
  });
});

Deno.test("a retired file with such an entry is removed with a backup, and said", async () => {
  await withEdit(async (dir) => {
    const rel = ".claude/skills/retired/SKILL.md";
    await Deno.mkdir(join(dir, ".claude/skills/retired"));
    await Deno.writeTextFile(join(dir, rel), "kept by the user\n");
    await plantAffectedEntry(dir, rel);

    const said = await run(dir, "upgrade");
    assertEquals(await Deno.readTextFile(join(dir, `${rel}.specnaut.bak`)), "kept by the user\n");
    assertStringIncludes(said, `${rel}: its previous text is in ${rel}.specnaut.bak`);
  });
});
