import { assert, assertEquals } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";
import { answer, ghIssue, gitProject, readItems, removeRead } from "./read_items_fixture.ts";

/**
 * `read-items.sh`'s limits: the cap on each field, and the arguments it
 * refuses before any tracker is reached. Real
 * scripts, a stand-in `gh` that answers one GraphQL issue per number.
 */

Deno.test("read-items: a field past its cap is cut, and its tag says so", async () => {
  const p = await gitProject("github");
  await answer(p, 7, ghIssue({ body: "é".repeat(70000), title: "t".repeat(600) }));
  const { r, read } = await readItems(p, ["7"]);
  try {
    assertEquals(r.code, 0, r.stderr);
    const by = (f: string) => read!.blocks.find((b) => b.field === f)!;
    assertEquals([by("body").truncated, by("body").value.length], [true, 65536]);
    assertEquals([by("title").truncated, by("title").value.length], [true, 512]);
  } finally {
    await removeRead(read);
    await p.cleanup();
  }
});

Deno.test("read-items: a refused argument prints nothing and reaches no tracker", async () => {
  const p = await gitProject("github");
  try {
    await answer(p, 7, ghIssue({ body: "Plain." }));
    for (
      const args of [
        [],
        ["Groom"],
        ["@/etc/hosts"],
        ["https://github.com/acme/other/issues/7"],
        ["--status", "Ready"],
        ["--repo", "acme/other", "7"],
        ["7", "7x"],
      ]
    ) {
      const r = await p.run("read-items.sh", args);
      assertEquals([r.code, r.stdout], [2, ""], `${JSON.stringify(args)}\n${r.stderr}`);
      assert(!r.calls.includes("graphql"), `${JSON.stringify(args)} reached gh:\n${r.calls}`);
    }
  } finally {
    await p.cleanup();
  }
});

Deno.test("read-items: no git work tree is needed to read", async () => {
  const p = await project("github");
  let read;
  try {
    await answer(p, 7, ghIssue({ body: "Plain." }));
    const out = await readItems(p, ["7"]);
    read = out.read;
    assertEquals(out.r.code, 0, out.r.stderr);
    assertEquals(read!.items, "7");
  } finally {
    await removeRead(read);
    await p.cleanup();
  }
});
