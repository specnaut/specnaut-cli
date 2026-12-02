import { programsAt } from "./command_program.ts";

/**
 * A program that runs what a manifest in its folder lists (`npm run lint`, `make`): when it is a
 * command's program, past its assignments and lead words (`CI=1 time make`, `if npm test`), that
 * manifest is a file the command runs. Only the program's place counts:
 * `npm` in a permission rule's text (`Bash(npm test:*)`) runs nothing, and reading it as a runner
 * would judge `package.json` on every dependency bump. The table is closed: a runner it does not
 * list names no manifest, a limit `phases/script-gate.md`'s `instructions` row states by naming
 * each runner here (`tests/templates/instruction_limits_docs_test.ts` keeps the two together).
 */
export const RUNNERS: ReadonlyMap<string, readonly string[]> = new Map([
  ["npm", ["package.json"]],
  ["pnpm", ["package.json"]],
  ["yarn", ["package.json"]],
  ["bun", ["package.json"]],
  ["make", ["Makefile", "makefile", "GNUmakefile"]],
  ["gmake", ["Makefile", "makefile", "GNUmakefile"]],
  ["just", ["justfile", ".justfile", "Justfile"]],
  ["deno", ["deno.json", "deno.jsonc"]],
]);

/**
 * The manifests each program one command (its `words`) may start reads, by its name: every place
 * `programsAt` reads as a program's, past lead words and wrappers (`timeout 5 make`).
 */
export function manifestsOf(words: readonly string[]): readonly string[] {
  return programsAt(words).flatMap((at) =>
    RUNNERS.get(words[at].slice(words[at].lastIndexOf("/") + 1)) ?? []
  );
}
