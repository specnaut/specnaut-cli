import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { programOnPath } from "../../src/infrastructure/program_on_path.ts";
import { MAX_LINKS } from "../../src/infrastructure/program_resolve.ts";
import { type Layout, withLayout } from "./program_link_fixture.ts";

const POSIX = Deno.build.os !== "windows";

/** Why a hit whose way passes through the tree is refused: the first folder of it reached. */
const intoTree = ({ tree }: Layout) => `leads to "${tree}", whose folder is inside the repository`;

/**
 * A program found on the PATH through links is started at the file the links lead to, and only
 * when no link on the way, nor that file, is inside the tree, and the file has the name looked up:
 * a link in the tree points wherever a branch says. Read on a real folder: a tree (with `.git`),
 * a kept `bin` outside it, and an `out` folder holding a real program of each name.
 */

/** A test, on POSIX, given a fresh layout with a real `gh` outside the tree. */
function inLayout(name: string, fn: (l: Layout) => Promise<void>): void {
  Deno.test({ name, ignore: !POSIX, fn: () => withLayout(["gh"], fn) });
}

/** `gh` looked up on `bin` alone, judged against `tree`. */
const lookup = ({ bin, tree }: Layout) =>
  programOnPath("gh", { kept: bin, dropped: undefined, top: tree, tops: [tree] });

inLayout("a link pointing out of the tree is started at the file it leads to", async (l) => {
  await Deno.symlink(join(l.out, "gh"), join(l.bin, "gh"));
  assertEquals(lookup(l), { program: join(l.out, "gh"), refused: undefined });
});

inLayout("a kept folder's link into the tree is refused, and the refusal says so", async (l) => {
  await Deno.writeTextFile(join(l.tree, "gh"), "#!/bin/sh\n", { mode: 0o755 });
  await Deno.symlink(join(l.tree, "gh"), join(l.bin, "gh"));
  assertEquals(lookup(l), {
    refused: { entry: join(l.bin, "gh"), why: intoTree(l) },
  });
});

inLayout("a link inside the tree on the way is refused, wherever the chain ends", async (l) => {
  await Deno.symlink(join(l.out, "gh"), join(l.tree, "tools", "gh"));
  await Deno.symlink(join(l.tree, "tools", "gh"), join(l.bin, "gh"));
  assertEquals(lookup(l), {
    refused: { entry: join(l.bin, "gh"), why: intoTree(l) },
  });
});

inLayout("a link to a program of another name is refused", async (l) => {
  await Deno.symlink("/bin/sh", join(l.bin, "gh"));
  assertEquals(lookup(l).program, undefined);
  // Where the system's own links lead (`/bin` to `/usr/bin`, `sh` to `dash`), the file named.
  const to = Deno.realPathSync("/bin/sh");
  assertEquals(lookup(l).refused?.why, `resolves to "${to}", a program of another name`);
});

inLayout(`a chain of more than ${MAX_LINKS} links is refused`, async (l) => {
  let to = join(l.out, "gh");
  for (let i = 0; i < MAX_LINKS; i++) {
    await Deno.symlink(to, join(l.out, `l${i}`));
    to = join(l.out, `l${i}`);
  }
  await Deno.symlink(to, join(l.bin, "gh"));
  assertEquals(lookup(l).refused, {
    entry: join(l.bin, "gh"),
    why: `is reached through more than ${MAX_LINKS} links`,
  });
  // A chain within every kernel's own limit (macOS stops at 32) is followed.
  await Deno.remove(join(l.bin, "gh"));
  await Deno.symlink(join(l.out, "l29"), join(l.bin, "gh"));
  assertEquals(lookup(l).program, join(l.out, "gh"), "31 links are followed");
});

inLayout("a dangling link is not taken, and its spelling never stands in for it", async (l) => {
  await Deno.symlink(join(l.out, "gone"), join(l.bin, "gh"));
  assertEquals(lookup(l), { refused: undefined });
});

inLayout(
  "a link through a folder link inside the tree is refused, though it leads out",
  async (l) => {
    // `<tree>/d` is a link to a folder outside: `<tree>/d/gh` is no link itself, but its folder is
    // the tree's, and a branch says where it points.
    await Deno.mkdir(join(l.tmp, "other"));
    await Deno.writeTextFile(join(l.tmp, "other", "gh"), "#!/bin/sh\n", { mode: 0o755 });
    await Deno.symlink(join(l.tmp, "other"), join(l.tree, "d"));
    await Deno.symlink(join(l.tree, "d", "gh"), join(l.bin, "gh"));
    const { program, refused } = lookup(l);
    assertEquals([program, refused?.entry], [undefined, join(l.bin, "gh")]);
    assertEquals(refused?.why, intoTree(l));
  },
);

inLayout("a relative link is followed as the kernel would, never by its spelling", async (l) => {
  // Spelled, `../out/d/../gh` is `out/gh`; followed, `out/d` is the tree's `sub`, and its `..`
  // the tree, whose `gh` is a link out.
  await Deno.mkdir(join(l.tree, "sub"));
  await Deno.symlink(join(l.tree, "sub"), join(l.out, "d"));
  await Deno.symlink(join(l.out, "gh"), join(l.tree, "gh"));
  await Deno.symlink("../out/d/../gh", join(l.bin, "gh"));
  const { program, refused } = lookup(l);
  assertEquals(program, undefined);
  assertEquals(refused, { entry: join(l.bin, "gh"), why: intoTree(l) });
});
