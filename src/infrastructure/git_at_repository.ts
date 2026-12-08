import { resolve } from "@std/path";

/**
 * Every git the binary starts runs outside the tree it reads (`neutral_folder.ts`), so it is
 * pointed at its repository instead: `args` with `-C <dir>`, resolved, first; a call addressing
 * none (`version`, `init -- <d>`) as is, so a folder that is not there cannot fail it.
 */
export function atRepository(dir: string, args: readonly string[]): string[] {
  const sub = args.find((a, i) => a !== "-c" && args[i - 1] !== "-c" && !/^--(?!version$)/.test(a));
  const none = sub === "version" || sub === "--version" || (sub === "init" && args.at(-2) === "--");
  return none ? [...args] : ["-C", resolve(dir), ...args];
}
