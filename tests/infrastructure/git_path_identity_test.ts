import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { entryInTree } from "../../src/infrastructure/git_path.ts";
import { SYSTEM_FOLDERS } from "../../src/infrastructure/same_folder.ts";
import { ntfsIndex, roundedStat } from "../helpers/rounded_file_id.ts";

/**
 * A PATH entry is in the tree when a folder it names is the tree's top, compared by device and
 * file id (cli#880). Deno hands Windows' 64-bit file index over as a JS number: NTFS keeps a
 * reuse count in its top 16 bits, so past 2^53 the low bits, the record a folder sits in, are
 * rounded away, and folders made one after the other share one number. These cases stat the real
 * folders and report the id as Deno would there, so they run on every platform.
 */

/** The system's folders, every file id reported rounded. */
const ROUNDED = { ...SYSTEM_FOLDERS, stat: roundedStat };

/** `fn` given `repo` (the tree's top, holding `bin`) and its sibling `outside`, made in turn. */
async function siblings(fn: (repo: string, outside: string, tmp: string) => void) {
  const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "identity-" }));
  try {
    for (const name of ["repo", join("repo", "bin"), "outside"]) await Deno.mkdir(join(tmp, name));
    fn(join(tmp, "repo"), join(tmp, "outside"), tmp);
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
}

Deno.test("a folder whose rounded file id is the top's is not in the tree", () =>
  siblings((repo, outside) => {
    assertEquals(entryInTree(outside, [repo], Deno.build.os, ROUNDED), undefined);
  }));

Deno.test("a folder in the tree is in it still when its file id is rounded", () =>
  siblings((repo) => {
    assertEquals(
      entryInTree(join(repo, "bin"), [repo], Deno.build.os, ROUNDED),
      "is inside the repository",
    );
  }));

const INSIDE = "is inside the repository";
const WINDOWS = { ignore: Deno.build.os !== "windows" };

/** A link outside the tree to its `bin`, judged with rounded ids: the link resolves into it. */
function linkedIn(type?: "junction") {
  return siblings((repo, _outside, tmp) => {
    const link = join(tmp, "link");
    Deno.symlinkSync(join(repo, "bin"), link, type === undefined ? undefined : { type });
    assertEquals(entryInTree(link, [repo], Deno.build.os, ROUNDED), INSIDE);
  });
}

Deno.test({
  name: "a link outside the tree to a folder in it is in it when file ids are rounded",
  ignore: Deno.build.os === "windows", // symlinks need a privilege Windows runners lack
  fn: () => linkedIn(),
});

Deno.test({
  ...WINDOWS,
  name: "a junction outside the tree to a folder in it is in it when file ids are rounded",
  fn: () => linkedIn("junction"),
});

Deno.test({
  ...WINDOWS,
  name: "the top spelled in another case is the top when file ids are rounded",
  fn: () =>
    siblings((repo, outside) => {
      const top = join(repo, "..", "REPO");
      assertEquals(entryInTree(join(repo, "bin"), [top], "windows", ROUNDED), INSIDE);
      assertEquals(entryInTree(outside, [top], "windows", ROUNDED), undefined);
    }),
});

/** Rounded ids, and the top's path refused this process: nothing names the top. */
const unresolvedTop = (repo: string) => ({
  ...ROUNDED,
  realPath: (p: string) => {
    if (p === repo) throw new Deno.errors.PermissionDenied(`realpath ${p}`);
    return Deno.realPathSync(p);
  },
});

Deno.test("a top neither its rounded id nor its path names counts every folder in", () =>
  siblings((repo, outside) => {
    const fs = unresolvedTop(repo);
    assertEquals(entryInTree(join(repo, "bin"), [repo], Deno.build.os, fs), INSIDE);
    assertEquals(entryInTree(outside, [repo], Deno.build.os, fs), INSIDE);
  }));

Deno.test("a top that is not there holds nothing: a folder elsewhere is kept", () =>
  siblings((repo, outside) => {
    const gone = join(repo, "..", "gone");
    assertEquals(entryInTree(outside, [gone], Deno.build.os, ROUNDED), undefined);
  }));

/**
 * Rounded ids, and `alias` listed as `repo` is: the same folder under a second mount or share
 * name, which resolves to a path of its own.
 */
const aliasOf = (repo: string, alias: string) => ({
  ...ROUNDED,
  readDir: (p: string) => Deno.readDirSync(p === alias ? repo : p),
});

Deno.test("a second name for the top, listed as the top is, is the top when ids are rounded", () =>
  siblings((repo, outside) => {
    assertEquals(entryInTree(outside, [repo], Deno.build.os, aliasOf(repo, outside)), INSIDE);
  }));

Deno.test("a folder sharing the top's rounded id that cannot be listed counts in", () =>
  siblings((repo, outside) => {
    const fs = {
      ...ROUNDED,
      readDir: (p: string) => {
        if (p === outside) throw new Deno.errors.PermissionDenied(`readdir ${p}`);
        return Deno.readDirSync(p);
      },
    };
    assertEquals(entryInTree(outside, [repo], Deno.build.os, fs), INSIDE);
  }));

Deno.test("a folder listed as the top is, on another rounded id, is not the top", () =>
  siblings((repo, outside) => {
    const elsewhere = (p: string) => ({ ...roundedStat(p), ino: ntfsIndex(1n << 20n) });
    const fs = {
      ...aliasOf(repo, outside),
      stat: (p: string) => p === outside ? elsewhere(p) : roundedStat(p),
    };
    assertEquals(entryInTree(outside, [repo], Deno.build.os, fs), undefined);
  }));

Deno.test("a folder holding the top's names as other kinds is not the top", () =>
  siblings((repo, outside) => {
    const asFiles = (e: Deno.DirEntry) => ({ ...e, isDirectory: false, isFile: true });
    const fs = {
      ...ROUNDED,
      readDir: (p: string) =>
        p === outside ? [...Deno.readDirSync(repo)].map(asFiles) : Deno.readDirSync(p),
    };
    assertEquals(entryInTree(outside, [repo], Deno.build.os, fs), undefined);
  }));
