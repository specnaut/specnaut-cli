import { fromFileUrl, join } from "@std/path";
import { HOOK_PATH_RULE } from "../../src/domain/hook_path_rule.ts";
import { entryUnsafe, treeTops } from "../../src/infrastructure/git_path.ts";
import { run } from "./git_sandbox.ts";
import { BASH_DIR, HOOKS } from "./resolve_verifier_fixture.ts";
import { ifMissing } from "./resolve_verifier_layout.ts";

/**
 * The checkouts of one repository, laid out by hand as git lays them out, for the table of
 * tree_tops_test.ts: every spelling of `gitdir:`, `commondir` and a work tree's `gitdir` is
 * written here, which git itself would not produce. No git runs.
 *
 *   main/      the main checkout: `.git/` laid out as git's own, `.git/worktrees/{wt,sib}/`
 *   wt/        a linked work tree, its `.git` a file; the folder every case runs from
 *   sib/       a sibling linked work tree, its `.git` a file
 *   other/     another repository, holding a submodule `mod` whose git folder is in
 *              `other/.git/modules/mod`
 *   out/       in no repository
 *
 * Each of them holds a folder `bin`, the PATH entry a case judges.
 */

export type Tree = { tmp: string; at: (...p: string[]) => string };

/** The PATH entries every case judges, by the name of the checkout they are in. */
export const ENTRIES = ["main", "sib", "wt", "out", "other"] as const;
export type Entry = typeof ENTRIES[number];

/** A folder laid out as git opens one: `HEAD`, `objects/`, `refs/`. */
export function gitFolder(dir: string) {
  for (const d of ["objects", "refs"]) Deno.mkdirSync(join(dir, d), { recursive: true });
  Deno.writeTextFileSync(join(dir, "HEAD"), "ref: refs/heads/main\n");
}

/** `text` written to `file`, its folder made first. */
export function put(file: string, text: string) {
  Deno.mkdirSync(join(file, ".."), { recursive: true });
  Deno.writeTextFileSync(file, text);
}

/** How a path is written in git's files: as the platform spells it, unless a test says. */
export type Spelling = (path: string) => string;

/** The linked work tree `name` of `main`, both of its links written with `spell`. */
function linked(t: Tree, name: string, spell: Spelling) {
  const admin = t.at("main", ".git", "worktrees", name);
  put(join(admin, "HEAD"), "0000000000000000000000000000000000000000\n");
  put(join(admin, "commondir"), "../..\n");
  put(join(admin, "gitdir"), `${spell(t.at(name, ".git"))}\n`);
  put(t.at(name, ".git"), `gitdir: ${spell(admin)}\n`);
}

/**
 * The layout above, under a fresh physical temp folder, its work trees' paths written with
 * `spell`, given to `fn`; then it is removed.
 */
export async function inTrees(
  fn: (t: Tree) => Promise<void>,
  spell: Spelling = (path) => path,
): Promise<void> {
  const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "tree-tops-" }));
  const t: Tree = { tmp, at: (...p) => join(tmp, ...p) };
  try {
    gitFolder(t.at("main", ".git"));
    linked(t, "wt", spell);
    linked(t, "sib", spell);
    gitFolder(t.at("other", ".git"));
    gitFolder(t.at("other", ".git", "modules", "mod"));
    put(t.at("other", "mod", ".git"), "gitdir: ../.git/modules/mod\n");
    for (const e of ENTRIES) Deno.mkdirSync(t.at(e, "bin"), { recursive: true });
    await fn(t);
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
}

/** The lines a spelling runs once its rule is defined: the tree's tops, then each entry judged. */
const JUDGE = `d=$(pwd -P)
tree_top "$d"
top=\${top:-$d}
for e do if entry_unsafe "$e"; then printf '%s\\n' "$e"; fi; done`;

/** A line on stderr when the shell expands file names again. */
const NOGLOB_KEPT = `case $- in *f*) ;; *) echo "file names are expanded again" >&2 ;; esac`;

/** The guards' folder, as the source tree holds it: its tree is the working folder's. */
const GUARD_HOOKS = fromFileUrl(
  new URL("../../templates/harness-specific/shared/hooks/", import.meta.url),
);

/**
 * A guard's own start: `_guard.sh` sourced, its options, ERR and EXIT traps and C locale set, then
 * `guard_clean_path` on a PATH of the entries; each entry it did not keep is printed.
 */
const GUARD = `HOOK_DIR='${GUARD_HOOKS}'
. "$HOOK_DIR/_guard.sh"
PATH=$(IFS=:; printf '%s' "$*")
guard_clean_path
for e do case ":$PATH:" in *":$e:"*) ;; *) printf '%s\n' "$e" ;; esac; done
${NOGLOB_KEPT}
GUARD_VERDICT=allow`;

/** What one spelling of the rule dropped, by name, and what it wrote on stderr. */
export type Judged = { dropped: Entry[]; stderr: string };

/** Each spelling of the rule: the shell that runs it and the code that defines it. */
async function spellings(): Promise<Record<string, [shell: string, code: string]>> {
  const hooks = `. '${join(HOOKS, "_clean-path.sh")}'\n${JUDGE}`;
  const all: Record<string, [string, string]> = {
    hooks: ["/bin/sh", hooks],
    landing: ["bash", `set -Eeuo pipefail\n. '${join(BASH_DIR, "_hooks_off.sh")}' t\n${JUDGE}`],
    codex: ["/bin/sh", `${HOOK_PATH_RULE}\n${JUDGE}`],
    // A guard cleans its PATH under its own options, expanding no file name, and still none after.
    guard: ["bash", GUARD],
  };
  // The /bin/sh of most Linux systems; macOS has one too, which /bin/sh is not.
  if (await Deno.stat("/bin/dash").then(() => true, ifMissing(false))) {
    all.dash = ["/bin/dash", hooks];
  }
  // Which shell Codex starts a hook command with is not pinned: a user's zsh reads it too, where a
  // file name pattern matching nothing is an error.
  if (await Deno.stat("/bin/zsh").then(() => true, ifMissing(false))) {
    all.zsh = ["/bin/zsh", `${HOOK_PATH_RULE}\n${JUDGE}`];
  }
  return all;
}

/** What every spelling of the rule, and the binary, drops of the entries, run from `cwd`. */
export async function judged(t: Tree, cwd: string): Promise<Record<string, Judged>> {
  const entries = ENTRIES.map((e) => t.at(e, "bin"));
  const name = (line: string) => ENTRIES[entries.indexOf(line)] ?? line as Entry;
  const all: Record<string, Judged> = {};
  for (const [spelling, [shell, code]] of Object.entries(await spellings())) {
    const out = await run(shell, ["-c", code, "sh", ...entries], cwd);
    const lines = out.stdout.split("\n").filter((l) => l !== "");
    all[spelling] = { dropped: lines.map(name), stderr: `${out.stderr}${exit(out.code)}` };
  }
  const tops = treeTops(cwd);
  all.binary = { dropped: ENTRIES.filter((e) => entryUnsafe(t.at(e, "bin"), tops)), stderr: "" };
  return all;
}

const exit = (code: number) => code === 0 ? "" : `exit ${code}`;
