import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { join } from "@std/path";
import { SandboxRefused } from "../../src/application/sandbox_ports.ts";
import { ExportRefused } from "../../src/application/untrusted_review_ports.ts";
import { reopen, systemChmod } from "../../src/infrastructure/fs_sandbox_host.ts";
import { GitBranchFetcher } from "../../src/infrastructure/git_branch_fetch.ts";
import { neutralFolder } from "../../src/infrastructure/neutral_folder.ts";
import { DenoProcessLauncher } from "../../src/infrastructure/sandbox_process.ts";
import { type GitEnv, GitRefused, UntrustedGit } from "../../src/infrastructure/untrusted_git.ts";

/**
 * A tree whose top is the folder programs start in leaves no folder outside it to start one in.
 * Each place that starts a program stops in its own terms, nothing started: git, looked up on the
 * PATH entries outside the tree, finds none there first, and is refused as git is when it finds
 * none; a git found all the same (on Windows, another drive) is refused as git; the system chmod
 * fails as a chmod run fails; the sandbox's launcher refuses the run. No test starts anything in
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

Deno.test("a fetch from a project on such a tree is refused in the export's terms first", async () => {
  const fetcher = new GitBranchFetcher(ROOT, { protocols: ["file"], env: source });
  const branch = { kind: "ref", remote: "origin", branch: "topic" } as const;
  const out = join(await Deno.makeTempDir({ prefix: "no-folder-outside-" }), "out.git");
  try {
    await assertRejects(() => fetcher.remotes(), ExportRefused, NO_ENTRY);
    await assertRejects(() => fetcher.fetch(branch, out), ExportRefused, NO_ENTRY);
  } finally {
    await Deno.remove(join(out, ".."), { recursive: true });
  }
});

Deno.test("the system chmod for such a tree fails as a chmod run fails, its reason said", async () => {
  const dir = await Deno.makeTempDir({ prefix: "no-folder-outside-" });
  try {
    const err = await assertRejects(
      () => reopen(dir, systemChmod(() => ROOT)),
      Error,
      `chmod could not open ${dir} to its owner: ${NO_FOLDER}`,
    );
    assertEquals(err.name, "Error");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("the sandbox's launcher refuses a process with no folder of its own on such a tree", () => {
  const sink = () => new WritableStream<Uint8Array>();
  const launcher = new DenoProcessLauncher(sink(), sink(), () => ROOT);
  const spec = { cmd: "true", args: [], env: {} };
  assertThrows(() => launcher.start(spec), SandboxRefused, NO_FOLDER);
  assertThrows(() => launcher.runSync(spec), SandboxRefused, NO_FOLDER);
});
