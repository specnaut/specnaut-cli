import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { dirname, join } from "@std/path";
import { runSpecnaut } from "../helpers/run_specnaut.ts";

/**
 * `reconcile <path> --accept-upstream` on a file Specnaut only owns a block of. Staging holds the
 * block alone, and it was written over the whole file: the user's own lines were gone from it.
 *
 * `below` starts right after the block: every merge, `upgrade`'s included, drops a blank line there.
 */

const END = "# --- End Specnaut: ";
const EDIT = "# edited inside the block";

async function run(dir: string, ...args: string[]): Promise<string> {
  const { code, stdout, stderr } = await runSpecnaut(args, { cwd: dir });
  assertEquals(code, 0, `${args.join(" ")} failed: ${stderr}`);
  return stdout;
}

for (
  const { ai, path, above, below } of [
    { ai: "claude", path: ".gitignore", above: "my-secrets/\n", below: "my-logs/\n" },
    {
      ai: "codex",
      path: ".codex/config.toml",
      above: 'model = "mine"\n',
      below: "[mine]\nkept = true\n",
    },
  ]
) {
  Deno.test(`--accept-upstream on ${path} replaces Specnaut's block and nothing else`, async () => {
    const dir = await Deno.makeTempDir({ prefix: "specnaut-merge-block-" });
    const file = join(dir, path);
    try {
      await Deno.mkdir(dirname(file), { recursive: true });
      await Deno.writeTextFile(file, above);
      await run(dir, "init", "--here", "--no-git", "--ai", ai, "--backlog", "local");
      const vanilla = await Deno.readTextFile(file) + below;
      assertStringIncludes(vanilla, above);
      const edited = vanilla.replace(END, `${EDIT}\n${END}`);
      assert(edited !== vanilla, "precondition: the file carries a Specnaut block");
      await Deno.writeTextFile(file, edited);

      await run(dir, "upgrade");
      assertEquals(await Deno.readTextFile(file), edited, "the upgrade preserves the edit");
      await run(dir, "reconcile", path, "--accept-upstream");
      assertEquals(await Deno.readTextFile(file), vanilla);
      assertEquals(await Deno.readTextFile(`${file}.specnaut.bak`), edited);

      // The lock agrees with what was written: the next upgrade has nothing to say of it.
      await run(dir, "upgrade");
      assertEquals(await Deno.readTextFile(file), vanilla);
      assertEquals(JSON.parse(await run(dir, "reconcile", "--status")).pending, []);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  });
}

Deno.test("--accept-upstream refuses to give .codex/config.toml a second [agents] table", async () => {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-merge-block-" });
  const path = ".codex/config.toml";
  const file = join(dir, path);
  try {
    await run(dir, "init", "--here", "--no-git", "--ai", "codex", "--backlog", "local");
    const vanilla = await Deno.readTextFile(file);
    await Deno.writeTextFile(file, vanilla.replace(END, `${EDIT}\n${END}`));
    await run(dir, "upgrade");
    // The keys moved to the user's own table, and the block went with them.
    const own = "[agents]\nenabled = false\n";
    await Deno.writeTextFile(file, own);

    const { code, stderr } = await runSpecnaut(["reconcile", path, "--accept-upstream"], {
      cwd: dir,
    });
    assertEquals(code, 2);
    assertStringIncludes(stderr, "already declares an [agents] table");
    assertStringIncludes(stderr, `specnaut reconcile ${path} --accept-current`);
    assertEquals(await Deno.readTextFile(file), own);

    await run(dir, "reconcile", path, "--accept-current");
    assertEquals(await Deno.readTextFile(file), own);
    assertEquals(JSON.parse(await run(dir, "reconcile", "--status")).pending, []);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
