import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { type Backend, BACKENDS, localItem, project, SCRIPTS } from "./backlog_tracker_fixture.ts";

/**
 * Every backlog script that takes an issue id accepts digits and nothing else,
 * through `require_issue_number` (its backend's `_config.sh`, or project's `item-record.sh`). An id reaches a
 * URL path, a query variable, a JSON number or a file glob, so a value that is
 * a URL, a flag, an `@file` argument, query text or a relative path is refused
 * with exit 2 (the script's own usage code where it has another) before
 * anything carries it to a tracker or the file system.
 */

const NOT_IDS = [
  "https://github.com/acme/other/issues/1",
  '1){id}} mutation{closeIssue(input:{issueId:"x"}){clientMutationId}}#',
  "@/etc/hosts",
  "--repo=acme/other",
  "../decoy",
  "0",
  "12345678901",
];

/** [script, its arguments around the id, the exit a refusal takes]. */
type Case = [string, (id: string) => string[], number];
const READ: Case = ["item-record.sh", (id) => [id], 2];
const CASES: Record<Backend, Case[]> = {
  github: [READ, ["set-status.sh", (id) => [id, "Ready"], 2]],
  gitlab: [READ],
  local: [READ],
  project: [READ],
};

/** Whether any logged argument carries `id` — whole, for an id too short to search for. */
const reached = (calls: string, id: string) =>
  calls.split(/[\t\n]/).some((f) => f === id || (id.length > 2 && f.includes(id)));

const marker = (script: string) => `${script}: not an issue number:`;

for (const backend of BACKENDS) {
  for (const [script, args, code] of CASES[backend]) {
    Deno.test(`${backend} ${script}: an id that is not a number is refused before any tracker call`, async () => {
      const p = await project(backend);
      try {
        await p.write(".specnaut/decoy-x.md", "untouched\n");
        for (const id of NOT_IDS) {
          const r = await p.run(script, args(id));
          const seen = `${id}\n${r.stdout}${r.stderr}`;
          assertEquals(r.code, code, seen);
          assertStringIncludes(r.stderr, marker(script), seen);
          assert(!reached(r.calls, id), `${id} reached the tracker:\n${r.calls}`);
          assertEquals(await p.read(".specnaut/decoy-x.md"), "untouched\n", seen);
        }
      } finally {
        await p.cleanup();
      }
    });
  }
}

Deno.test("local: a zero-padded id names that item, read in base 10", async () => {
  const p = await project("local");
  try {
    // 042 read as octal is 34: the wrong item, silently.
    await p.write(".specnaut/backlog/034-decoy.md", localItem("034", "Decoy"));
    await p.write(".specnaut/backlog/042-target.md", localItem("042", "Target"));
    const r = await p.run("item-record.sh", ["042"]);
    assertEquals(r.code, 0, r.stderr);
    assertEquals(JSON.parse(r.stdout).title, "Target");
  } finally {
    await p.cleanup();
  }
});

Deno.test("github: a zero-padded id reaches gh as the bare number", async () => {
  const p = await project("github");
  try {
    const r = await p.run("set-status.sh", ["007", "Ready"]);
    assertEquals(r.code, 0, r.stderr);
    assertStringIncludes(r.calls, "--url\thttps://github.com/acme/my-app/issues/7\t");
    assert(!r.calls.includes("007"), r.calls);
  } finally {
    await p.cleanup();
  }
});

/** The helper's body, from its declaration to its closing brace. */
async function helper(rel: string): Promise<string> {
  const text = await Deno.readTextFile(join(SCRIPTS, rel));
  const start = text.indexOf("require_issue_number() {");
  assert(start >= 0, `${rel} has no require_issue_number`);
  return text.slice(start, text.indexOf("\n}\n", start) + 2);
}

Deno.test("every backend carries the same require_issue_number", async () => {
  const github = await helper("github/_config.sh");
  for (const rel of ["gitlab/_config.sh", "local/_config.sh", "project/item-record.sh"]) {
    assertEquals(await helper(rel), github, rel);
  }
});
