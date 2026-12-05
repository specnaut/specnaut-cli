import { assertEquals, assertRejects } from "@std/assert";
import { join } from "@std/path";
import { neutralFolder } from "../../src/infrastructure/neutral_folder.ts";
import { type GitEnv, GitRefused, UntrustedGit } from "../../src/infrastructure/untrusted_git.ts";

/**
 * A tree whose top is the folder programs start in leaves no folder outside it to start one in.
 * Each place that starts a program stops in its own terms, nothing started: git, looked up on the
 * PATH entries outside the tree, finds none there first, and is refused as git is when it finds
 * none; a git found all the same (on Windows, another drive) is refused as git. No test starts anything in
 * the real folder: each is handed it as the tree, and stops before a program starts.
 */

const ROOT = neutralFolder(Deno.build.os, Deno.env.get("SystemRoot"));
/** The caller's environment: a PATH whose one entry is in the tree. */
const source = (name: string) => name === "PATH" ? join(ROOT, "usr", "bin") : undefined;
const NO_ENTRY = "no PATH entry outside the repository";
const NO_FOLDER = "the folder programs start in";

Deno.test("the hardened git on such a tree is refused for its PATH before any folder is chosen", async () => {
  const git = new UntrustedGit(ROOT, ROOT, source);
  const err = await assertRejects(() => git.call("rev-parse", ["--git-dir"]), GitRefused, NO_ENTRY);
  assertEquals(err.message.includes(NO_FOLDER), false, err.message);
});

/** A hardened git whose PATH lookup found a git, as one on another drive is found on Windows. */
class FoundGit extends UntrustedGit {
  override gitEnv(): GitEnv {
    return { env: {}, git: "git", dropped: undefined };
  }
}

Deno.test("a git found for such a tree is refused as git, not started", async () => {
  await assertRejects(
    () => new FoundGit(ROOT, ROOT).call("rev-parse", ["--git-dir"]),
    GitRefused,
    NO_FOLDER,
  );
});
