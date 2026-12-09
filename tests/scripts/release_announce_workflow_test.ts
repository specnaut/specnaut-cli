import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";
import { parse } from "@std/yaml";

/**
 * The release announcement (cli#883) runs after the release is published and can never fail it:
 * release.yml's last job calls release-mail.yml once `build` succeeded, and that job continues on
 * error. A cache entry keyed on the tag and the run, saved only after an accepted send, keeps a
 * re-run of the run's jobs from mailing the same release twice, and says so. The credentials reach the one step that sends, through `env`.
 */

const WORKFLOWS = fromFileUrl(new URL("../../.github/workflows/", import.meta.url));

type Step = {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};
type Job = {
  needs?: string[] | string;
  if?: string;
  uses?: string;
  environment?: string;
  "continue-on-error"?: boolean;
  permissions?: Record<string, string>;
  steps?: Step[];
};
type Workflow = { on?: Record<string, unknown>; jobs: Record<string, Job> };

const load = async (name: string) =>
  parse(await Deno.readTextFile(`${WORKFLOWS}${name}`)) as Workflow;

Deno.test("release.yml calls release-mail.yml after build, with read-only contents", async () => {
  const { jobs } = await load("release.yml");
  const job = jobs.announce;
  assertEquals(job?.uses, "./.github/workflows/release-mail.yml");
  assertEquals(job.needs, "build");
  assertEquals(job.if, undefined, "the default `needs` condition is: only when build succeeded");
  assertEquals(job.permissions, { contents: "read" });
  const needed = Object.values(jobs).flatMap((j) => [j.needs ?? []].flat());
  assert(!needed.includes("announce"), "nothing may wait on the announcement");
});

Deno.test("release-mail.yml is only ever called, and its job cannot fail the run", async () => {
  const wf = await load("release-mail.yml");
  assertEquals(Object.keys(wf.on ?? {}), ["workflow_call"]);
  const jobs = Object.values(wf.jobs);
  assertEquals(jobs.length, 1);
  assertEquals(jobs[0]["continue-on-error"], true);
  assertEquals(jobs[0].environment, "release-mail");
  assertEquals(jobs[0].permissions, { contents: "read" });
});

Deno.test("release-mail.yml checks out without persisting the token", async () => {
  const steps = Object.values((await load("release-mail.yml")).jobs)[0].steps ?? [];
  const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout@"));
  assertEquals(checkout?.with?.["persist-credentials"], false);
});

Deno.test("the marker is looked up first, and saved only after an accepted send", async () => {
  const steps = Object.values((await load("release-mail.yml")).jobs)[0].steps ?? [];
  const at = (p: (s: Step) => boolean) => steps.findIndex(p);
  const restore = at((s) => !!s.uses?.startsWith("actions/cache/restore@"));
  const send = at((s) => (s.run ?? "").includes("scripts/release/announce.ts"));
  const save = at((s) => !!s.uses?.startsWith("actions/cache/save@"));
  assert(restore >= 0 && restore < send && send < save, `order ${restore} ${send} ${save}`);
  const [r, m, w] = [steps[restore], steps[send], steps[save]];
  assertEquals(r.with?.["lookup-only"], true);
  assertEquals(r.with?.key, "release-mail-${{ github.ref_name }}-${{ github.run_id }}");
  const hit = steps.find((s) => s.if === `steps.${r.id}.outputs.cache-hit == 'true'`);
  assertStringIncludes(hit?.run ?? "", "::notice::");
  assertEquals(w.with?.key, r.with?.key);
  assertEquals(w.with?.path, r.with?.path);
  assertEquals(m.if, `steps.${r.id}.outputs.cache-hit != 'true'`);
  assertEquals(w.if, `steps.${m.id}.outputs.sent == 'true'`);
  assertStringIncludes(m.run ?? "", `--marker "${r.with?.path}"`);
  assertStringIncludes(m.run ?? "", '"$GITHUB_REF_NAME"');
});

Deno.test("the credentials reach the sending step only, through env", async () => {
  const steps = Object.values((await load("release-mail.yml")).jobs)[0].steps ?? [];
  // Any mention of the secrets context, in any form, not only `secrets.X`.
  const holding = steps.filter((s) => /\bsecrets\b/.test(JSON.stringify(s)));
  const job = Object.values((await load("release-mail.yml")).jobs)[0] as Job & { env?: unknown };
  assert(!/\bsecrets\b/.test(JSON.stringify(job.env ?? {})), "a secret in the job's env");
  assertEquals(holding.length, 1);
  assertEquals(holding[0].env, {
    RELEASE_MAIL_CLOUDFLARE_TOKEN: "${{ secrets.RELEASE_MAIL_CLOUDFLARE_TOKEN }}",
    RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID: "${{ secrets.RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID }}",
    RELEASE_MAIL_RECIPIENTS: "${{ secrets.RELEASE_MAIL_RECIPIENTS }}",
    GH_TOKEN: "${{ github.token }}",
  });
  assertStringIncludes(holding[0].run ?? "", "--allow-net=api.github.com,api.cloudflare.com");
});
