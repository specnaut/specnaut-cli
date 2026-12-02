import { assertEquals } from "@std/assert";
import { DELIMITER, join } from "@std/path";
import { entryUnsafe, filterGitPath, treeTop } from "../../src/infrastructure/git_path.ts";
import {
  type Answer,
  answers,
  BASH_DIR,
  docBlock,
  HOOKS,
  resolver,
} from "./resolve_verifier_fixture.ts";
import { fired, inLayout, type Layout } from "./resolve_verifier_layout.ts";
import { type Case, NO_REPOSITORY, table } from "./resolve_verifier_table.ts";

/**
 * The rule that judges the PATH and resolves `specnaut` before anything runs has three spellings
 * that cannot share code: `phases/script-gate.md` § Resolving the verifier, which runs before any
 * script of the tree is trusted; `_verifier.sh`, which `land-feature.sh` sources; and
 * `_clean-path.sh`, which the three Claude Code hooks, run before any of them, and their launcher
 * source. One table of PATHs runs every script that holds one, and each case must get the same
 * answer from each.
 *
 * A PATH entry that is empty, relative, holds a `.` or `..`, or sits in the tree can supply any
 * command the scripts look up, and the branch under review or being landed can put one there.
 * The doc block and the landing refuse such a PATH, naming its first entry. The hooks run before
 * every tool call of every session, so a refusal would stop work that has nothing to do with a
 * review: they drop the entries instead, and the binary they start is given what is left. The hook
 * that judges a held lock refuses, as the landing does, before handing anything over; so does the
 * one that gates a review's start, for any command that runs `specnaut` from the PATH: it runs on
 * the session's own PATH, dropped entry and all.
 * The binary drops the same entries from the PATH it starts git with (`git_path.ts`): the last test
 * holds its predicate to the same table.
 */

/** The spellings whose answer is another's: zsh runs the doc block, the launcher the lock hook. */
const SAME_AS: Record<string, string> = { zsh: "doc", launch: "lock" };

/** The exit a spelling refuses with; the doc block runs in the session's shell and never exits. */
const REFUSES_WITH: Record<string, number> = {
  doc: 0,
  land: 13,
  landScript: 13,
  lock: 2,
  gate: 2,
  mention: 2,
};

/**
 * What `spelling` must answer. A bad entry: refused by name, a command that merely runs `specnaut`
 * included, as it runs on the session's PATH; the record alone cleans the PATH, its binary run
 * with that entry gone. Otherwise the answer past the PATH, which the hooks give with the PATH
 * their binary saw; with no `specnaut`, the lock stops the call and the others let it through, and
 * the record is never more than a silent exit.
 */
function expected(c: Case, spelling: string, l: Layout): Answer | undefined {
  if (c.want?.[spelling]) return c.want[spelling];
  const cleans = spelling === "mention" || spelling === "record";
  const joined = (entries: string[]) => entries.join(DELIMITER);
  if (c.bad) {
    const [i, why] = c.bad;
    if (spelling !== "record") {
      return { refused: why, entry: c.entries[i], exit: REFUSES_WITH[spelling] };
    }
    return { resolved: l.outside, path: joined(c.entries.filter((_, j) => j !== i)) };
  }
  if (spelling === "landScript") return undefined;
  const spec = c.spec!;
  const hook = cleans || spelling === "lock" || spelling === "gate";
  if ("resolved" in spec) return hook ? { ...spec, path: joined(c.entries) } : spec;
  if (spec.refused === "is not on the PATH" && hook) return { exit: spelling === "lock" ? 2 : 0 };
  if (spelling === "record") return { exit: 0 };
  return { ...spec, exit: REFUSES_WITH[spelling] };
}

Deno.test({
  name: "every spelling of the PATH check and the verifier's resolution answers every case alike",
  // Symlinks need a privilege Windows runners lack, and the stub needs POSIX exec bits.
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout(async (l, shells) => {
      for (const c of table(l)) {
        if (c.skip) {
          console.warn(`skipped "${c.name}": ${c.skip}`);
          continue;
        }
        const run = { entries: c.entries, cwd: c.cwd, project: c.project, ...shells };
        const got = await answers(l, run);
        for (const [spelling, answer] of Object.entries(got)) {
          const want = expected(c, SAME_AS[spelling] ?? spelling, l);
          if (want) assertEquals(answer, want, `${spelling}, ${c.name}`);
        }
        assertEquals(await fired(l), "", `a command the PATH entry supplied ran, ${c.name}`);
      }
    }),
});

Deno.test({
  name: "the binary drops from git's PATH exactly the entries the table names, for its reason",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout((l) => {
      for (const c of table(l)) {
        if (c.skip) continue;
        const top = treeTop(c.cwd);
        const why = c.entries.map((_, i) => i === c.bad?.[0] ? c.bad[1] : undefined);
        assertEquals(c.entries.map((e) => entryUnsafe(e, top)), why, c.name);
        const kept = c.entries.filter((_, i) => why[i] === undefined).join(DELIMITER);
        assertEquals(filterGitPath(c.entries.join(DELIMITER), c.cwd).kept, kept, c.name);
      }
      return Promise.resolve();
    }),
});

Deno.test({
  name: "the doc block refuses a working folder no repository holds, and sets no verifier",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout(async (l, shells) => {
      const outside = join(l.tmp, "outside", "real");
      const run = { entries: [outside, l.tools], cwd: outside, ...shells };
      for (const shell of [shells.bash, shells.zsh].filter((s) => s !== undefined)) {
        const flags = shell === shells.zsh ? ["-f", "-c"] : ["-c"];
        const got = await resolver(shell, flags, docBlock(), run);
        assertEquals(got, { refused: NO_REPOSITORY, exit: 0 }, shell);
      }
    }),
});

/** The body of shell function `name` in `text`, its `local $1` spelled one way. */
function body(text: string, name: string): string {
  // A Windows checkout may hold the scripts with CRLF line ends.
  const lf = text.replaceAll("\r\n", "\n");
  const m = new RegExp(`^${name}\\(\\) \\{\\n([\\s\\S]*?)\\n\\}$`, "m").exec(lf);
  if (!m) throw new Error(`no function ${name}`);
  return m[1].replaceAll('="$1"', "=$1");
}

// The landing's copy and the hooks' cannot share a file yet: one is a core template, the other a
// Claude Code one. Until they do, every function of the rule both hold is the same text in each.
Deno.test("the landing's and the hooks' copies of the PATH rule hold the same functions", () => {
  const land = Deno.readTextFileSync(join(BASH_DIR, "_verifier.sh"));
  const hooks = Deno.readTextFileSync(join(HOOKS, "_clean-path.sh"));
  for (const name of ["tree_top", "entry_unsafe", "under_top", "entry_in_tree"]) {
    assertEquals(body(hooks, name), body(land, name), name);
  }
});
