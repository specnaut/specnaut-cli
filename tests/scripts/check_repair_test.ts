// specnaut-cli#864 — a size or boundary check that could not run names its repair.
//
// Exit 2 of either script means the check measured nothing: an unreadable config, a helper
// missing beside it. The review treats that as "not measured" and tries the repair once
// (`phases/review-seats.md` § A check that could not run), so the refusal itself must say
// what to repair. Each case pins the `repair:` line on the very run that took the exit, never
// on the script's text, and the line is ASCII: a legacy Windows code page mangles anything else.

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { bashPath } from "../templates/hooks/hook_sandbox.ts";
import { BOUNDARIES_CONFIG_PATH } from "../../src/domain/constitution_paths.ts";
import { BASH, FILE, ratchet, repo, run, SCRIPT, stage } from "./size_ratchet_fixture.ts";

const BOUNDARY = bashPath(fromFileUrl(
  new URL("../../templates/core/specnaut/scripts/bash/boundary-check.sh", import.meta.url),
));

/** The `repair:` line of a refusal, which must be printed and be plain ASCII. */
function repairLine(stderr: string): string {
  const line = stderr.split("\n").find((l) => l.trimStart().startsWith("repair: "));
  assert(line !== undefined, `no repair line in:\n${stderr}`);
  assert(/^[\x20-\x7e]*$/.test(line), `the repair line is not ASCII: ${line}`);
  return line;
}

Deno.test("size-ratchet.sh: an unreadable config is exit 2 and names the file and its grammar", async () => {
  const dir = await repo(10, FILE("3OO", 400));
  await stage(dir, "big.ts", 20);
  const r = await ratchet(dir);
  assertEquals(r.code, 2, r.stdout + r.stderr);
  const repair = repairLine(r.stderr);
  assertStringIncludes(repair, ".specnaut/size-limits.yml");
  assertStringIncludes(repair, ".specnaut/memory/size-limits.md");
  assertStringIncludes(repair, "run the check again");
});

Deno.test("size-ratchet.sh: a helper missing beside it is exit 3 and names specnaut upgrade", async () => {
  const dir = await repo(10);
  const lone = join(await Deno.makeTempDir(), "size-ratchet.sh");
  await Deno.copyFile(SCRIPT, lone);
  const r = await run(BASH, [bashPath(lone)], dir);
  assertEquals(r.code, 3, r.stdout + r.stderr);
  assertStringIncludes(repairLine(r.stderr), "specnaut upgrade");
});

Deno.test("boundary-check.sh: every exit 2 names its repair", async () => {
  const dir = await Deno.makeTempDir({ prefix: "boundary-repair-" });
  await run("git", ["init", "-q"], dir);
  await Deno.mkdir(join(dir, ".specnaut"));
  await Deno.writeTextFile(
    join(dir, BOUNDARIES_CONFIG_PATH),
    "domain:\n\t- src/domain\nforbid:\n  - x\n",
  );
  const r = await run(BASH, [BOUNDARY], dir);
  assertEquals(r.code, 2, r.stdout + r.stderr);
  const repair = repairLine(r.stderr);
  assertStringIncludes(repair, "_config.sh");
  assertStringIncludes(repair, "specnaut upgrade");
  assertStringIncludes(repair, "run the check again");

  // Another cause, the same exit and the same repair: it is printed by the one exit path.
  const usage = await run(BASH, [BOUNDARY, "--bogus"], dir);
  assertEquals(usage.code, 2, usage.stdout + usage.stderr);
  repairLine(usage.stderr);
});
