// specnaut-cli#864 — a size or boundary check that could not run names its repair.
//
// Exit 2 or 3 means the check measured nothing. The review treats that as "not measured" and
// may try the repair (`phases/review-seats.md` § A check that could not run), so every refusal
// says what to repair, for its own cause. Each reachable path is driven and its `repair:` line
// pinned on the run that took the exit; the paths no fixture can reach (an environment that
// cannot be listed, a root that cannot be entered) are held by the sweep at the end. Every
// repair line is ASCII: a legacy Windows code page mangles anything else.

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { bashPath } from "../templates/hooks/hook_sandbox.ts";
import { BOUNDARIES_CONFIG_PATH } from "../../src/domain/constitution_paths.ts";
import { BASH, FILE, ratchet, repo, run, SCRIPT, stage } from "./size_ratchet_fixture.ts";

const BASH_DIR = new URL("../../templates/core/specnaut/scripts/bash/", import.meta.url);
const BOUNDARY = bashPath(fromFileUrl(new URL("boundary-check.sh", BASH_DIR)));
const unix = Deno.build.os !== "windows";

/** The `repair:` line of a refusal, which must be printed and be plain ASCII. */
function repairLine(stderr: string): string {
  const line = stderr.split("\n").find((l) => l.trimStart().startsWith("repair: "));
  assert(line !== undefined, `no repair line in:\n${stderr}`);
  assert(/^[\x20-\x7e]*$/.test(line), `the repair line is not ASCII: ${line}`);
  return line;
}

/** Runs `bin args` in `cwd` and pins its exit and the words its repair must name. */
async function refused(code: number, cwd: string, args: string[], ...words: string[]) {
  const r = await run(BASH, args, cwd);
  assertEquals(r.code, code, r.stdout + r.stderr);
  const repair = repairLine(r.stderr);
  for (const w of words) assertStringIncludes(repair, w);
}

Deno.test("size-ratchet.sh: every refusal names the repair for its own cause", async () => {
  const dir = await repo(10, FILE("3OO", 400));
  await stage(dir, "big.ts", 20);
  const r = await ratchet(dir);
  assertEquals(r.code, 2, r.stdout + r.stderr);
  assertStringIncludes(repairLine(r.stderr), ".specnaut/memory/size-limits.md");

  const ok = await repo(10);
  const lone = join(await Deno.makeTempDir(), "size-ratchet.sh");
  await Deno.copyFile(SCRIPT, lone);
  await refused(3, ok, [bashPath(lone)], "specnaut upgrade");
  await refused(3, await Deno.makeTempDir(), [SCRIPT], "inside the project's git work tree");
  await refused(3, ok, [SCRIPT, "--bogus"], "--since <ref>");
  await refused(3, ok, [SCRIPT, "--since", "no-such-ref"], "a commit this repository holds");
});

/** A git repo holding `src/domain/order.ts` and the boundaries config given. */
async function domainRepo(cfg: string): Promise<string> {
  const dir = await Deno.makeTempDir({ prefix: "boundary-repair-" });
  await run("git", ["init", "-q"], dir);
  await Deno.mkdir(join(dir, "src/domain"), { recursive: true });
  await Deno.writeTextFile(join(dir, "src/domain/order.ts"), "export const a = 1;\n");
  await Deno.mkdir(join(dir, ".specnaut"));
  await Deno.writeTextFile(join(dir, BOUNDARIES_CONFIG_PATH), cfg);
  await run("git", ["add", "-A"], dir);
  return dir;
}
const CFG = (domain = "src/domain", forbid = "web-framework") =>
  `domain:\n  - '${domain}'\nforbid:\n  - '${forbid}'\n`;

Deno.test("boundary-check.sh: every exit 2 names the repair for its own cause", async () => {
  const ok = await domainRepo(CFG());
  await refused(2, ok, [BOUNDARY, "--bogus"], "with no argument");
  const lone = join(await Deno.makeTempDir(), "boundary-check.sh");
  await Deno.copyFile(fromFileUrl(new URL("boundary-check.sh", BASH_DIR)), lone);
  await refused(2, ok, [bashPath(lone)], "specnaut upgrade");
  await refused(2, await Deno.makeTempDir(), [BOUNDARY], "inside the project's git work tree");
  const tab = await domainRepo("domain:\n\t- src/domain\nforbid:\n  - x\n");
  await refused(2, tab, [BOUNDARY], "_config.sh");
  await refused(2, await domainRepo(CFG("src/domain", "(open")), [BOUNDARY], "extended regular");
  await refused(2, await domainRepo(CFG("../elsewhere")), [BOUNDARY], "inside the repository");

  // The index names a regular file; the work tree holds a directory, which grep cannot read.
  const dirAt = await domainRepo(CFG());
  await Deno.remove(join(dirAt, "src/domain/order.ts"));
  await Deno.mkdir(join(dirAt, "src/domain/order.ts"));
  await refused(2, dirAt, [BOUNDARY], "regular file");

  // The index names an object the repository does not hold, and the work tree has no copy.
  const blob = await domainRepo(CFG());
  const fake = "1111111111111111111111111111111111111111";
  await run("git", [
    "update-index",
    "--add",
    "--info-only",
    "--cacheinfo",
    `100644,${fake},src/domain/gone.ts`,
  ], blob);
  await refused(2, blob, [BOUNDARY], "restore that file");
});

Deno.test({
  name: "boundary-check.sh: a temporary folder it cannot create names TMPDIR",
  ignore: !unix,
  fn: async () => {
    const dir = await domainRepo(CFG());
    const r = await new Deno.Command(BASH, {
      args: [BOUNDARY],
      cwd: dir,
      env: { TMPDIR: join(dir, "no-such-folder") },
      stderr: "piped",
    }).output();
    assertEquals(r.code, 2);
    assertStringIncludes(repairLine(new TextDecoder().decode(r.stderr)), "TMPDIR");
  },
});

/** The script's code, comments dropped. */
const code = async (name: string) =>
  (await Deno.readTextFile(new URL(name, BASH_DIR))).split("\n")
    .filter((l) => !l.trimStart().startsWith("#")).join("\n");

Deno.test("no refusal in either script can leave without its repair", async () => {
  // size-ratchet.sh leaves through `refuse <exit> <why> <repair>` alone: no bare exit 2 or 3.
  for (const f of ["size-ratchet.sh", "_size_ratchet_args.sh"]) {
    assert(!/\bexit [23]\b/.test(await code(f)), `${f} exits 2 or 3 without a repair`);
  }
  // boundary-check.sh's `fail <repair> <why>`: the repair is the first argument, a literal.
  const calls = (await code("boundary-check.sh")).split("\n")
    .filter((l) => /(^|[|&{;]\s*|^\s*)fail\s/.test(l) && !/^\s*fail\(\)/.test(l));
  assert(calls.length >= 10, `the sweep found only ${calls.length} fail calls`);
  for (const c of calls) {
    assert(/\bfail "[^"$]+" ("|\\$)/.test(c), `a fail call without its repair: ${c}`);
  }
});
