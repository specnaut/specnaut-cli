import { assertEquals, assertRejects } from "@std/assert";
import { dirname, join } from "@std/path";
import { programOnPath } from "../../src/infrastructure/program_on_path.ts";
import {
  GitRefused,
  UntrustedGit,
  untrustedGitEnv,
} from "../../src/infrastructure/untrusted_git.ts";
import {
  LAZY_FETCH_FLAG,
  PLAIN_DIFF_FLAGS,
  UNTRUSTED_GIT_ENV,
  UNTRUSTED_GIT_FLAGS,
} from "../../src/infrastructure/untrusted_git_flags.ts";
import { callerPath, plantGit, ran, withPath } from "../helpers/planted_git.ts";

/**
 * The binary's hardened git: what it turns off on every call, and what reaches it from the caller.
 * The flag list was once held to a shell copy; the binary's list is now the only one, so its
 * load-bearing entries are pinned here.
 */

Deno.test("the hardened git turns off every program a repository's configuration can name", () => {
  const flags = UNTRUSTED_GIT_FLAGS.join(" ");
  for (
    const off of [
      "-c core.fsmonitor=false",
      "-c core.hooksPath=/dev/null",
      "-c log.showSignature=false",
      "-c gpg.program=/dev/null/none",
      "--no-replace-objects",
    ]
  ) assertEquals(flags.includes(off), true, off);
  assertEquals(LAZY_FETCH_FLAG, "--no-lazy-fetch");
  assertEquals(PLAIN_DIFF_FLAGS.includes("--no-textconv"), true);
  assertEquals(PLAIN_DIFF_FLAGS.includes("--no-ext-diff"), true);
  assertEquals(UNTRUSTED_GIT_ENV.GIT_CONFIG_NOSYSTEM, "1");
});

Deno.test("only the allowlist of the caller's environment reaches git, and no GIT_* variable", () => {
  // The folder of the caller's own git: a PATH holding no git is refused before any env is made.
  const ours = { kept: Deno.env.get("PATH") ?? "", dropped: undefined, top: "/nowhere" };
  const bin = dirname(programOnPath("git", ours).program!);
  const caller: Record<string, string> = {
    PATH: bin,
    HOME: "/home/u",
    GIT_DIR: "/elsewhere",
    GIT_CONFIG_GLOBAL: "/elsewhere/config",
    GIT_CONFIG_PARAMETERS: "'core.fsmonitor'='x'",
    EDITOR: "vi",
  };
  assertEquals(untrustedGitEnv((name) => caller[name], Deno.cwd()).env, {
    PATH: bin,
    HOME: "/home/u",
    ...UNTRUSTED_GIT_ENV,
  });
});

Deno.test("a GIT_DIR in the caller's environment does not redirect the hardened git", async () => {
  const dir = await Deno.realPath(await Deno.makeTempDir({ prefix: "untrusted-git-" }));
  try {
    await new Deno.Command("git", { args: ["init", "-q"], cwd: dir }).output();
    Deno.env.set("GIT_DIR", `${dir}/no-such-git-dir`);
    try {
      const plain = await new Deno.Command("git", { args: ["rev-parse", "--git-dir"], cwd: dir })
        .output();
      assertEquals(plain.success, false, "plain git must follow GIT_DIR, or this proves nothing");
      const out = await new UntrustedGit(dir).run("rev-parse", ["--git-dir"]);
      assertEquals(new TextDecoder().decode(out).trim(), ".git");
    } finally {
      Deno.env.delete("GIT_DIR");
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

/** A repository holding a `git` of its own, at its top and in `bin`; where it marks a run. */
async function plantedRepo(dir: string): Promise<string> {
  await new Deno.Command("git", { args: ["init", "-q"], cwd: dir }).output();
  for (const at of [dir, join(dir, "bin")]) await plantGit(at, join(dir, "fired"));
  return join(dir, "fired");
}

/** `fn` given a fresh physical temp folder, removed after. */
async function inTemp(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await Deno.realPath(await Deno.makeTempDir({ prefix: "untrusted-git-" }));
  try {
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

/**
 * Where the planted git runs: on Windows it cannot leave a mark (`plantGit`), so what proves the
 * real git ran is what it printed, which the planted one never prints.
 */
const decoded = (out: Uint8Array) => new TextDecoder().decode(out).trim();

Deno.test("the git the binary starts is looked up only on PATH entries outside the tree", () =>
  inTemp(async (dir) => {
    const fired = await plantedRepo(dir);
    const path = ["", ".", "bin", join(dir, "bin"), ...callerPath()];
    const out = await withPath(path, () => new UntrustedGit(dir).run("rev-parse", ["--git-dir"]));
    assertEquals(decoded(out), ".git");
    assertEquals(await ran(fired), false, "planted git ran");
  }));

Deno.test("a PATH with no entry outside the repository is refused, never searched", () =>
  inTemp(async (dir) => {
    const fired = await plantedRepo(dir);
    await withPath(["", join(dir, "bin")], () =>
      assertRejects(
        () => new UntrustedGit(dir).run("rev-parse", ["--git-dir"]),
        GitRefused,
        'no PATH entry outside the repository; the entry "" was left out because it is empty',
      ));
    assertEquals(await ran(fired), false, "planted git ran");
  }));

Deno.test("a git found on no entry left names the first entry left out, and why", () =>
  inTemp(async (dir) => {
    const fired = await plantedRepo(dir);
    const outside = await Deno.makeTempDir({ prefix: "untrusted-git-empty-" });
    try {
      await withPath([join(dir, "bin"), outside], () =>
        assertRejects(
          () => new UntrustedGit(dir).run("rev-parse", ["--git-dir"]),
          GitRefused,
          `git is not on the PATH; the entry "${
            join(dir, "bin")
          }" was left out because it is inside the repository`,
        ));
    } finally {
      await Deno.remove(outside, { recursive: true });
    }
    assertEquals(await ran(fired), false, "planted git ran");
  }));

Deno.test("an instance starts every git with the PATH it filtered at its first call", () =>
  inTemp(async (dir) => {
    await new Deno.Command("git", { args: ["init", "-q"], cwd: dir }).output();
    const git = new UntrustedGit(dir);
    assertEquals(decoded(await git.run("rev-parse", ["--git-dir"])), ".git");
    const outside = await Deno.makeTempDir({ prefix: "untrusted-git-empty-" });
    try {
      const again = await withPath([outside], () => git.run("rev-parse", ["--git-dir"]));
      assertEquals(decoded(again), ".git");
    } finally {
      await Deno.remove(outside, { recursive: true });
    }
  }));
