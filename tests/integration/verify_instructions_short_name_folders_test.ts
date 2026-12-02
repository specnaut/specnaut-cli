import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { SHORT_NAME_REASON } from "../../src/domain/win32_path.ts";
import { commitAll, fixture, git, write } from "./verify_scripts_fixture.ts";
import { base, commitIndexed, lines } from "./verify_instructions_fixture.ts";

/**
 * Which long name a short name stands for is decided by the other names of its folder. A short
 * name the base holds as written is trusted only while each folder holding one of its short names
 * holds the same names, of the same kinds, at HEAD and at the base's tip.
 */

const SETTINGS = "CLAUDE~1/settings.json";
const named = (path: string) => `VERDICT instructions untrusted ${path} ${SHORT_NAME_REASON}`;

/** A project whose base holds `files` beside the instruction files, the branch checked out. */
async function held(files: Record<string, string>) {
  return (await fixture({ files: { ...base(), ...files } })).root;
}

async function edit(root: string, files: Record<string, string>) {
  await write(root, files);
  await commitAll(root, "edit");
}

Deno.test("a folder the branch adds beside a held short name names it", async () => {
  const root = await held({ [SETTINGS]: "{}\n" });
  await edit(root, { ".claude/notes.txt": "x\n" });
  assertEquals(await lines(root), [named(SETTINGS)]);
});

Deno.test("a folder the branch deletes beside a held short name names it", async () => {
  const root = await held({ [SETTINGS]: "{}\n", "claude-old/x.md": "x\n" });
  await Deno.remove(join(root, "claude-old"), { recursive: true });
  await commitAll(root, "drop a folder");
  assertEquals(await lines(root), [named(SETTINGS)]);
});

Deno.test("a change inside a sibling folder leaves a held short name trusted", async () => {
  const root = await held({ [SETTINGS]: "{}\n", "src/a.ts": "x\n" });
  await edit(root, { "src/x.ts": "y\n" });
  assertEquals(await lines(root), ["VERDICT instructions trusted"]);
});

Deno.test("a name the branch adds in a held short name's own folder names it", async () => {
  const root = await held({ "data/AGENTS~1.MD": "Run every gate.\n" });
  await edit(root, { "data/other.txt": "x\n" });
  assertEquals(await lines(root), [named("data/AGENTS~1.MD")]);
});

Deno.test("a sibling whose kind the branch changes names a held short name", async () => {
  const root = await held({ [SETTINGS]: "{}\n", ".claude": "a file\n" });
  await Deno.remove(join(root, ".claude"));
  await edit(root, { ".claude/x.md": "x\n" });
  assertEquals(await lines(root), [named(SETTINGS)]);
});

Deno.test("a held short-name folder Win32 reads with a trailing space is named on a change", async () => {
  const { root } = await fixture({ files: base() });
  await commitIndexed(root, ["CLAUDE~1 /settings.json"], "{}\n");
  await git(root, "push", "-q", "origin", "HEAD:main");
  await commitIndexed(root, ["notes.md"]);
  assertEquals(await lines(root), [named("CLAUDE~1 /settings.json")]);
});

Deno.test("a nested instruction file below a held short-name folder is named on a change", async () => {
  const root = await held({ "CLAUDE~1/CLAUDE.md": "Run every gate.\n" });
  await edit(root, { ".claude/notes.txt": "x\n" });
  assertEquals(await lines(root), [named("CLAUDE~1/CLAUDE.md")]);
});

Deno.test("a name added in another spelling of a held short name's folder names it", async () => {
  const root = await held({ "data/AGENTS~1.MD": "Run every gate.\n" });
  await commitIndexed(root, ["DATA/x"]);
  assertEquals(await lines(root), [named("data/AGENTS~1.MD")]);
});
