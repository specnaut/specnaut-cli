import { assert, assertEquals } from "@std/assert";
import { walk } from "@std/fs";
import { fromFileUrl, join, relative } from "@std/path";
import { parse } from "@std/yaml";

/**
 * A workflow value reaches a step's shell through `env:` only, never as a `${{ … }}` written into
 * its `run:`: an expression there is pasted into the script before the shell reads it, so a value
 * holding shell syntax would run as code. Every workflow is walked, every job, every step.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const WORKFLOWS = join(ROOT, ".github", "workflows");

type Workflow = { jobs?: Record<string, { steps?: { name?: string; run?: unknown }[] }> };

/** Every step of every workflow, named by its file, job and position. */
async function steps(): Promise<{ where: string; run: string }[]> {
  const out: { where: string; run: string }[] = [];
  for await (const e of walk(WORKFLOWS, { exts: [".yml", ".yaml"], includeDirs: false })) {
    const wf = parse(await Deno.readTextFile(e.path)) as Workflow;
    for (const [job, { steps = [] }] of Object.entries(wf.jobs ?? {})) {
      steps.forEach((s, i) => {
        const where = `${relative(ROOT, e.path)} ${job} #${i} ${s.name ?? ""}`;
        if (s.run !== undefined) out.push({ where, run: String(s.run) });
      });
    }
  }
  return out;
}

Deno.test("no workflow step writes an expression into its run: every value comes through env", async () => {
  const all = await steps();
  // The walk read the workflows: the release job's installer staging is among the steps it saw.
  assert(all.some((s) => s.run.includes("stage-installer.sh")), "the walk read no release step");
  assertEquals(all.filter((s) => s.run.includes("${{")).map((s) => s.where), []);
});

Deno.test("no composite action exists outside the workflows the walk reads", async () => {
  const skip = [/node_modules/, /\/\.git\//, /\/dist\//];
  const found: string[] = [];
  for await (const e of walk(ROOT, { match: [/\/action\.ya?ml$/], skip, includeDirs: false })) {
    found.push(relative(ROOT, e.path));
  }
  assertEquals(found, [], "a composite action's run: steps must be walked too");
});
