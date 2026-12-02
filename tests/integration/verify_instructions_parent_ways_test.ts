import { assert, assertEquals } from "@std/assert";
import { join } from "@std/path";
import { NOT_A_FOLDER, NOT_A_FOLDER_ON_BASE } from "../../src/domain/instruction_scope.ts";
import { SHORT_NAME_REASON, WIN32_ALIAS_REASON } from "../../src/domain/win32_path.ts";
import { fixture, git, verify } from "./verify_scripts_fixture.ts";
import { base, commitIndexed, lines } from "./verify_instructions_fixture.ts";

/**
 * A project at `packages/webapp/`. Each folder on the way to it must be a folder at HEAD and at
 * the base's tip, and a short name above it that the base holds is trusted only while its folder
 * holds the same entries at both.
 */

const PREFIX = "packages/webapp";
const untrusted = (path: string, reason: string) =>
  `VERDICT instructions untrusted ${path} ${reason}`;

/** A project whose base holds `paths`, from the repository's top, as the branch's HEAD. */
async function heldByBase(paths: string[]) {
  const { root, project } = await fixture({ files: base(), prefix: PREFIX });
  await commitIndexed(root, paths, "Run every gate.\n");
  await git(root, "push", "-q", "origin", "HEAD:main");
  return { root, project };
}

const HELD = ["GITATT~1", "top.md", "packages/WEBAPP~1/x.md", "packages/side.md"];

Deno.test("short names above the project the base holds stay silent on an unrelated branch", async () => {
  const { root, project } = await heldByBase(HELD);
  await commitIndexed(root, ["packages/webapp/notes.md"]);
  assertEquals(await lines(project), ["VERDICT instructions trusted"]);
});

/** A sibling at each level, and the short name beside it a deletion names. */
const SIBLINGS = [["top.md", "../../GITATT~1"], ["packages/side.md", "../WEBAPP~1/x.md"]];

for (const [sibling, named] of SIBLINGS) {
  Deno.test(`a sibling the branch deletes names the short name beside it: ${named}`, async () => {
    const { root, project } = await heldByBase(HELD);
    await git(root, "rm", "-q", "--cached", sibling);
    await git(root, "commit", "-q", "-m", `drop ${sibling}`);
    assertEquals(await lines(project), [untrusted(named, SHORT_NAME_REASON)]);
  });
}

/** Commits a link at `path`, from the repository's top, in place of what the index holds there. */
async function linkAt(root: string, path: string) {
  const dir = await Deno.makeTempDir({ prefix: "link-" });
  await Deno.writeTextFile(join(dir, "target"), "elsewhere");
  const sha = (await git(root, "hash-object", "-w", join(dir, "target"))).trim();
  await Deno.remove(dir, { recursive: true });
  await git(root, "rm", "-r", "-q", "--cached", path);
  await git(root, "update-index", "--add", "--cacheinfo", `120000,${sha},${path}`);
  await git(root, "commit", "-q", "-m", `link ${path}`);
}

/** The instruction lines of a run whose HEAD may hold no project: the scripts aside. */
const instructionLines = async (project: string) =>
  (await verify(project)).lines.filter((l) => l.startsWith("VERDICT instructions "));

Deno.test("a folder on the way that HEAD holds as a link is not a folder", async () => {
  const { root, project } = await fixture({ files: base(), prefix: PREFIX });
  await linkAt(root, "packages");
  assert((await instructionLines(project)).includes(untrusted("../../packages", NOT_A_FOLDER)));
});

Deno.test("the project's own folder that HEAD holds as a link is not a folder", async () => {
  const { root, project } = await fixture({ files: base(), prefix: PREFIX });
  await linkAt(root, PREFIX);
  assert((await instructionLines(project)).includes(untrusted("../webapp", NOT_A_FOLDER)));
});

Deno.test("a file beside a folder on the way that Win32 opens as it is named", async () => {
  const { root, project } = await fixture({ files: base(), prefix: PREFIX });
  await commitIndexed(root, ["packages."]);
  assertEquals(await lines(project), [untrusted("../../packages.", WIN32_ALIAS_REASON)]);
});

Deno.test("a folder on the way that the base's tip holds as a link is not a folder on base", async () => {
  const { root, project } = await fixture({ files: base(), prefix: PREFIX });
  const head = (await git(root, "rev-parse", "HEAD")).trim();
  await linkAt(root, "packages");
  await git(root, "push", "-q", "origin", "HEAD:main");
  await git(root, "reset", "-q", head);
  const named = untrusted("../../packages", NOT_A_FOLDER_ON_BASE);
  assert((await instructionLines(project)).includes(named));
});
