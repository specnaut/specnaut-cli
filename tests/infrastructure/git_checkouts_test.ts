import { assertEquals } from "@std/assert";
import { entryUnsafe, treeTops } from "../../src/infrastructure/git_path.ts";
import { inTrees } from "../scripts/tree_tops_fixture.ts";

/**
 * The checkouts of one repository as the binary finds them, on the platform that runs the test,
 * Windows included: git for Windows writes the paths of `gitdir:` and a work tree's `gitdir` with
 * forward slashes (`C:/…`), which the scripts' table (tests/scripts/tree_tops_test.ts) never
 * meets, as Windows runners skip it. The layout is that table's, its paths written so.
 */

/** `p` as git for Windows spells a path in its files: forward slashes. */
const gitSpelling = (p: string) => p.replaceAll("\\", "/");

Deno.test("from a linked work tree, written with forward slashes, the main checkout and its sibling are the tree", () =>
  inTrees((t) => {
    const tops = treeTops(t.at("wt"));
    const real = (p: string) => Deno.realPathSync(p);
    assertEquals(tops.map(real).sort(), ["main", "sib", "wt"].map((n) => real(t.at(n))).sort());
    const why = ["main", "sib", "wt", "out"].map((n) => entryUnsafe(t.at(n, "bin"), tops));
    assertEquals(why, [...Array(3).fill("is inside the repository"), undefined]);
    return Promise.resolve();
  }, gitSpelling));
