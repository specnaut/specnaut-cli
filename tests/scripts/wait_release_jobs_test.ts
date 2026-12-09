import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";

/**
 * `scripts/release/wait-release-jobs.sh` is how postflight waits on a release.yml run: it judges
 * the release jobs and never the announcement mail. A stubbed `gh` answers each `gh run view`
 * with the next of a list of run states, so a run can be seen in progress and then finished.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/release/wait-release-jobs.sh");
const POSTFLIGHT = join(ROOT, ".specnaut/release/postflight.sh");
const ignore = Deno.build.os === "windows"; // runs where postflight runs: macOS or Linux

type Job = { name: string; status: string; conclusion: string | null };
type Run = { status: string; jobs: Job[] } | "FAIL";

const done = (name: string, conclusion = "success"): Job => ({
  name,
  status: "completed",
  conclusion,
});
const RELEASE = ["security-preflight", "ci-status", "compile", "sign-macos", "build"].map((n) =>
  done(n)
);
const mail = (status: string, conclusion: string | null = null): Job[] => [
  { name: "announce / mail", status, conclusion },
];

/** The script against a `gh` answering `runs` in turn (the last one repeats); its calls counted. */
async function wait(runs: Run[]) {
  const dir = await Deno.makeTempDir({ prefix: "wait-release-jobs-" });
  try {
    const bin = join(dir, "bin");
    await Deno.mkdir(bin);
    runs.forEach((r, i) =>
      Deno.writeTextFileSync(join(dir, `${i}.json`), r === "FAIL" ? "FAIL" : JSON.stringify(r))
    );
    await Deno.writeTextFile(
      join(bin, "gh"),
      `#!/usr/bin/env bash
n=$(cat '${dir}/n' 2>/dev/null || echo 0); echo $((n + 1)) > '${dir}/n'
f='${dir}/'$(( n < ${runs.length - 1} ? n : ${runs.length - 1} )).json
[ "$(cat "$f")" = FAIL ] && exit 1
cat "$f"
`,
    );
    await Deno.chmod(join(bin, "gh"), 0o755);
    const out = await new Deno.Command("bash", {
      args: [SCRIPT, "4242"],
      clearEnv: true,
      env: { PATH: `${bin}:/usr/bin:/bin`, REPO: "o/r", RELEASE_JOBS_POLL_SECONDS: "0" },
    }).output();
    const dec = new TextDecoder();
    const calls = Number(await Deno.readTextFile(join(dir, "n")));
    return { code: out.code, out: dec.decode(out.stdout) + dec.decode(out.stderr), calls };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, ignore, fn });

test("a failed or waiting mail leaves green release jobs green", async () => {
  for (const m of [mail("completed", "failure"), mail("waiting"), []]) {
    const r = await wait([{ status: "in_progress", jobs: [...RELEASE, ...m] }]);
    assertEquals(r.code, 0, r.out);
    assertStringIncludes(r.out, "release jobs green");
    assertEquals(r.calls, 1, "it waited on the mail");
  }
});

test("it waits for build, then judges", async () => {
  const running = {
    status: "in_progress",
    jobs: [...RELEASE.slice(0, 4), { ...done("build"), status: "in_progress", conclusion: null }],
  };
  const r = await wait([running, running, { status: "in_progress", jobs: RELEASE }]);
  assertEquals([r.code, r.calls], [0, 3], r.out);
});

test("a failed build, or a failed gate with build skipped, is red", async () => {
  const failedBuild = RELEASE.map((j) => j.name === "build" ? done("build", "failure") : j);
  const r = await wait([{ status: "completed", jobs: failedBuild }]);
  assertEquals(r.code, 1, r.out);
  assertStringIncludes(r.out, "build failure");
  const gate = [done("security-preflight", "failure"), done("build", "skipped")];
  const g = await wait([{ status: "completed", jobs: gate }]);
  assertEquals(g.code, 1, g.out);
  assertStringIncludes(g.out, "security-preflight: failure");
});

test("a run that ended without a successful build is red, though no job failed", async () => {
  for (const jobs of [RELEASE.slice(0, 4), [...RELEASE.slice(0, 4), done("build", "skipped")]]) {
    const r = await wait([{ status: "completed", jobs }]);
    assertEquals(r.code, 1, r.out);
    assertStringIncludes(r.out, "release jobs red: build");
  }
});

test("a run it cannot read is red, after retries, and a passing read resets the count", async () => {
  const r = await wait(["FAIL"]);
  assertEquals([r.code, r.calls], [1, 10], r.out);
  assertStringIncludes(r.out, "could not read run 4242");
  // Twelve failed reads in all, never ten in a row: each good read starts the count again.
  const running = { status: "in_progress", jobs: RELEASE.slice(0, 4) };
  const six: Run[] = Array(6).fill("FAIL");
  const flaky = await wait([...six, running, ...six, { status: "completed", jobs: RELEASE }]);
  assertEquals(flaky.code, 0, flaky.out);
});

Deno.test("postflight waits through the script, never on the whole run", async () => {
  const src = await Deno.readTextFile(POSTFLIGHT);
  assert(!/gh run watch/.test(src), "postflight still watches the whole run");
  assertStringIncludes(src, 'bash scripts/release/wait-release-jobs.sh "$run_id" || run_failed=1');
});
