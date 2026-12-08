import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { type Entry, gitFolder, inTrees, judged, put, type Tree } from "./tree_tops_fixture.ts";

/**
 * From a linked work tree or the main checkout, the tree is every checkout of its repository: the
 * main checkout and each work tree git lists, found by reading the `.git` file, `commondir` and
 * the work trees' `gitdir` files with shell builtins, as git is the program being looked up. A
 * PATH entry in any of them is dropped. Each spelling of those files below is judged by every
 * copy of the rule (the hooks'; the landing's under its shell options; a guard's, through
 * `_guard.sh` itself; the Codex command's, under /bin/sh and, where installed, zsh; dash's where
 * installed) and by the binary, which must drop the same entries. A file that is missing,
 * unreadable or malformed adds no checkout to the tops, and an unrelated repository never joins
 * them.
 */

type Case = {
  name: string;
  /** Rewrites the layout's files into the spelling under test; a reason when it cannot here. */
  spell?: (t: Tree) => void | Promise<string | undefined>;
  /** The folder the case runs from, `wt` unless named. */
  from?: string[];
  dropped: Entry[];
};

const ADMIN = ["main", ".git", "worktrees"];

/** `file` made unreadable; a reason when it still reads, as it does for root. */
async function unreadable(file: string): Promise<string | undefined> {
  await Deno.chmod(file, 0);
  const reads = await Deno.readFile(file).then(() => true, (e) => {
    if (e instanceof Deno.errors.PermissionDenied) return false;
    throw e;
  });
  return reads ? "this user reads a file whatever its mode" : undefined;
}

const gitFile = (t: Tree, text: string) => put(t.at("wt", ".git"), text);
const commondir = (t: Tree, text: string) => put(t.at(...ADMIN, "wt", "commondir"), text);
const sibGitdir = (t: Tree, text: string) => put(t.at(...ADMIN, "sib", "gitdir"), text);

// deno-fmt-ignore
const CASES: Case[] = [
  { name: "an absolute gitdir and a relative commondir, as git writes them",
    dropped: ["main", "sib", "wt"] },
  { name: "a relative gitdir", spell: (t) => gitFile(t, "gitdir: ../main/.git/worktrees/wt\n"),
    dropped: ["main", "sib", "wt"] },
  { name: "an absolute commondir", spell: (t) => commondir(t, `${t.at("main", ".git")}\n`),
    dropped: ["main", "sib", "wt"] },
  { name: "trailing slashes on every path", dropped: ["main", "sib", "wt"], spell: (t) => {
      gitFile(t, `gitdir: ${t.at(...ADMIN, "wt")}//\n`);
      commondir(t, "../../\n");
      sibGitdir(t, `${t.at("sib", ".git")}/\n`);
    } },
  { name: "CRLF line ends", dropped: ["main", "sib", "wt"], spell: (t) => {
      gitFile(t, `gitdir: ${t.at(...ADMIN, "wt")}\r\n`);
      commondir(t, "../..\r\n");
      sibGitdir(t, `${t.at("sib", ".git")}\r\n`);
    } },
  { name: "no line end", dropped: ["main", "sib", "wt"], spell: (t) => {
      gitFile(t, `gitdir: ${t.at(...ADMIN, "wt")}`);
      commondir(t, "../..");
      sibGitdir(t, t.at("sib", ".git"));
    } },
  { name: "a work tree's gitdir relative to its own folder", dropped: ["main", "sib", "wt"],
    spell: (t) => sibGitdir(t, "../../../../sib/.git\n") },
  { name: "a work tree's gitdir not ending in /.git", dropped: ["main", "wt"],
    spell: (t) => sibGitdir(t, `${t.at("sib")}\n`) },
  // A stale entry: the folder it names is a link to one outside, whose `.git` names no work tree.
  { name: "a work tree's gitdir naming a link to a folder outside", dropped: ["main", "wt"],
    spell: (t) => {
      Deno.symlinkSync(t.at("out"), t.at("main", "gone"));
      sibGitdir(t, `${t.at("main", "gone", ".git")}\n`);
    } },
  // Its real path, reached through a link, holds a newline: read as lines, it would name the
  // folder after it, `out`, a work tree too.
  { name: "a work tree whose real path holds a newline", dropped: ["main", "wt"], spell: (t) => {
      const folder = `${t.at("x")}\n${t.at("out")}`;
      put(join(folder, ".git"), `gitdir: ${t.at(...ADMIN, "sib")}\n`);
      Deno.symlinkSync(folder, t.at("main", "nl"));
      sibGitdir(t, `${t.at("main", "nl", ".git")}\n`);
    } },
  { name: "a work tree whose .git file names another work tree's git folder",
    dropped: ["main", "wt"], spell: (t) => put(t.at("sib", ".git"), `gitdir: ${t.at(...ADMIN, "wt")}\n`) },
  { name: "a .git file with no gitdir: line", dropped: ["wt"],
    spell: (t) => gitFile(t, `${t.at(...ADMIN, "wt")}\n`) },
  { name: "a gitdir naming no folder", dropped: ["wt"],
    spell: (t) => gitFile(t, `gitdir: ${t.at("gone")}\n`) },
  { name: "an empty .git file", dropped: ["wt"], spell: (t) => gitFile(t, "") },
  { name: "an unreadable .git file", dropped: ["wt"],
    spell: (t) => unreadable(t.at("wt", ".git")) },
  // Its git folder laid out as git's own, listing a work tree: read in its place, it adds one.
  { name: "an unreadable commondir", dropped: ["wt"], spell: (t) => {
      gitFolder(t.at(...ADMIN, "wt"));
      put(t.at(...ADMIN, "wt", "worktrees", "s", "gitdir"), `${t.at("sib", ".git")}\n`);
      return unreadable(t.at(...ADMIN, "wt", "commondir"));
    } },
  { name: "no commondir", dropped: ["wt"],
    spell: (t) => void Deno.removeSync(t.at(...ADMIN, "wt", "commondir")) },
  { name: "a commondir naming a folder git would not open", dropped: ["wt"],
    spell: (t) => commondir(t, `${t.at("out")}\n`) },
  { name: "a commondir naming a .git folder git would not open", dropped: ["wt"], spell: (t) => {
      Deno.mkdirSync(t.at("out", ".git"));
      commondir(t, `${t.at("out", ".git")}\n`);
    } },
  { name: "a commondir naming the root", dropped: ["wt"], spell: (t) => commondir(t, "/\n") },
  { name: "a work tree's gitdir naming the root", dropped: ["main", "wt"],
    spell: (t) => sibGitdir(t, "/.git\n") },
  // Past the root, `..` stays there: the folder is the root, however it is spelled.
  { name: "a work tree's gitdir climbing to the root", dropped: ["main", "wt"],
    spell: (t) => sibGitdir(t, `${"../".repeat(64)}.git\n`) },
  // A submodule's git folder is in its superproject's `.git/modules/`: no main checkout to name,
  // and no work tree listed there, so no other repository joins the tops.
  { name: "a submodule, from inside it", from: ["other", "mod"], dropped: ["other"] },
  // With no commondir, the git folder is its own common folder, and lists the work trees.
  { name: "a submodule with a linked work tree, from inside it", from: ["other", "mod"],
    dropped: ["sib", "other"], spell: (t) => {
      const admin = t.at("other", ".git", "modules", "mod", "worktrees", "s");
      put(join(admin, "gitdir"), `${t.at("sib", ".git")}\n`);
      put(t.at("sib", ".git"), `gitdir: ${admin}\n`);
    } },
  { name: "a .git file naming a submodule's git folder in another repository", dropped: ["wt"],
    spell: (t) => gitFile(t, `gitdir: ${t.at("other", ".git", "modules", "mod")}\n`) },
];

// From the main checkout, its `.git` folder is the common folder: the work trees it lists are the
// tree, under the same rules as from a linked one.
// deno-fmt-ignore
const FROM_MAIN: Case[] = [
  { name: "every work tree it lists is the tree", dropped: ["main", "sib", "wt"] },
  { name: "with no worktrees folder", dropped: ["main"],
    spell: (t) => void Deno.removeSync(t.at(...ADMIN), { recursive: true }) },
  { name: "with an empty worktrees folder", dropped: ["main"], spell: (t) => {
      Deno.removeSync(t.at(...ADMIN), { recursive: true });
      Deno.mkdirSync(t.at(...ADMIN));
    } },
  { name: "CRLF line ends", dropped: ["main", "sib", "wt"],
    spell: (t) => sibGitdir(t, `${t.at("sib", ".git")}\r\n`) },
  { name: "a work tree's gitdir not ending in /.git", dropped: ["main", "wt"],
    spell: (t) => sibGitdir(t, `${t.at("sib")}\n`) },
  { name: "an unreadable work tree gitdir", dropped: ["main", "wt"],
    spell: (t) => unreadable(t.at(...ADMIN, "sib", "gitdir")) },
  { name: "a work tree's gitdir climbing to the root", dropped: ["main", "wt"],
    spell: (t) => sibGitdir(t, `${"../".repeat(64)}.git\n`) },
];

/** Each case of `cases` run from `from` unless it names its own folder. */
function table(prefix: string, cases: Case[], from: string[]) {
  for (const c of cases) {
    Deno.test({
      name: `${prefix}, ${c.name}`,
      // The rule is POSIX shell; the binary's own Windows spellings are git_checkouts_test.ts's.
      ignore: Deno.build.os === "windows",
      fn: () =>
        inTrees(async (t) => {
          const skip = await c.spell?.(t);
          if (skip) return console.warn(`skipped "${c.name}": ${skip}`);
          for (
            const [spelling, got] of Object.entries(await judged(t, t.at(...(c.from ?? from))))
          ) {
            assertEquals(got, { dropped: c.dropped, stderr: "" }, spelling);
          }
        }),
    });
  }
}

table("from a linked work tree", CASES, ["wt"]);
table("from the main checkout", FROM_MAIN, ["main"]);

Deno.test({
  name: "from below a linked work tree's top, the main checkout and its siblings are the tree",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inTrees(async (t) => {
      await Deno.mkdir(t.at("wt", "deep", "er"), { recursive: true });
      for (const [spelling, got] of Object.entries(await judged(t, join(t.at("wt"), "deep")))) {
        assertEquals(got.dropped, ["main", "sib", "wt"], spelling);
      }
    }),
});
