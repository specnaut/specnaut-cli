import { join } from "@std/path";

/**
 * What the program-lookup link tests share: a real folder holding a tree (with `.git` and a
 * `tools` folder), a `bin` outside it, the PATH entry searched, and an `out` folder outside both,
 * holding a real program of each name asked for. Removed after the test.
 */

export type Layout = { tmp: string; tree: string; bin: string; out: string };

export async function withLayout(names: readonly string[], fn: (l: Layout) => Promise<void>) {
  const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "program-links-" }));
  const [tree, bin, out] = ["tree", "bin", "out"].map((d) => join(tmp, d));
  try {
    for (const dir of [join(tree, ".git"), join(tree, "tools"), bin, out]) {
      await Deno.mkdir(dir, { recursive: true });
    }
    for (const name of names) {
      await Deno.writeTextFile(join(out, name), "#!/bin/sh\n", { mode: 0o755 });
    }
    await fn({ tmp, tree, bin, out });
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
}
