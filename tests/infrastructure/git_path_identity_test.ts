import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { entryInTree } from "../../src/infrastructure/git_path.ts";

/**
 * A PATH entry is in the tree when a folder it names is the tree's top, compared by device and
 * file id (cli#880). Deno hands Windows' 64-bit file index over as a JS number: NTFS keeps a
 * reuse count in its top 16 bits, so past 2^53 the low bits, the record a folder sits in, are
 * rounded away, and folders made one after the other share one number. These cases stat the real
 * folders and report the id as Deno would there, so they run on every platform.
 */

/** An NTFS file index — reuse count 40, record `record` — as Deno reads it into a number. */
const ntfsIndex = (record: bigint) => Number((40n << 48n) | record);

/** The real folder's stat, its file id as Deno would read two neighbours' on Windows: one number. */
const rounded = (p: string) => ({ ...Deno.statSync(p), ino: ntfsIndex(1000n) });

/** `fn` given `repo` (the tree's top, holding `bin`) and its sibling `outside`, made in turn. */
async function siblings(fn: (repo: string, outside: string) => void) {
  const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "identity-" }));
  try {
    for (const name of ["repo", join("repo", "bin"), "outside"]) await Deno.mkdir(join(tmp, name));
    fn(join(tmp, "repo"), join(tmp, "outside"));
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
}

Deno.test("two NTFS records side by side read as one number past 2^53", () => {
  assertEquals(ntfsIndex(1000n), ntfsIndex(1001n));
});

Deno.test("a folder whose rounded file id is the top's is not in the tree", () =>
  siblings((repo, outside) => {
    assertEquals(entryInTree(outside, repo, Deno.build.os, rounded), undefined);
  }));

Deno.test("a folder in the tree is in it still when its file id is rounded", () =>
  siblings((repo) => {
    assertEquals(
      entryInTree(join(repo, "bin"), repo, Deno.build.os, rounded),
      "is inside the repository",
    );
  }));
