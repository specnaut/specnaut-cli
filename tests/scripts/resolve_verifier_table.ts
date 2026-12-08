import { join } from "@std/path";
import type { Answer } from "./resolve_verifier_fixture.ts";
import type { Layout } from "./resolve_verifier_layout.ts";

/**
 * The cases of the PATH check's table (resolve_verifier_test.ts), each run by every spelling of
 * the rule and held to the binary's own predicate: PATHs spelled wrong, PATHs reaching into the
 * tree, PATHs kept whole, and trees of their own judged from inside.
 */

/**
 * One PATH, where it runs from, and its first unsafe entry if it has one, every entry kept
 * otherwise; `want` holds the answers of the spellings the rule alone does not decide.
 */
export type Case = {
  name: string;
  entries: string[];
  cwd: string;
  /** The hooks' project folder, when it is not the repository's top. */
  project?: string;
  bad?: [index: number, why: string];
  want?: Record<string, Answer>;
  skip?: string;
};

const RELATIVE = "is not an absolute path";
const INSIDE = "is inside the repository";
/** The landing's refusal with no tree, as the fixture reads it. */
export const NO_TOP =
  "repository holds the working folder, so its PATH cannot be judged against one";

/** A case whose first entry is bad, followed by a stub outside and the tools folder. */
function bad(l: Layout, name: string, entry: string, why: string, cwd = l.repo): Case {
  return { name, entries: [entry, join(l.tmp, "outside", "real"), l.tools], cwd, bad: [0, why] };
}

/** Entries that are not absolute paths: searched from the working folder, which holds markers. */
function spelledBad(l: Layout): Case[] {
  const o = join(l.tmp, "outside", "real");
  // deno-fmt-ignore
  return [
    bad(l, "a relative entry", "bin", RELATIVE),
    bad(l, "a leading empty entry", "", "is empty", l.bin),
    { name: "a middle empty entry", entries: [o, "", l.tools], cwd: l.bin, bad: [1, "is empty"] },
    { name: "a trailing empty entry", entries: [o, l.tools, ""], cwd: l.bin, bad: [2, "is empty"] },
    bad(l, "a `.` entry", ".", RELATIVE, l.bin),
    bad(l, "a `~` entry, a `~` folder in the working folder", "~/bin", RELATIVE),
    { name: "one empty entry and nothing else", entries: [""], cwd: l.bin, bad: [0, "is empty"] },
  ];
}

/** Absolute entries that reach into the tree, however they are spelled. */
function inTree(l: Layout): Case[] {
  const t = (...p: string[]) => join(l.tmp, ...p);
  const blind = l.caseBlind ? undefined : "this file system tells case apart";
  // deno-fmt-ignore
  return [
    bad(l, "an in-repo folder", l.bin, INSIDE),
    { ...bad(l, "a folder of the superproject, from a submodule", l.bin, INSIDE, l.submodule),
      project: l.submodule },
    bad(l, "an in-repo folder not made yet", join(l.repo, "nothere"), INSIDE),
    bad(l, "an in-repo folder through a linked parent", t("alias", "bin"), INSIDE),
    bad(l, "a link outside naming an in-repo folder", t("binlink"), INSIDE),
    bad(l, "a missing tail under a link into the repository", t("alias", "nothere", "bin"), INSIDE),
    // Spelled by hand: join() would fold the `..` away.
    bad(l, "a `..` component", `${l.tmp}/outside/../repo/bin`, "has a . or .. component"),
    bad(l, "a dangling link on the way", t("dangling", "bin"), "names a folder that cannot be entered"),
    bad(l, "an in-repo folder holding a link outside", join(l.repo, "linkbin"), INSIDE),
    // The branch decides where a link of the tree points: spelled in the tree is in the tree.
    bad(l, "an in-repo link naming a folder outside", join(l.repo, "outlink"), INSIDE),
    { ...bad(l, "the repository named in another case", t("REPO", "bin"), INSIDE), skip: blind },
    ...["stale", "half"].map((dir) => below(l, dir)),
  ];
}

/** An in-repo folder, from below a `.git` folder git would not open: the walk goes past it. */
function below(l: Layout, dir: string): Case {
  const cwd = join(l.repo, dir, "deep");
  const name = `an in-repo folder, from below a .git folder git would not open (${dir})`;
  return { ...bad(l, name, l.bin, INSIDE, cwd), project: cwd };
}

/** PATHs every entry of which is kept: the landing goes past the PATH. */
function pastThePath(l: Layout): Case[] {
  const t = (...p: string[]) => join(l.tmp, ...p);
  const kept = (name: string, entry: string): Case => ({
    name,
    entries: [entry, l.tools],
    cwd: l.repo,
  });
  // deno-fmt-ignore
  return [
    kept("a sibling `<repo>-x`", t("repo-x", "bin")),
    kept("a chain of relative links outside", t("outside", "chain")),
    kept("outside the repository", t("outside", "real")),
    // The entry is judged, not the files in it: a link to the tree, in a folder outside, is kept.
    kept("a folder outside holding a link to an in-repo file", t("outside", "links")),
    // The top is the superproject's, as for a PATH entry, never git's toplevel, the submodule.
    { ...kept("a folder outside holding a link to a superproject file, from a submodule",
      t("outside", "links")), cwd: l.submodule, project: l.submodule },
    { name: "the tools folder alone", entries: [l.tools], cwd: l.repo },
    // The entry is kept, but the git it supplies is a link into the tree: the landing refuses it.
    { ...kept("a folder outside whose git is a link to an in-repo file", t("outside", "gitlink")),
      want: { land: { refused: INSIDE, exit: 13 }, landScript: { refused: INSIDE, exit: 13 } } },
  ];
}

/**
 * Trees of their own, judged from inside: a linked work tree outside the repository, whose `.git`
 * file is the top from any folder below it, and whose main checkout and sibling work tree are the
 * same tree; a clone in a submodule, whose `.git` folder ends the
 * walk, so the submodule's folders above it are outside. Below a `.git` folder git would not open,
 * in no repository, there is no tree: the landing refuses, and the binary takes the folder it starts
 * from, so the folder beside it is outside.
 */
function ownTrees(l: Layout): Case[] {
  const sub = join(l.worktree, "sub");
  const lone = join(l.tmp, "lone", "deep");
  // deno-fmt-ignore
  return [
    { ...bad(l, "a work tree's folder, from below its top", join(l.worktree, "bin"), INSIDE, sub),
      project: sub },
    bad(l, "a linked work tree's folder, from the main checkout", join(l.worktree, "bin"), INSIDE),
    { ...bad(l, "the main checkout's folder, from a linked work tree", l.bin, INSIDE, sub),
      project: sub },
    { ...bad(l, "a sibling work tree's folder, from a linked work tree", join(l.sibling, "bin"),
      INSIDE, sub), project: sub },
    { name: "the folder of the submodule a clone is in, from the clone", cwd: l.clone, project: l.clone,
      entries: [join(l.submodule, "bin"), l.tools] },
    { name: "a folder beside a .git folder git would not open, in no repository", cwd: lone,
      project: lone, entries: [join(l.tmp, "lone", "bin"), l.tools],
      want: { land: { refused: NO_TOP, exit: 13 } } },
  ];
}

/** Every case of the table. */
export function table(l: Layout): Case[] {
  return [...spelledBad(l), ...inTree(l), ...pastThePath(l), ...ownTrees(l)];
}
