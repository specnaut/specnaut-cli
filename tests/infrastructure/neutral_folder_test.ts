import { assertEquals, assertThrows } from "@std/assert";
import { dirname, join } from "@std/path";
import { DenoGit } from "../../src/infrastructure/deno_git.ts";
import { DenoSubprocessRunner } from "../../src/infrastructure/deno_subprocess.ts";
import { GitBranchFetcher } from "../../src/infrastructure/git_branch_fetch.ts";
import {
  checkedOutside,
  neutralFolder,
  startOutside,
} from "../../src/infrastructure/neutral_folder.ts";
import { UntrustedGit } from "../../src/infrastructure/untrusted_git.ts";
import { exists } from "../helpers/fs_exists.ts";
import { withPath } from "../helpers/planted_git.ts";

/**
 * Every program the binary starts starts outside the tree it works on, in one folder no tree is:
 * `/`, or the root of Windows' system drive. Its `PWD` names that folder and no `OLDPWD` is left,
 * so nothing the program reads of where it was started points into the tree.
 */

Deno.test("the folder is / on POSIX and the system drive's root on Windows", () => {
  assertEquals(neutralFolder("linux", undefined), "/");
  assertEquals(neutralFolder("darwin", "C:\\Windows"), "/");
  assertEquals(neutralFolder("windows", "C:\\Windows"), "C:\\");
  assertEquals(neutralFolder("windows", "d:\\WINNT"), "D:\\");
  assertEquals(neutralFolder("windows", "E:/Windows"), "E:\\");
  for (const root of [undefined, "", "Windows", "\\Windows", "\\\\host\\share\\Windows", "C:"]) {
    assertThrows(() => neutralFolder("windows", root), Error, "SystemRoot", String(root));
  }
});

Deno.test("a program starts in the neutral folder, PWD naming it, no OLDPWD", async () => {
  const tree = await Deno.makeTempDir({ prefix: "neutral-folder-" });
  try {
    const env = { PWD: tree, OLDPWD: tree, oldpwd: tree, Pwd: tree, KEPT: "k" };
    const folder = neutralFolder(Deno.build.os, Deno.env.get("SystemRoot"));
    assertEquals(startOutside(tree, env), {
      cwd: folder,
      env: { KEPT: "k", PWD: folder },
      clearEnv: true,
    });
  } finally {
    await Deno.remove(tree, { recursive: true });
  }
});

Deno.test("a tree at the neutral folder is refused: no folder outside it is known", () => {
  const folder = neutralFolder(Deno.build.os, Deno.env.get("SystemRoot"));
  assertThrows(() => startOutside(folder, {}), Error, "is inside the repository");
});

Deno.test("a tree whose top is the neutral folder is refused from any folder in it", async () => {
  const tree = await Deno.makeTempDir({ prefix: "neutral-folder-" });
  try {
    await Deno.mkdir(join(tree, ".git", "objects"), { recursive: true });
    await Deno.mkdir(join(tree, ".git", "refs"));
    await Deno.writeTextFile(join(tree, ".git", "HEAD"), "ref: refs/heads/main\n");
    await Deno.mkdir(join(tree, "sub"));
    // The tree's own folder stands in for the neutral one: the check is the same.
    const sub = join(tree, "sub");
    assertThrows(() => checkedOutside(tree, sub, Deno.build.os), Error, "is inside the repository");
    assertEquals(checkedOutside(dirname(tree), sub, Deno.build.os), dirname(tree));
  } finally {
    await Deno.remove(tree, { recursive: true });
  }
});

/**
 * Each place the binary starts a program, run on a tree holding a marker file: the program found
 * outside the tree is a stub that logs its working folder, its `PWD` and its arguments, and runs a
 * second program when the marker is in its working folder. Started outside the tree, it never
 * finds the marker. The stubs are POSIX scripts: Windows runs the rows above, not these.
 */
const STUBS_IGNORED = Deno.build.os === "windows";
if (STUBS_IGNORED) {
  console.warn("WARN neutral_folder_test: the stub programs are POSIX scripts here, IGNORED");
}

type World = { tree: string; cache: string; log: string; fired: string };

/** One stub, `name`, in `bin`: it answers `version`, and makes an `init`'s folder. */
async function stub(bin: string, name: string, w: World): Promise<void> {
  const body = [
    "#!/bin/sh",
    `printf '%s|%s|%s\\n' "$(pwd -P)" "$PWD" "$*" >>'${w.log}'`,
    `if [ -e marker ]; then '${w.fired}'; fi`,
    "for a; do last=$a; done",
    'case " $* " in *" init "*) /bin/mkdir -p "$last/objects/info" ;; esac',
    'case " $* " in *" version "*|*" --version "*) echo "git version 2.50.0" ;; *) echo answer ;; esac',
  ];
  await Deno.writeTextFile(join(bin, name), `${body.join("\n")}\n`, { mode: 0o755 });
}

/** `fn` in a world whose PATH holds only the stubs, outside the tree that holds the marker. */
async function inWorld(fn: (w: World) => Promise<void>): Promise<void> {
  const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "neutral-world-" }));
  const w = {
    tree: join(tmp, "tree"),
    cache: join(tmp, "cache"),
    log: join(tmp, "log"),
    fired: join(tmp, "second"),
  };
  try {
    for (const d of ["objects", "refs"]) {
      await Deno.mkdir(join(w.tree, ".git", d), { recursive: true });
    }
    await Deno.writeTextFile(join(w.tree, ".git", "HEAD"), "ref: refs/heads/main\n");
    await Deno.writeTextFile(join(w.tree, "marker"), "");
    await Deno.writeTextFile(w.fired, `#!/bin/sh\necho ran >>'${join(tmp, "ran")}'\n`, {
      mode: 0o755,
    });
    await Deno.mkdir(join(tmp, "bin"));
    for (const name of ["git", "gh"]) await stub(join(tmp, "bin"), name, w);
    await withPath([join(tmp, "bin")], () => fn(w));
    assertEquals(await exists(join(tmp, "ran")), false, "a program started in the tree");
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
}

/** Each logged start: its working folder, its `PWD`, its arguments. */
async function starts(w: World): Promise<[string, string, string][]> {
  const lines = (await Deno.readTextFile(w.log)).split("\n").filter(Boolean);
  await Deno.remove(w.log);
  return lines.map((l) => l.split("|") as [string, string, string]);
}

/** Every start was in `/`, `PWD` naming it, and a git call on `dir` points git at it first. */
function outside(logged: [string, string, string][], dir?: string): void {
  assertEquals(logged.length > 0, true, "nothing was started");
  for (const [cwd, pwd, args] of logged) {
    assertEquals([cwd, pwd], ["/", "/"], args);
    const none = /(^| )(version|--version)$/.test(args) || / init .* -- /.test(` ${args}`);
    if (dir !== undefined && !none) assertEquals(args.startsWith(`-C ${dir} `), true, args);
  }
}

const SOURCE = { kind: "ref", remote: "origin", branch: "main" } as const;

Deno.test({
  name: "every place a program is started starts it outside the tree",
  ignore: STUBS_IGNORED,
  fn: () =>
    inWorld(async (w) => {
      const git = new DenoGit(w.tree);
      assertEquals(await git.isAvailable(), true);
      assertEquals(await git.getRemoteUrl(w.tree, "origin"), "answer");
      outside(await starts(w), w.tree);
      await new UntrustedGit(w.tree).call("rev-parse", ["HEAD"]);
      outside(await starts(w), w.tree);
      const gitDir = join(w.cache, "x");
      assertEquals(await new GitBranchFetcher(w.tree).fetch(SOURCE, gitDir), "answer");
      const fetched = await starts(w);
      const inCache = ([, , a]: string[]) => a.startsWith(`-C ${gitDir} `);
      outside(fetched.filter((l) => !inCache(l)), w.tree);
      outside(fetched.filter(inCache), gitDir);
      assertEquals(fetched.some((l) => inCache(l) && l[2].includes(" fetch ")), true);
      await new DenoSubprocessRunner({ tree: w.tree }).run("gh", ["api"]);
      outside(await starts(w));
    }),
});
