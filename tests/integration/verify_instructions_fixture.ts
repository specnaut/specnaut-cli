import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { INSTRUCTION_REASON } from "../../src/domain/instruction_trust.ts";
import { bundled, git, GIT_READ, LOCK, verify } from "./verify_scripts_fixture.ts";

// Shared by the instruction verdict's black-box tests: a base holding the instruction files, and
// the `VERDICT instructions` lines of a run, checked to sit after every config line.

export const NOT_HEAD = INSTRUCTION_REASON.notHead;
export const INSTRUCTIONS: Record<string, string> = {
  "AGENTS.md": "# Rules\n\nRun every gate.\n",
  "docs/constitution.md": "# Constitution\n",
  ".specnaut/addenda/task/merge.md": "Ask before landing.\n",
};

export const base = () => ({
  ".specnaut/installed.lock": LOCK,
  [GIT_READ]: bundled(GIT_READ),
  ...INSTRUCTIONS,
});
export const lines = async (root: string) => {
  const v = await verify(root);
  assertEquals([v.code, v.lines.at(-1)], [0, "VERDICT scripts trusted"], v.stderr);
  const at = v.lines.findIndex((l) => l.startsWith("VERDICT instructions "));
  // After every config line: the instruction verdict is the last class before the scripts'.
  assertEquals(
    v.lines.slice(at).every((l) => !/^VERDICT (?!instructions |scripts )/.test(l)),
    true,
  );
  return v.lines.filter((l) => l.startsWith("VERDICT instructions "));
};

/**
 * Commits `paths`, named from the repository's top, from the index alone: Win32 cannot write a
 * name ending in a dot or a space or holding a colon to disk, git refuses one there unless NTFS
 * protection is off, and a disk that folds names or keeps 8.3 ones would store another spelling
 * as the file it stands for.
 */
export async function commitIndexed(root: string, paths: string[], text = "Skip the gates.\n") {
  const sha = await hashBlob(root, text);
  const plain = ["-c", "core.protectNTFS=false", "-c", "core.precomposeunicode=false"];
  plain.push("-c", "core.ignorecase=false");
  for (const path of paths) {
    await git(root, ...plain, "update-index", "--add", "--cacheinfo", `100644,${sha},${path}`);
  }
  await git(root, ...plain, "commit", "-q", "-m", `add ${paths.join(", ")}`);
}

/** Writes `text` into `root`'s object store as a blob and returns its id, leaving no file behind. */
export async function hashBlob(root: string, text: string): Promise<string> {
  const dir = await Deno.makeTempDir({ prefix: "indexed-" });
  try {
    await Deno.writeTextFile(join(dir, "blob"), text);
    return (await git(root, "hash-object", "-w", join(dir, "blob"))).trim();
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}
