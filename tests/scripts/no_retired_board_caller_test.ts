import { assertEquals } from "@std/assert";
import { walk } from "@std/fs";
import { fromFileUrl, relative } from "@std/path";

/**
 * cli#850 — the `/board` skill was retired for `/task` (spec 037), and its scripts with it. Two
 * repository tools still called `.claude/skills/board/scripts/…` and failed at their first call. A
 * sweep, not a list of files: whatever under `scripts/` or `src/` names a path inside the retired
 * skill is a caller of something that no longer exists. A check that the skill is *absent* names
 * the directory alone, never a path inside it, so it does not match.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const RETIRED = "skills/board/";

Deno.test("nothing under scripts/ or src/ calls into the retired /board skill", async () => {
  const callers: string[] = [];
  for (const dir of ["scripts", "src"]) {
    for await (const e of walk(`${ROOT}${dir}`, { includeDirs: false })) {
      const text = await Deno.readTextFile(e.path);
      if (text.includes(RETIRED)) callers.push(relative(ROOT, e.path));
    }
  }
  assertEquals(callers, []);
});
