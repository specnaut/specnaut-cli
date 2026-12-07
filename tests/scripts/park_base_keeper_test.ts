import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { git, type Sandbox, sandbox } from "./git_sandbox.ts";
import { shim } from "./git_shim.ts";

/**
 * cli#861 review — which branch keeps the local base's own commits, and how `park-base.sh` says
 * it chose it, decide what the intake gate lands. Only a branch pointing at the base's tip keeps
 * them; only one whose own push `land-feature.sh` recorded as refused is `REFUSED-LANDING`, the one
 * class the gate lands. A branch that merely contains the tip is never chosen, so never landed.
 */

const shimmed = { ignore: Deno.build.os === "windows" };

/** A clone whose local main holds one commit origin lacks; returns its sha. */
async function baseAhead(sb: Sandbox): Promise<string> {
  return await sb.commit("l", "l\n", "chore: local only");
}

Deno.test("a branch that only contains the base's tip is never the keeper", async () => {
  const sb = await sandbox();
  try {
    const local = await baseAhead(sb);
    await git(sb.work, "switch", "--quiet", "-c", "wip");
    const wip = await sb.commit("w", "w\n", "wip: someone's unreviewed work");
    const r = await sb.script("park-base.sh");
    assertEquals(r.code, 0, r.stderr);
    const keeper = `specnaut/unpushed-${local.slice(0, 12)}`;
    assertEquals(r.stdout, `PARKED main ${local.slice(0, 12)} 1 commit(s) on ${keeper} NEW\n`);
    assertEquals(await git(sb.work, "rev-parse", "wip"), wip, "the containing branch moved");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("a refused push is recorded, classed REFUSED-LANDING, and cleared once it lands", async () => {
  const sb = await sandbox();
  try {
    await git(sb.work, "switch", "--quiet", "-c", "feature");
    const head = await sb.commit("f", "x\n", "feat(7): a feature");
    await sb.refusePushes();
    assertEquals((await sb.script("land-feature.sh")).code, 7);
    assertEquals(await git(sb.work, "rev-parse", "refs/specnaut/refused/feature"), head);
    const r = await sb.script("park-base.sh");
    assertEquals(r.code, 0, r.stderr);
    assertEquals(
      r.stdout,
      `PARKED main ${head.slice(0, 12)} 1 commit(s) on feature REFUSED-LANDING\n`,
    );
    await Deno.writeTextFile(join(sb.root, "allow"), "");
    await git(sb.work, "switch", "--quiet", "feature");
    assertEquals((await sb.script("land-feature.sh")).code, 0);
    assertEquals(
      await git(sb.work, "for-each-ref", "refs/specnaut/"),
      "",
      "the record outlived it",
    );
  } finally {
    await sb.cleanup();
  }
});

Deno.test("a branch built on the base's own commits lands them with it, nothing parked", async () => {
  const sb = await sandbox();
  try {
    await baseAhead(sb);
    await git(sb.work, "switch", "--quiet", "-c", "feature");
    const head = await sb.commit("f", "x\n", "feat(7): a feature");
    const r = await sb.script("land-feature.sh");
    assertEquals(r.code, 0, r.stderr);
    assert(!r.stdout.includes("PARKED"), r.stdout);
    assertEquals(await git(sb.work, "branch", "--list", "specnaut/*"), "");
    assertEquals(await git(sb.remote, "rev-parse", "main"), head);
  } finally {
    await sb.cleanup();
  }
});

Deno.test("a keeper name another commit holds falls back to the full sha", async () => {
  const sb = await sandbox();
  try {
    const local = await baseAhead(sb);
    await git(sb.work, "branch", `specnaut/unpushed-${local.slice(0, 12)}`, "origin/main");
    const r = await sb.script("park-base.sh");
    assertEquals(r.code, 0, r.stderr);
    assertStringIncludes(r.stdout, ` on specnaut/unpushed-${local} NEW\n`);
    assertEquals(await git(sb.work, "rev-parse", `specnaut/unpushed-${local}`), local);
  } finally {
    await sb.cleanup();
  }
});

Deno.test("park-base.sh's exit 12 is the landing's 12, nothing pushed", shimmed, async () => {
  const sb = await sandbox();
  try {
    await baseAhead(sb);
    await git(sb.work, "switch", "--quiet", "-c", "feature", "origin/main");
    await sb.commit("f", "x\n", "feat(7): a feature");
    const before = await git(sb.remote, "rev-parse", "main");
    const r = await sb.scriptWithGit(
      shim(`[ "$1" = for-each-ref ] && exit 128`),
      "land-feature.sh",
    );
    assertEquals(r.code, 12, r.stderr);
    assertEquals(await git(sb.remote, "rev-parse", "main"), before);
  } finally {
    await sb.cleanup();
  }
});
