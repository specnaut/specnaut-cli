import { assertEquals } from "@std/assert";
import { fixture } from "./verify_scripts_fixture.ts";
import { base, commitIndexed } from "./verify_instructions_fixture.ts";

/** The instruction fixture leaves nothing behind in the temporary folder. */

Deno.test("committing from the index leaves no temporary folder behind", async () => {
  const { root } = await fixture({ files: base() });
  const temp = await Deno.makeTempDir({ prefix: "fixture-temp-" });
  // Each platform names its temporary folder by one of these: Windows by TMP or TEMP.
  const names = ["TMPDIR", "TMP", "TEMP"];
  const before = names.map((n) => Deno.env.get(n));
  const indexed = async () =>
    (await Array.fromAsync(Deno.readDir(temp))).filter((e) => e.name.startsWith("indexed-"));
  for (const n of names) Deno.env.set(n, temp);
  try {
    assertEquals(await indexed(), []);
    await commitIndexed(root, ["notes.md"]);
    assertEquals(await indexed(), []);
  } finally {
    names.forEach((n, i) =>
      before[i] === undefined ? Deno.env.delete(n) : Deno.env.set(n, before[i]!)
    );
    await Deno.remove(temp, { recursive: true });
  }
});
