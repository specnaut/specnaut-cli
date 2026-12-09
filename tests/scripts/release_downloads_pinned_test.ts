import { assert, assertEquals, assertMatch } from "@std/assert";
import { fromFileUrl } from "@std/path";
import { parse } from "@std/yaml";
import { releaseWorkflows } from "./release_workflows.ts";

/**
 * Every file a `run:` step of release.yml downloads is pinned by version AND
 * by digest (cli#428).
 *
 * `release_actions_pinned_test.ts` holds every `uses:` to a commit SHA. A
 * `curl` in a `run:` block is the same trust decision with none of that: the
 * signing job downloads `rcodesign` and then hands it the Developer ID key. A
 * `latest` URL, or a versioned one whose bytes nobody checks, lets whoever
 * controls that URL on release day sign as this project.
 *
 * So each download names a version in its URL, the step checks a literal
 * 64-hex sha256 with `sha256sum -c`, and does so before anything is made
 * executable. Values may come from `env:` at the workflow, job or step level;
 * they are resolved before the checks, so moving a pin into `env:` neither
 * hides it nor fails it. A step that only calls an API host (API_HOSTS) is
 * not a download; every API URL is still required to be https. The workflows
 * release.yml calls run in the same run, so their steps are read too.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));

/**
 * Hosts a step calls as an API, not to fetch an artefact: nothing they return
 * is executed. Each must still be reached over https.
 */
const API_HOSTS = ["secretmanager.googleapis.com"];
const isApi = (url: string) => API_HOSTS.some((h) => url.startsWith(`https://${h}/`));

type Env = Record<string, unknown>;
type Step = { name?: string; run?: string; env?: Env };
type Workflow = { env?: Env; jobs: Record<string, { env?: Env; steps?: Step[] }> };

/** Substitutes `$NAME` and `${NAME}` from the merged env, repeatedly (an env value may name another). */
function resolve(text: string, env: Env): string {
  let out = text;
  for (let i = 0; i < 5; i++) {
    out = out.replace(
      /\$\{?([A-Z_][A-Z0-9_]*)\}?/g,
      (whole, name) => name in env ? String(env[name]) : whole,
    );
  }
  return out;
}

/** Every `run:` step that downloads, with its env resolved. */
async function downloadSteps(): Promise<{ where: string; run: string }[]> {
  const out = [];
  for (const { name, text } of await releaseWorkflows()) {
    const wf = parse(text) as Workflow;
    for (const [job, j] of Object.entries(wf.jobs)) {
      for (const s of j.steps ?? []) {
        if (!s.run || !/\b(curl|wget)\b/.test(s.run)) continue;
        const run = resolve(s.run, { ...wf.env, ...j.env, ...s.env });
        const urls = run.match(/https?:\/\/[^\s"']+/g) ?? [];
        if (urls.length > 0 && urls.every(isApi)) continue;
        out.push({ where: `${name} ${job} / ${s.name ?? "(unnamed step)"}`, run });
      }
    }
  }
  return out;
}

Deno.test("the download scan reads the workflows release.yml calls", async () => {
  const names = (await releaseWorkflows()).map((w) => w.name);
  assertEquals(names, ["release.yml", "release-mail.yml"]);
});

Deno.test("release.yml downloads something, so the pinning scope cannot be empty", async () => {
  const steps = await downloadSteps();
  assert(steps.length > 0, "no run-step download found: the parser is not reading the file");
});

Deno.test("every run-step download names a version in its URL", async () => {
  for (const { where, run } of await downloadSteps()) {
    const urls = run.match(/https?:\/\/[^\s"']+/g) ?? [];
    assert(urls.length > 0, `${where}: downloads from a URL this test cannot read`);
    for (const url of urls) {
      assertMatch(url, /\/v?\d+\.\d+\.\d+\//, `${where}: ${url} is not versioned`);
      assert(!/\/latest\b/.test(url), `${where}: ${url} floats on "latest"`);
    }
  }
});

Deno.test("every run-step download is checked against a literal sha256 before it is made executable", async () => {
  for (const { where, run } of await downloadSteps()) {
    const check = run.search(/sha256sum (-c|--check)/);
    assert(check >= 0, `${where}: the download is never checked with sha256sum -c`);
    assertMatch(run, /\b[0-9a-f]{64}\b/, `${where}: no 64-hex digest is pinned`);
    const chmod = run.search(/chmod \+x/);
    assert(chmod < 0 || chmod > check, `${where}: made executable before it is checked`);
    // The check has to be able to fail: `|| true` or `set +e` around it turns
    // a mismatch into a pass.
    assertEquals(/sha256sum[^\n]*\|\|/.test(run), false, `${where}: a mismatch is swallowed`);
  }
});

Deno.test("every API call in release.yml is https", async () => {
  const text = await Deno.readTextFile(`${ROOT}.github/workflows/release.yml`);
  for (const host of API_HOSTS) {
    assert(text.includes(`https://${host}/`), `${host} is listed but never called`);
    assert(!text.includes(`http://${host}`), `${host} is called over plain http`);
  }
});
