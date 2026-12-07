import { assertEquals } from "@std/assert";
import { DELIMITER, join } from "@std/path";
import { entryUnsafe, filterGitPath, treeTop } from "../../src/infrastructure/git_path.ts";
import { type Answer, answers, BASH_DIR, HOOKS } from "./resolve_verifier_fixture.ts";
import { fired, inLayout } from "./resolve_verifier_layout.ts";
import { type Case, NO_TOP, table } from "./resolve_verifier_table.ts";

/**
 * The rule that judges the PATH before anything runs has two spellings that cannot share code:
 * `clean_unsafe_path` of `_hooks_off.sh`, which `land-feature.sh` and `lfs-push.sh` source, and
 * `_clean-path.sh`, which the launcher of the Claude Code hooks sources. One table of PATHs runs
 * both, and each case must get the same answer from the landing's snippet and script, and the same
 * kept PATH from the hooks' `clean_path`; the two files hold the same functions (below).
 *
 * A PATH entry that is empty, relative, holds a `.` or `..`, or sits in the tree can supply any
 * command the scripts look up, and the branch being landed can put one there. The landing drops
 * such an entry, naming it, and goes on with the PATH it kept (cli#861): no command it supplied runs.
 * The binary drops the same entries from the PATH it starts git with (`git_path.ts`): the last test
 * holds its predicate to the same table.
 */

/** The landing's refusal once every entry is dropped, as the fixture reads it. */
const NOTHING_LEFT = "git or no bash is left on the PATH once its unsafe entries are dropped";

/**
 * What `spelling` must answer: the snippet and the hooks' rule go past the PATH with every entry but
 * the bad one, in order, the hooks' rule keeping `/dev/null` when none is left; the script goes on
 * into work the table does not set up, so its answer is not held.
 */
function expected(c: Case, spelling: string): Answer | undefined {
  if (c.want?.[spelling]) return c.want[spelling];
  const kept = c.entries.filter((_, i) => i !== c.bad?.[0]);
  if (spelling === "hooks") return { resolved: `passed ${kept.join(":") || "/dev/null"}` };
  if (spelling !== "land") return undefined;
  // Nothing kept is no git and no bash to run: still a refusal.
  if (kept.length === 0) return { refused: NOTHING_LEFT, exit: 13 };
  return { resolved: `passed ${kept.join(":")}` };
}

Deno.test({
  name: "every spelling of the landing's PATH check answers every case alike",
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
        const got = await answers(run);
        for (const [spelling, answer] of Object.entries(got)) {
          const want = expected(c, spelling);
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
  name: "the landing refuses a working folder no repository holds",
  ignore: Deno.build.os === "windows",
  fn: () =>
    inLayout(async (l, shells) => {
      const outside = join(l.tmp, "outside", "real");
      const run = { entries: [outside, l.tools], cwd: outside, ...shells };
      const got = await answers(run);
      assertEquals(got.land, { refused: NO_TOP, exit: 13 });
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
  const land = Deno.readTextFileSync(join(BASH_DIR, "_hooks_off.sh"));
  const hooks = Deno.readTextFileSync(join(HOOKS, "_clean-path.sh"));
  for (const name of ["tree_top", "entry_unsafe", "under_top", "entry_in_tree", "resolve_cmd"]) {
    assertEquals(body(hooks, name), body(land, name), name);
  }
});
