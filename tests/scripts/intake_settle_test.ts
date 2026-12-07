import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { git, sandbox } from "./git_sandbox.ts";

/**
 * cli#862 — the intake gate settles a landing whose push was refused, then the asked work goes on.
 * Run as `phases/auto-chain.md` writes it: the unpushed read, `park-base.sh`, the landing of the
 * branch that keeps the commits, then new work cut from a base that holds nothing unpushed.
 */

const AUTO_CHAIN = new URL(
  "../../templates/core/skills/task/phases/auto-chain.md",
  import.meta.url,
);

/** The gate's unpushed read, as the doc spells it, its arguments for git. */
async function unpushedRead(): Promise<string[]> {
  const doc = (await Deno.readTextFile(AUTO_CHAIN)).replace(/\s+/g, " ");
  const m =
    /`git -c core\.hooksPath=\/dev\/null (log --format=%H refs\/remotes\/origin\/<base>\.\.refs\/heads\/<base>)`/
      .exec(doc);
  assert(m, "auto-chain.md lost the unpushed read");
  return m[1].replaceAll("<base>", "main").split(" ");
}

/**
 * The class of `park-base.sh`'s PARKED line the gate lands, as auto-chain.md names it: the one
 * decision the gate takes from the script's output, never from a branch's name.
 */
async function landedClass(): Promise<string> {
  const doc = (await Deno.readTextFile(AUTO_CHAIN)).replace(/\s+/g, " ");
  const m = /`([A-Z-]+)` alone is a landing whose push was refused/.exec(doc);
  assert(m, "auto-chain.md no longer names the class the gate lands");
  return m[1];
}

/**
 * What the gate does with a PARKED line, read from that line alone (`PARKED <base> <sha12> <n>
 * commit(s) on <branch> <class>`): lands `<branch>` when `<class>` is the landed class, else
 * reports it. The branch it checks out is the one the script named, never one the test knows.
 */
async function gateChoice(parked: string): Promise<{ land: boolean; branch: string }> {
  const words = parked.trim().split(" ");
  assertEquals(words[0], "PARKED", parked);
  assertEquals(words.length, 8, parked);
  return { land: words[7] === await landedClass(), branch: words[6] };
}

Deno.test("a landing left unpushed is settled in place, and the asked work starts clean", async () => {
  const sb = await sandbox();
  try {
    await git(sb.work, "switch", "--quiet", "-c", "feature");
    const head = await sb.commit("f", "x\n", "feat(7): a feature");
    await sb.refusePushes();
    assertEquals((await sb.script("land-feature.sh")).code, 7, "the earlier run's refused push");
    await Deno.writeTextFile(join(sb.root, "allow"), "");

    // The gate, on the next run: the read prints the landing that never pushed.
    const read = await unpushedRead();
    assertEquals(await git(sb.work, ...read), head);
    const park = await sb.script("park-base.sh");
    assertEquals(park.code, 0, park.stderr);
    assertStringIncludes(park.stdout, `PARKED main ${head.slice(0, 12)} 1 commit(s) on feature`);
    // Parked: the base no longer holds it, so work cut now would not carry it.
    assertEquals(await git(sb.work, ...read), "");
    // Its class says it is the refused landing: the gate lands the branch the line names, from
    // merge.md step 3.
    const choice = await gateChoice(park.stdout);
    assertEquals(choice, { land: true, branch: "feature" }, park.stdout);
    await git(sb.work, "switch", "--quiet", choice.branch);
    const land = await sb.script("land-feature.sh");
    assertEquals(land.code, 0, land.stderr);
    assertEquals(await git(sb.remote, "rev-parse", "main"), head);

    // Settled: the read prints nothing, and the asked work branches from what origin holds.
    assertEquals(await git(sb.work, ...read), "");
    await git(sb.work, "switch", "--quiet", "-c", "next");
    assertEquals(await git(sb.work, "rev-parse", "HEAD"), head);
  } finally {
    await sb.cleanup();
  }
});

Deno.test("work on the base that no landing made is parked and reported, never landed", async () => {
  // A branch merged into the local base by hand, and another built on it: neither is a landing.
  const sb = await sandbox();
  try {
    const before = await git(sb.remote, "rev-parse", "main");
    await git(sb.work, "switch", "--quiet", "-c", "wip");
    const wip = await sb.commit("w", "w\n", "wip: unreviewed");
    await git(sb.work, "switch", "--quiet", "-c", "more");
    await sb.commit("m", "m\n", "wip: more on top");
    await git(sb.work, "switch", "--quiet", "main");
    await git(sb.work, "merge", "--quiet", "--ff-only", "wip");
    const park = await sb.script("park-base.sh");
    assertEquals(park.code, 0, park.stderr);
    assertEquals(park.stdout, `PARKED main ${wip.slice(0, 12)} 1 commit(s) on wip POINTS-AT\n`);
    // The gate reports the branch the line names, and lands nothing.
    assertEquals(
      await gateChoice(park.stdout),
      { land: false, branch: "wip" },
      "the gate would land work no landing made",
    );
    assertEquals(await git(sb.remote, "rev-parse", "main"), before);
  } finally {
    await sb.cleanup();
  }
});
