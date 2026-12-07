import { assert, assertEquals } from "@std/assert";
import { walk } from "@std/fs";
import { fromFileUrl, relative } from "@std/path";

/**
 * cli#850 — the `/board` skill was retired for `/task` (spec 037), and its scripts with it. Two
 * repository tools still called `.claude/skills/board/scripts/…` and failed at their first call. A
 * sweep, not a list of files: whatever under `scripts/` or `src/` names a path inside the retired
 * skill's `scripts/` is a caller of something that no longer exists. Upgrade code that removes the
 * retired directory names `skills/board/` alone, with reason, so the directory itself does not
 * match.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const RETIRED = "skills/board/scripts/";

Deno.test("nothing under scripts/ or src/ calls into the retired /board skill", async () => {
  const callers: string[] = [];
  let swept = 0;
  for (const dir of ["scripts", "src"]) {
    for await (const e of walk(`${ROOT}${dir}`, { includeDirs: false })) {
      swept++;
      const text = await Deno.readTextFile(e.path);
      if (text.includes(RETIRED)) callers.push(relative(ROOT, e.path));
    }
  }
  assert(swept > 100, `the sweep read ${swept} files`);
  assertEquals(callers, []);
});
