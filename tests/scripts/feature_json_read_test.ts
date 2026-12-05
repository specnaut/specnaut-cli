// cli#763, cli#778, cli#780 — a `.specnaut/feature.json` that exists but cannot be read
// or parsed is refused in one fixed line, exit 1. No path and no reader's own
// text (jq's, python3's) reaches stderr. A file that parses but names no feature
// directory, and an absent one, still fall back to the branch. One that is a
// directory is refused, never skipped.
//
// The script's three readers, each by what PATH holds, are
// feature_json_readers_test.ts's.

import { join } from "@std/path";
import { assertOutcome, CASES, outcome, withProject } from "./feature_json_fixture.ts";
import { entry, UNREADABLE_OK } from "./script_runner.ts";

for (const c of CASES) {
  Deno.test({
    name: `feature.json: ${c.label} — ${outcome(c.expect)}`,
    ignore: c.unreadable && !UNREADABLE_OK,
    fn: () =>
      withProject(c, async (dir) => {
        const r = await entry(join(dir, ".specnaut/scripts"), "check-prerequisites", [
          "--json",
        ], dir);
        assertOutcome(c, r, dir, () => JSON.parse(r.stdout).FEATURE_DIR);
      }),
  });
}
