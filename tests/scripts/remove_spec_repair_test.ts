import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { exists } from "@std/fs";
import { git, run } from "./git_sandbox.ts";
import { BRANCH, shipped, state } from "./remove_spec_fixture.ts";

/**
 * cli#867 — a cleanup that cannot take its directory never leaves the marker the next task's
 * intake gate reads as an unsettled landing. Given the closed item's number, `remove-spec.sh`
 * keeps the directory and removes `.specnaut/feature.json` alone (exit 26); every skip it still
 * makes (22) names its repair.
 */

/** The intake gate's closeout read (`phases/auto-chain.md`): the published marker, if any. */
async function publishedMarker(work: string): Promise<string | null> {
  await git(work, "fetch", "--quiet", "origin");
  const r = await run("git", ["show", "refs/remotes/origin/main:.specnaut/feature.json"], work);
  return r.code === 0 ? r.stdout : null;
}

/** A shipped feature whose marker names `dir`; `untracked` puts a plan there that no commit holds. */
async function landing(dir: string, untracked = false) {
  const sb = await shipped(dir);
  if (untracked) {
    await Deno.mkdir(join(sb.work, dir), { recursive: true });
    await Deno.writeTextFile(join(sb.work, dir, "plan.md"), "mine\n");
  }
  return sb;
}

Deno.test("a directory that can never be taken stays; the marker of #n goes, pushed: the next task starts", async () => {
  for (
    const [label, dir, untracked, reason] of [
      ["missing", ".specnaut/specs/009-gone", false, "'.specnaut/specs/009-gone' does not exist"],
      ["in no commit", ".specnaut/specs/009-gone", true, "is in no commit"],
    ] as const
  ) {
    const sb = await landing(dir, untracked);
    try {
      assert(
        (await publishedMarker(sb.work)) !== null,
        `${label}: the fixture published no marker`,
      );
      const r = await sb.script("remove-spec.sh", "009-gone", "7");
      assertEquals(r.code, 26, `${label}: ${r.stderr}`);
      assertStringIncludes(r.stderr, reason);
      assertStringIncludes(r.stderr, "removed .specnaut/feature.json alone and pushed");
      assertEquals(
        await git(sb.remote, "log", "-1", "--format=%s", "main"),
        "chore(7): remove the feature marker for the shipped item",
      );
      assertEquals(await publishedMarker(sb.work), null, `${label}: the gate still reads a marker`);
      // The directory the marker named is left exactly as it was: absent, or someone's only copy.
      if (untracked) {
        assertEquals(await Deno.readTextFile(join(sb.work, dir, "plan.md")), "mine\n", label);
      } else {
        assertEquals(await exists(join(sb.work, dir)), false, label);
      }
      assertEquals(await git(sb.work, "ls-files", dir), "", label);
    } finally {
      await sb.cleanup();
    }
  }
});

Deno.test("a directory a repair can still take is 22, never 26: the marker and its cleanup stay", async () => {
  for (
    const [label, dir, repair] of [
      [
        "stale",
        `.specnaut/specs/${BRANCH}`,
        `Repair: when '.specnaut/specs/${BRANCH}' is #7's spec, run this again as remove-spec.sh ${BRANCH} 7`,
      ],
      [
        "not a spec directory",
        "src",
        "Repair: name the landed feature's directory as feature_directory",
      ],
    ] as const
  ) {
    const sb = await shipped(dir);
    try {
      const before = await state(sb.work);
      const r = await sb.script("remove-spec.sh", "008-other", "7");
      assertEquals(r.code, 22, `${label}: ${r.stderr}`);
      assertStringIncludes(r.stderr, repair);
      assertEquals(await state(sb.work), before, label);
      assert((await publishedMarker(sb.work)) !== null, `${label}: the marker went`);
    } finally {
      await sb.cleanup();
    }
  }
});

Deno.test("a rejected push after the directory was kept is 7, and says the directory stays", async () => {
  const sb = await landing(".specnaut/specs/009-gone");
  try {
    await sb.refusePushes();
    const r = await sb.script("remove-spec.sh", "009-gone", "7");
    assertEquals(r.code, 7, r.stderr);
    assertStringIncludes(
      r.stderr,
      "remove-spec: the directory stays - '.specnaut/specs/009-gone' does not exist",
    );
    assertEquals(
      await git(sb.work, "show", "--name-status", "--format=", "HEAD"),
      "D\t.specnaut/feature.json",
    );
    assert((await publishedMarker(sb.work)) !== null, "the push went through");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("with <n> naming another item, the marker is that item's closeout: 22, nothing changes", async () => {
  const sb = await landing(".specnaut/specs/009-gone");
  try {
    const before = await state(sb.work);
    const r = await sb.script("remove-spec.sh", "009-gone", "8");
    assertEquals(r.code, 22, r.stderr);
    assertStringIncludes(r.stderr, "does not link #8. Repair: none for #8");
    assertEquals(await state(sb.work), before);
    assert((await publishedMarker(sb.work)) !== null);
  } finally {
    await sb.cleanup();
  }
});

Deno.test("with <n>, a directory it can take goes with the marker, as without", async () => {
  const sb = await shipped();
  try {
    const r = await sb.script("remove-spec.sh", BRANCH, "7");
    assertEquals(r.code, 0, r.stderr);
    assertEquals(
      await git(sb.remote, "log", "-1", "--format=%s", "main"),
      "chore(7): remove the spec directory for the shipped feature",
    );
    assertEquals(await git(sb.work, "ls-files", ".specnaut/specs"), "");
  } finally {
    await sb.cleanup();
  }
});

Deno.test("every skip names its repair on its line", async () => {
  const sb = await shipped();
  try {
    await Deno.remove(join(sb.work, `.specnaut/specs/${BRANCH}`), { recursive: true });
    const noItem = await sb.script("remove-spec.sh", BRANCH);
    assertEquals(noItem.code, 22, noItem.stderr);
    assertStringIncludes(
      noItem.stderr,
      `Repair: run this again with the closed item's number, remove-spec.sh ${BRANCH} <n>`,
    );
    await git(sb.work, "checkout", "--quiet", "--", ".");
    await Deno.writeTextFile(join(sb.work, "notes.md"), "mine\n");
    await git(sb.work, "add", "notes.md");
    const staged = await sb.script("remove-spec.sh", BRANCH, "7");
    assertEquals(staged.code, 22, staged.stderr);
    assertStringIncludes(
      staged.stderr,
      "already holds staged changes. Repair: set them aside with git stash push --staged",
    );
    await git(sb.work, "reset", "--quiet");
    await git(sb.work, "switch", "--quiet", "-c", "elsewhere");
    const off = await sb.script("remove-spec.sh", BRANCH, "7");
    assertEquals(off.code, 22, off.stderr);
    assertStringIncludes(
      off.stderr,
      "remove-spec: skipped - HEAD is not main. Repair: check out main, then run this again",
    );
  } finally {
    await sb.cleanup();
  }
});

Deno.test("the item is one plain number after the branch; anything else is usage", async () => {
  const sb = await shipped();
  try {
    const before = await state(sb.work);
    for (const args of [[BRANCH, "07"], [BRANCH, "x"], [BRANCH, "7", "7"], [BRANCH, "-7"]]) {
      assertEquals((await sb.script("remove-spec.sh", ...args)).code, 2, JSON.stringify(args));
    }
    assertEquals(await state(sb.work), before);
  } finally {
    await sb.cleanup();
  }
});
