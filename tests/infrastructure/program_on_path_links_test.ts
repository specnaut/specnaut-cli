import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { programOnPath } from "../../src/infrastructure/program_on_path.ts";
import { MAX_LINKS } from "../../src/infrastructure/program_resolve.ts";

/**
 * A program found on the PATH through links is started at the file the links lead to, and only
 * when no link on the way, nor that file, is inside the tree, and the file has the name looked up:
 * a link in the tree points wherever a branch says. Read on a real folder: a tree (with `.git`),
 * a kept `bin` outside it, and an `out` folder holding a real program of each name.
 */

const POSIX = Deno.build.os !== "windows";

type Layout = { tmp: string; tree: string; bin: string; out: string };

/** `fn` given a fresh layout, removed after it. */
function inLayout(name: string, fn: (l: Layout) => Promise<void>): void {
  Deno.test({
    name,
    ignore: !POSIX,
    fn: async () => {
      const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "program-links-" }));
      const [tree, bin, out] = ["tree", "bin", "out"].map((d) => join(tmp, d));
      for (const dir of [join(tree, ".git"), join(tree, "tools"), bin, out]) {
        await Deno.mkdir(dir, { recursive: true });
      }
      for (const file of [join(out, "gh"), join(tree, "gh")]) {
        await Deno.writeTextFile(file, "#!/bin/sh\n", { mode: 0o755 });
      }
      try {
        await fn({ tmp, tree, bin, out });
      } finally {
        await Deno.remove(tmp, { recursive: true });
      }
    },
  });
}

/** `gh` looked up on `bin` alone, judged against `tree`. */
const lookup = ({ bin, tree }: Layout) =>
  programOnPath("gh", { kept: bin, dropped: undefined, top: tree });

inLayout("a link pointing out of the tree is started at the file it leads to", async (l) => {
  await Deno.symlink(join(l.out, "gh"), join(l.bin, "gh"));
  assertEquals(lookup(l), { program: join(l.out, "gh"), refused: undefined });
});

inLayout("a kept folder's link into the tree is refused, and the refusal says so", async (l) => {
  await Deno.symlink(join(l.tree, "gh"), join(l.bin, "gh"));
  assertEquals(lookup(l), {
    refused: { entry: join(l.tree, "gh"), why: "is inside the repository" },
  });
});

inLayout("a link inside the tree on the way is refused, wherever the chain ends", async (l) => {
  await Deno.symlink(join(l.out, "gh"), join(l.tree, "tools", "gh"));
  await Deno.symlink(join(l.tree, "tools", "gh"), join(l.bin, "gh"));
  assertEquals(lookup(l), {
    refused: { entry: join(l.tree, "tools", "gh"), why: "is a link inside the repository" },
  });
});

inLayout("a link to a program of another name is refused", async (l) => {
  await Deno.symlink("/bin/sh", join(l.bin, "gh"));
  assertEquals(lookup(l).program, undefined);
  assertEquals(lookup(l).refused?.why, 'resolves to "/bin/sh", a program of another name');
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
