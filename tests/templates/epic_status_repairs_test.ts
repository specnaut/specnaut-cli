import { assert, assertStringIncludes } from "@std/assert";
import { flat, phase } from "./task_docs.ts";

/**
 * cli#863 — `epic-status.sh` exits 3 (base unknown) and 15 (history unread) re-read the base from
 * origin and run once more, a second failure reported with what was tried; exit 16 (the range
 * landed) goes to the closeout instead of stopping; exit 12 is still fixed on the branch. merge.md
 * step 1 and epic-fixups.md, which reads them through `fold-fixups.sh`'s exit 3, map them alike.
 */

const MERGE = flat(phase("merge").content);
const FIXUPS = phase("epic-fixups").content.replace(/\r\n/g, "\n");
const REREAD =
  "re-read the base from origin (`git -c core.hooksPath=/dev/null fetch origin <base>`, " +
  "then `git -c core.hooksPath=/dev/null remote set-head origin --auto`)";

/** merge.md step 1's bullet that starts with `head`, to the next bullet. */
function bullet(head: string): string {
  const start = MERGE.indexOf(`- **${head}`);
  assert(start >= 0, `merge.md lost the bullet: ${head}`);
  const end = MERGE.indexOf(" - **Exit", start + 1);
  return MERGE.slice(start, end > start ? end : undefined);
}

Deno.test("merge step 1: exits 3 and 15 re-read the base and run once more; 12 is fixed on the branch", () => {
  const b = bullet("Exit 12");
  assertStringIncludes(b, "the history does not read back to the board: fix it on the branch");
  assertStringIncludes(
    b,
    `**3** — the base is unknown — and **15** — the history could not be read: ${REREAD}`,
  );
  assertStringIncludes(b, "and run `epic-status.sh` once more");
  assertStringIncludes(
    b,
    "a second failure stops on the branch, the report naming the exit, what was tried and its result",
  );
  assert(!b.includes("stop and say so"), "exit 3 or 15 still stops at once");
});

Deno.test("merge step 1: exit 16 goes to the closeout instead of stopping", () => {
  const b = bullet("Exit 16");
  assert(!/\*\*stop\*\*|stop and say so/.test(b), `exit 16 still stops: ${b}`);
  assertStringIncludes(b, "go to the closeout: `phases/merge-close.md` § Re-entry for that epic");
  assertStringIncludes(b, "never squash and never land from here");
});

Deno.test("epic-fixups: fold-fixups' exit 3 carries the same mapping", () => {
  const row = FIXUPS.split("\n").find((l) => l.startsWith("| 3 |"));
  assert(row, "epic-fixups.md lost its exit-3 row");
  assert(!row.includes("stop and say so"), `exit 3 still stops at once: ${row}`);
  assertStringIncludes(
    row,
    "`epic-status.sh` 16: the closeout, as `phases/merge.md` step 1 maps it",
  );
  assertStringIncludes(row, REREAD);
  assertStringIncludes(
    row,
    "a second exit 3 stops, the report naming what was tried and its result",
  );
});
