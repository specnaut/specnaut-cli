import { assertEquals } from "@std/assert";
import { fromFileUrl } from "@std/path";

/**
 * Which names `base-branch.sh` hands to git as a branch: each name is set as `init.defaultBranch`
 * in a repository with no origin, and the script prints it unchanged or refuses it (exit 3). The
 * names it prints are the ones the binary's own reading accepted while it had one, so a name
 * either side once refused stays refused.
 */

const SCRIPT = fromFileUrl(
  new URL("../../templates/core/specnaut/scripts/bash/base-branch.sh", import.meta.url),
);

// deno-fmt-ignore
const NAMES = [
  "main", "trunk", "release/1.0", "feat_x-2", "9lives", "-x", "--exec=touch", "a..b", ".hidden",
  "a b", "a~1", "a^", "a:b", "_x", "/main", "main/", "x\ty", "é", "a.lock", "A-Z.0/9",
];

/** The names the script prints as they are; it refuses every other one in NAMES. */
const PLAIN = new Set([
  "main",
  "trunk",
  "release/1.0",
  "feat_x-2",
  "9lives",
  "main/",
  "a.lock",
  "A-Z.0/9",
]);

async function scriptAnswer(dir: string, name: string): Promise<string | null> {
  const env = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const set = await new Deno.Command("git", {
    args: ["config", "init.defaultBranch", name],
    cwd: dir,
    env,
  }).output();
  if (!set.success) throw new Error(`git config refused ${JSON.stringify(name)}`);
  const out = await new Deno.Command("bash", { args: [SCRIPT], cwd: dir, env, stdout: "piped" })
    .output();
  if (out.code === 3) return null;
  assertEquals(out.code, 0, `base-branch.sh exit for ${JSON.stringify(name)}`);
  return new TextDecoder().decode(out.stdout).replace(/\n$/, "");
}

Deno.test({
  name: "base-branch.sh prints a plain branch name and refuses every other",
  ignore: Deno.build.os === "windows",
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "base-branch-diff-" });
    try {
      await new Deno.Command("git", { args: ["init", "-q"], cwd: dir }).output();
      for (const name of NAMES) {
        const want = PLAIN.has(name) ? name : null;
        assertEquals(await scriptAnswer(dir, name), want, JSON.stringify(name));
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
