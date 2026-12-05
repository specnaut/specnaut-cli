import { assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";

const root = fromFileUrl(new URL("../../", import.meta.url));
const read = (rel: string) => Deno.readTextFile(`${root}${rel}`);

Deno.test("auto-chain template keeps the local merge approval", async () => {
  const chain = await read("templates/core/skills/task/phases/auto-chain.md");
  // the local "Ready to merge?" prompt is preserved for `merge: manual`
  assertStringIncludes(chain, "Ready to merge?");
});
