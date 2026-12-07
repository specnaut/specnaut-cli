import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { git, sandbox } from "./git_sandbox.ts";
import { shim } from "./git_shim.ts";

/**
 * cli#861 — the local base's own commits are put aside, never stopped on: `park-base.sh` keeps
 * them on a branch and puts the base back on origin's, and `land-feature.sh` runs it before it
 * fast-forwards, so a landing over them lands. Nothing is pushed that the branch did not hold.
 */

const shimmed = { ignore: Deno.build.os === "windows" };

Deno.test("a local base ahead of origin is parked on a branch, and the landing lands", async () => {
  const sb = await sandbox();
  try {
    const local = await sb.commit("l", "l\n", "chore: local only");
    await git(sb.work, "switch", "--quiet", "-c", "feature", "origin/main");
    const head = await sb.commit("f", "x\n", "feat(7): a feature");
    const r = await sb.script("land-feature.sh");
    assertEquals(r.code, 0, r.stderr);
    const keeper = `specnaut/unpushed-${local.slice(0, 12)}`;
    assertStringIncludes(
      r.stdout,
      `PARKED main ${local.slice(0, 12)} 1 commit(s) on ${keeper} NEW\n`,
    );
    assert(/^LANDED main /m.test(r.stdout), r.stdout);
    assertEquals(await git(sb.work, "rev-parse", keeper), local, "the local commit was lost");
    assertEquals(await git(sb.remote, "rev-parse", "main"), head);
    const pushed = await git(sb.remote, "log", "--format=%s", "main");
    assert(!pushed.includes("chore: local only"), "the parked commit was pushed");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("park-base: nothing ahead is PARK none, and the base does not move", async () => {
  const sb = await sandbox();
  try {
    const before = await git(sb.work, "rev-parse", "main");
    const r = await sb.script("park-base.sh");
    assertEquals([r.code, r.stdout], [0, "PARK none\n"], r.stderr);
    assertEquals(await git(sb.work, "rev-parse", "main"), before);
  } finally {
    await sb.cleanup();
  }
});

Deno.test("park-base: on the base, a branch pointing at its tip keeps them, POINTS-AT", async () => {
  // HEAD on the base, fast-forwarded to a branch by hand: no refused push was recorded.
  const sb = await sandbox();
  try {
    await git(sb.work, "switch", "--quiet", "-c", "feature");
    const head = await sb.commit("f", "x\n", "feat(7): a feature");
    await git(sb.work, "switch", "--quiet", "main");
    await git(sb.work, "merge", "--quiet", "--ff-only", "feature");
    const r = await sb.script("park-base.sh");
    assertEquals(r.code, 0, r.stderr);
    assertEquals(r.stdout, `PARKED main ${head.slice(0, 12)} 1 commit(s) on feature POINTS-AT\n`);
    assertEquals(await git(sb.work, "symbolic-ref", "--short", "HEAD"), "main");
    assertEquals(
      await git(sb.work, "rev-parse", "main"),
      await git(sb.work, "rev-parse", "origin/main"),
    );
    assertEquals(await git(sb.work, "rev-parse", "feature"), head);
    assertEquals(await git(sb.work, "branch", "--list", "specnaut/*"), "", "a second keeper");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("park-base: on a dirty base it is 4, and nothing moves", async () => {
  const sb = await sandbox();
  try {
    const local = await sb.commit("l", "l\n", "chore: local only");
    await Deno.writeTextFile(join(sb.work, "l"), "dirty\n");
    const r = await sb.script("park-base.sh");
    assertEquals(r.code, 4, r.stderr);
    assertEquals(await git(sb.work, "rev-parse", "main"), local);
    assertEquals(await git(sb.work, "branch", "--list", "specnaut/*"), "");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("a base that cannot be moved is 6 from both, nothing pushed, no keeper left behind", async () => {
  const sb = await sandbox();
  try {
    const local = await sb.commit("l", "l\n", "chore: local only");
    await git(sb.work, "switch", "--quiet", "-c", "feature", "origin/main");
    await sb.commit("f", "x\n", "feat(7): a feature");
    // Another worktree holds main: git refuses to move a branch checked out there.
    await git(sb.work, "worktree", "add", "--quiet", join(sb.root, "other"), "main");
    const before = await git(sb.remote, "rev-parse", "main");
    const park = await sb.script("park-base.sh");
    assertEquals(park.code, 6, park.stderr);
    assertStringIncludes(park.stderr, "could not be moved");
    const land = await sb.script("land-feature.sh");
    assertEquals(land.code, 6, land.stderr);
    assertStringIncludes(land.stderr, "could not put them aside");
    assertEquals(await git(sb.work, "rev-parse", "main"), local);
    assertEquals(await git(sb.remote, "rev-parse", "main"), before);
    assertEquals(await git(sb.work, "branch", "--list", "specnaut/*"), "");
  } finally {
    await sb.cleanup();
  }
});

Deno.test(
  "land-feature asks origin twice: one dropped ls-remote still lands",
  shimmed,
  async () => {
    const sb = await sandbox();
    try {
      await git(sb.work, "switch", "--quiet", "-c", "feature");
      const head = await sb.commit("f", "x\n", "feat(7): a feature");
      const once = join(sb.root, "dropped");
      const r = await sb.scriptWithGit(
        shim(`[ "$1" = ls-remote ] && [ ! -e '${once}' ] && { : >'${once}'; exit 128; }`),
        "land-feature.sh",
      );
      assertEquals(r.code, 0, r.stderr);
      assertEquals(await git(sb.remote, "rev-parse", "main"), head);
    } finally {
      await sb.cleanup();
    }
  },
);

Deno.test("land-feature: exit 3's repair, as merge.md writes it, re-reads the base and lands", async () => {
  const sb = await sandbox();
  try {
    await git(sb.work, "switch", "--quiet", "-c", "feature");
    const head = await sb.commit("f", "x\n", "feat(7): a feature");
    // The local origin/HEAD is gone and no init.defaultBranch is set: the base is unknown.
    await git(sb.work, "remote", "set-head", "origin", "--delete");
    assertEquals((await sb.script("land-feature.sh")).code, 3);
    const doc = await Deno.readTextFile(
      new URL("../../templates/core/skills/task/phases/merge.md", import.meta.url),
    );
    const row = doc.split("\n").find((l) => l.startsWith("   | 3 |"));
    const repair = row?.match(
      /`git -c core\.hooksPath=\/dev\/null (remote set-head origin --auto)`/,
    );
    assert(repair, `merge.md's exit-3 row lost its repair: ${row}`);
    await git(sb.work, ...repair[1].split(" "));
    const again = await sb.script("land-feature.sh");
    assertEquals(again.code, 0, again.stderr);
    assertEquals(await git(sb.remote, "rev-parse", "main"), head);
  } finally {
    await sb.cleanup();
  }
});
