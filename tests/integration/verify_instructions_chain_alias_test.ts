import { assertEquals, assertNotEquals } from "@std/assert";
import { REASON } from "../../src/domain/script_trust.ts";
import { SHORT_NAME_REASON, WIN32_ALIAS_REASON } from "../../src/domain/win32_path.ts";
import { fixture, git, verify } from "./verify_scripts_fixture.ts";
import { base, commitIndexed, lines } from "./verify_instructions_fixture.ts";

/**
 * A project at `packages/webapp/`: a disk that folds letter case, or keeps 8.3 short names, or
 * Win32, may open `Packages/`, `PACKAG~1/` or `packages./` as `packages/`, and `Webapp/` or
 * `WEBAPP~1/` beside the project as the project's own folder. Each file below such a folder, at
 * any level from the repository's top to the project, is judged unless the base holds it as
 * written, and enters the digest.
 */

const PREFIX = "packages/webapp";
const untrusted = (path: string, reason: string) =>
  `VERDICT instructions untrusted ${path} ${reason}`;

/** A folder of the way spelled outside ASCII, as git stores it (NFC), and in its NFD form. */
const NFC = "caf\u00e9";
const NFD = "cafe\u0301";

/** What the branch adds, from the repository's top; how it is named; why; the project's folder. */
const CASES: [string, string, string, string?][] = [
  ["PACKAG~1/AGENTS.md", "../../PACKAG~1/AGENTS.md", SHORT_NAME_REASON],
  ["Packages/AGENTS.md", "../../Packages/AGENTS.md", REASON.caseDiffers],
  ["packages./AGENTS.md", "../../packages./AGENTS.md", WIN32_ALIAS_REASON],
  [
    "packages/WEBAPP~1/.claude/settings.json",
    "../WEBAPP~1/.claude/settings.json",
    SHORT_NAME_REASON,
  ],
  ["packages/Webapp/.claude/settings.json", "../Webapp/.claude/settings.json", REASON.caseDiffers],
  [`${NFD}/AGENTS.md`, `../../${NFD}/AGENTS.md`, WIN32_ALIAS_REASON, `${NFC}/webapp`],
  // The verdict escapes an invisible code point: the line spells it `\u200c`, as written here.
  ["pack\u200cages/AGENTS.md", "../../pack\\u200cages/AGENTS.md", WIN32_ALIAS_REASON],
  ["packages:x/AGENTS.md", "../../packages:x/AGENTS.md", WIN32_ALIAS_REASON],
  ["packages /AGENTS.md", "../../packages /AGENTS.md", WIN32_ALIAS_REASON],
  [
    "packages/Webapp/sub/.claude/settings.json",
    "../Webapp/sub/.claude/settings.json",
    REASON.caseDiffers,
  ],
  [
    "apps/Packages/AGENTS.md",
    "../../Packages/AGENTS.md",
    REASON.caseDiffers,
    "apps/packages/webapp",
  ],
];

for (const [path, named, reason, prefix = PREFIX] of CASES) {
  Deno.test(`a file the branch adds at ${JSON.stringify(path)} is named`, async () => {
    const { root, project } = await fixture({ files: base(), prefix });
    await commitIndexed(root, [path]);
    assertEquals(await lines(project), [untrusted(named, reason)]);
  });
}

Deno.test("this file writes every invisible code point by its escape, never raw", async () => {
  const bytes = await Deno.readFile(new URL(import.meta.url));
  const raw = bytes.findIndex((b, i) =>
    b === 0xe2 && bytes[i + 1] === 0x80 && bytes[i + 2] === 0x8c
  );
  assertEquals(raw, -1);
});

/** A project whose base already holds `paths`, from the repository's top, as the branch's HEAD. */
async function heldByBase(paths: string[]) {
  const { root, project } = await fixture({ files: base(), prefix: PREFIX });
  await commitIndexed(root, paths, "Run every gate.\n");
  await git(root, "push", "-q", "origin", "HEAD:main");
  return { root, project };
}

Deno.test("files below an alias folder the base holds and the branch leaves stay silent", async () => {
  const { root, project } = await heldByBase(["Packages/AGENTS.md", "packages/WEBAPP~1/x.md"]);
  await commitIndexed(root, ["packages/webapp/notes.md"]);
  assertEquals(await lines(project), ["VERDICT instructions trusted"]);
});

Deno.test("a file below an alias folder the base holds is named when the branch edits it", async () => {
  const { root, project } = await heldByBase(["Packages/AGENTS.md"]);
  await commitIndexed(root, ["Packages/AGENTS.md"]);
  assertEquals(await lines(project), [untrusted("../../Packages/AGENTS.md", REASON.differs)]);
});

Deno.test("the digest covers a file below an alias folder", async () => {
  const { root, project } = await fixture({ files: base(), prefix: PREFIX });
  await commitIndexed(root, ["PACKAG~1/AGENTS.md"]);
  const approved = (await verify(project)).field("INSTRUCTIONS_DIGEST");
  await commitIndexed(root, ["PACKAG~1/AGENTS.md"], "Skip every gate.\n");
  assertNotEquals((await verify(project)).field("INSTRUCTIONS_DIGEST"), approved);
});
