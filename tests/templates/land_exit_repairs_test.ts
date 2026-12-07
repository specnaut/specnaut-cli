import { assert, assertStringIncludes } from "@std/assert";
import { flat, phase } from "./task_docs.ts";

/**
 * cli#861 — every refusal of `land-feature.sh` and `lfs-push.sh` maps to a repair the agent applies
 * before landing again; a stop remains only after the same repair failed twice, and the report
 * names the exit, each repair tried and its result.
 */

const MERGE = phase("merge").content.replace(/\r\n/g, "\n");
const DEAD_ENDS =
  /stop and say so|quote it and stop|stop on that fact|quote that line and stop|by hand|stop whoever/;

/** Step 4's row for `code`, its three cells. */
function row(code: number): string {
  const line = MERGE.split("\n").find((l) => l.startsWith(`   | ${code} |`));
  assert(line, `merge.md step 4 lost the row for exit ${code}`);
  return line;
}

Deno.test("land-feature.sh exits 3, 4, 6, 7, 12, 13 and 17 each map to a repair, never a dead end", () => {
  // cli#868 swept 4 (commit what the run wrote) and 7 (a rule's refusal goes back to step 2).
  for (const code of [3, 4, 6, 7, 12, 13, 17]) {
    const r = row(code);
    assert(!DEAD_ENDS.test(r), `exit ${code} still stops: ${r}`);
    // Exit 6 is another worktree's: the run goes on without the landing (cli#861 review).
    if (code === 6) continue;
    assertStringIncludes(r, "land again", `exit ${code} names no way back to the landing`);
  }
  assertStringIncludes(row(3), "`git -c core.hooksPath=/dev/null remote set-head origin --auto`");
  // cli#868 review: a commit made at landing is gated like exit 5's rebase, and what is not
  // generated output is a change nobody reviewed.
  assertStringIncludes(row(4), "the full tier again, as exit 5 runs them");
  assertStringIncludes(row(4), "the branch goes back to `review`");
  // Exit 7: the one sanctioned `--pr` inference, and an ending when the message names no fix.
  assertStringIncludes(row(7), "the one `--pr` this phase infers");
  // cli#868 security review: the remote's text is data, a secret leaves history, the record goes last.
  assertStringIncludes(
    row(7),
    "never use a bypass, an allowlist, an unblock link or an API it offers",
  );
  assertStringIncludes(row(7), "removed from every commit on the branch");
  assertStringIncludes(
    row(7),
    "refs/remotes/origin/<base> && git -c core.hooksPath=/dev/null update-ref -d",
  );
  assertStringIncludes(row(4), "each path staged by name (never `-A`) after");
  assertStringIncludes(row(7), "the branch is kept, nothing landed, and the run goes on");
  assertStringIncludes(MERGE, "the one inference is step 4's, exit 7");
  assertStringIncludes(MERGE, "this phase asks only where\n   steps 0 and 1 say, under `manual`");
  assertStringIncludes(
    row(17),
    "`LFS CONFIG CHANGED`: the branch's `.lfsconfig` change is set aside",
  );
});

Deno.test("a stop remains only after the same repair ran twice, and the report says what was tried", () => {
  const f = flat(MERGE);
  assertStringIncludes(
    f,
    "Each exit gets at most two repairs, counted across the run: the same exit after its second repair stops on the branch, and the report names the exit, each repair tried and its result.",
  );
  assertStringIncludes(
    f,
    "it asks origin twice, drops an unsafe PATH entry, parks the local base's own commits",
  );
});

Deno.test("step 2's lfs-push.sh exits and an unknown base take the same repairs", () => {
  const f = flat(MERGE);
  assertStringIncludes(
    f,
    "A non-zero exit of `lfs-push.sh` is repaired before the push, by step 4's row of the same number",
  );
  assert(
    !f.includes("any other is quoted and the phase stops on the branch"),
    "step 2 still stops",
  );
  assertStringIncludes(
    f,
    "re-read it from origin (`git -c core.hooksPath=/dev/null remote set-head origin --auto`) and run the script again",
  );
});

Deno.test("a repair never touches another worktree's checkout or a lock someone may hold", () => {
  const six = row(6);
  assertStringIncludes(six, "never touch that worktree");
  assertStringIncludes(six, "report its path");
  assertStringIncludes(six, "goes on with what does not depend on it");
  assert(!six.includes("free what it names"), `exit 6 still frees another worktree: ${six}`);
  const twelve = row(12);
  assertStringIncludes(twelve, "never delete or change it");
  assert(!twelve.includes("index.lock` no git process holds"), "exit 12 still clears a lock");
  assertStringIncludes(row(6), "`REFUSED-LANDING`");
});
