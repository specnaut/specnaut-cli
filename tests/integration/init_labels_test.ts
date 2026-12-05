import { assertEquals } from "@std/assert";
import { exists } from "@std/fs/exists";
import { fromFileUrl, join } from "@std/path";

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

async function runSpecnaut(
  args: string[],
  opts: { cwd: string },
): Promise<{ code: number; stdout: string; stderr: string }> {
  const p = new Deno.Command("deno", {
    args: [
      "run",
      "--allow-read",
      "--allow-write",
      "--allow-run",
      "--allow-env",
      MAIN,
      ...args,
    ],
    cwd: opts.cwd,
    stdout: "piped",
    stderr: "piped",
  });
  const { code, stdout, stderr } = await p.output();
  return {
    code,
    stdout: new TextDecoder().decode(stdout),
    stderr: new TextDecoder().decode(stderr),
  };
}

async function withTempDir(fn: (dir: string) => Promise<void>) {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-labels-" });
  try {
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("LABELS.md ships, and no labels script does: the labels are created from its commands (cli#846)", async () => {
  await withTempDir(async (parent) => {
    const r = await runSpecnaut(
      ["init", "demo", "--no-git", "--ai", "claude", "--backlog", "local"],
      { cwd: parent },
    );
    assertEquals(r.code, 0, r.stderr);

    assertEquals(
      await exists(join(parent, "demo/.specnaut/scripts/backlog/ensure-labels.sh")),
      false,
    );

    // LABELS.md still ships as a reference (mentions the local-tagging convention).
    assertEquals(
      await exists(join(parent, "demo/.specnaut/LABELS.md")),
      true,
    );
  });
});
