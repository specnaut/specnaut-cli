import { entryInTree, treeTops } from "./git_path.ts";

/**
 * The folder every program the binary starts starts in, and the `PWD` it is told: a program found
 * outside the tree may still choose what it runs from a file in its working folder, so no started
 * program has a working folder in the tree. `/` on POSIX; on Windows the root of the system drive,
 * never the working folder's or the binary's drive, which may be the tree's. The sandboxed run is
 * the one exception, and its call site names its folder itself.
 */

type Os = typeof Deno.build.os;

/**
 * No folder is known to start a program in: the tree's top is the neutral folder, or Windows names
 * no system drive. Nothing is started; each caller refuses in its own terms.
 */
export class NoFolderOutside extends Error {
  override name = "NoFolderOutside";
}

/** What a spawn is given: the folder, the environment telling it so, and nothing of ours added. */
export type Outside = {
  readonly cwd: string;
  readonly env: Record<string, string>;
  readonly clearEnv: true;
};

/** Where a program starts on `os`, the system drive read off `systemRoot` on Windows. */
export function neutralFolder(os: Os, systemRoot: string | undefined): string {
  if (os !== "windows") return "/";
  const drive = /^([A-Za-z]:)[\\/]/.exec(systemRoot ?? "");
  if (drive === null) {
    throw new NoFolderOutside("SystemRoot names no drive: no folder to start programs in");
  }
  return `${drive[1].toUpperCase()}\\`;
}

/**
 * `folder`, refused when it is in the tree `tree` is in, at `treeTops`' width and compared as the
 * PATH's entries are (`entryInTree`): no folder outside that tree is then known.
 */
export function checkedOutside(folder: string, tree: string, os: Os): string {
  const why = entryInTree(folder, treeTops(tree, os), os);
  if (why !== undefined) {
    throw new NoFolderOutside(`the folder programs start in, ${folder}, ${why}`);
  }
  return folder;
}

/**
 * A spawn's folder and whole environment for a program started on `tree`: `env` with `PWD` naming
 * the neutral folder and no `OLDPWD`, in any letter case, as Windows reads a name.
 */
export function startOutside(
  tree: string,
  env: Readonly<Record<string, string>>,
  os: Os = Deno.build.os,
): Outside {
  const cwd = checkedOutside(neutralFolder(os, Deno.env.get("SystemRoot")), tree, os);
  const kept = Object.entries(env).filter(([k]) => !/^(OLD)?PWD$/i.test(k));
  return { cwd, env: { ...Object.fromEntries(kept), PWD: cwd }, clearEnv: true };
}
