import { assertEquals, assertThrows } from "@std/assert";
import { join } from "@std/path";
import { DenoSubprocessRunner } from "../../src/infrastructure/deno_subprocess.ts";
import { GitRefused, untrustedGitEnv } from "../../src/infrastructure/untrusted_git.ts";
import { withLayout } from "./program_link_fixture.ts";
import { POSIX } from "./sandbox_runner_fixture.ts";

/**
 * Every program the binary starts by name is looked up one way (`programOnPath`): one reached
 * through a link inside the tree is not started, and the refusal names where it led, so the user is
 * told why the program they expect was not run.
 */

/**
 * `fn` given a layout whose `bin/<name>` links to the tree's `tools/<name>`, itself a link to the
 * real program outside: the link inside the tree is the only thing wrong with it.
 */
function linkedIntoTree(
  name: string,
  fn: (tree: string, bin: string) => Promise<void>,
) {
  return () =>
    withLayout([name], async ({ tree, bin, out }) => {
      const link = join(tree, "tools", name);
      await Deno.symlink(join(out, name), link);
      await Deno.symlink(link, join(bin, name));
      await fn(tree, bin);
    });
}

/** The refusal of `bin`'s `name`, which leads into `tree`. */
const refusal = (bin: string, name: string, tree: string) =>
  `"${join(bin, name)}" was not started because it leads to "${tree}", whose folder is inside ` +
  "the repository";

Deno.test({
  name: "untrustedGitEnv: a git reached through a link in the tree is refused, the link named",
  ignore: !POSIX,
  fn: linkedIntoTree("git", (tree, bin) => {
    const source = (n: string) => n === "PATH" ? bin : undefined;
    assertThrows(() => untrustedGitEnv(source, tree), GitRefused, refusal(bin, "git", tree));
    return Promise.resolve();
  }),
});

Deno.test({
  name: "DenoSubprocessRunner: a program reached through a link in the tree is not started",
  ignore: !POSIX,
  fn: linkedIntoTree("gh", async (tree, bin) => {
    const runner = new DenoSubprocessRunner({ wholeEnv: true });
    const result = await runner.run("gh", ["--version"], { cwd: tree, env: { PATH: bin } });
    assertEquals(result.code, 127);
    assertEquals(result.stderr.endsWith(refusal(bin, "gh", tree)), true, result.stderr);
  }),
});
