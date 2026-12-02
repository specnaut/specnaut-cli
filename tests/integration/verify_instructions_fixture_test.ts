import { assertEquals } from "@std/assert";
import { fixture } from "./verify_scripts_fixture.ts";
import { base, commitIndexed } from "./verify_instructions_fixture.ts";

/** The instruction fixture leaves nothing behind in the temporary folder. */

Deno.test("committing from the index leaves no temporary folder behind", async () => {
  const { root } = await fixture({ files: base() });
  const temp = await Deno.makeTempDir({ prefix: "fixture-temp-" });
  const before = Deno.env.get("TMPDIR");
  const indexed = async () =>
    (await Array.fromAsync(Deno.readDir(temp))).filter((e) => e.name.startsWith("indexed-"));
  Deno.env.set("TMPDIR", temp);
  try {
    assertEquals(await indexed(), []);
    await commitIndexed(root, ["notes.md"]);
    assertEquals(await indexed(), []);
  } finally {
    if (before === undefined) Deno.env.delete("TMPDIR");
    else Deno.env.set("TMPDIR", before);
    await Deno.remove(temp, { recursive: true });
  }
});
