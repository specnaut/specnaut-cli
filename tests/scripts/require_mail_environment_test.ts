import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";

/**
 * The release preflight's mail-environment gate (`scripts/release/require-mail-environment.sh`),
 * run against a stubbed `gh` that answers by URL. It passes when the `release-mail` environment
 * is absent, or limited to exactly the `v*` tag rule, and fails closed on anything else.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts/release/require-mail-environment.sh");
const PREFLIGHT = join(ROOT, ".specnaut/release/preflight.sh");
const ignore = Deno.build.os === "windows"; // preflight runs on macOS or Linux

const LIMITED = {
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
};
const V_TAGS = { total_count: 1, branch_policies: [{ id: 1, name: "v*", type: "tag" }] };

type World = { env?: unknown | 404 | "FAIL"; policies?: unknown | "FAIL" };

async function run(world: World, script = `bash '${SCRIPT}'`) {
  const dir = await Deno.makeTempDir({ prefix: "mail-env-gate-" });
  try {
    const bin = join(dir, "bin");
    await Deno.mkdir(bin);
    const env = world.env ?? LIMITED;
    const policies = world.policies ?? V_TAGS;
    await Deno.writeTextFile(join(dir, "env.json"), JSON.stringify(env));
    await Deno.writeTextFile(join(dir, "policies.json"), JSON.stringify(policies));
    const answer = (value: unknown, file: string) =>
      value === 404
        ? `echo 'gh: Not Found (HTTP 404)' >&2; exit 1`
        : value === "FAIL"
        ? `echo 'gh: Server Error (HTTP 502)' >&2; exit 1`
        : `jq -r "$jq" '${dir}/${file}'`;
    await Deno.writeTextFile(
      join(bin, "gh"),
      `#!/usr/bin/env bash
url=""; jq="."
while [ $# -gt 0 ]; do case "$1" in --jq) jq="$2"; shift ;; repos/*) url="$1" ;; esac; shift; done
echo "$url" >> '${dir}/calls'
case "$url" in
  */deployment-branch-policies*) ${answer(policies, "policies.json")} ;;
  */environments/release-mail) ${answer(env, "env.json")} ;;
  *) exit 1 ;;
esac
`,
    );
    await Deno.chmod(join(bin, "gh"), 0o755);
    const out = await new Deno.Command("bash", {
      args: ["-c", script],
      env: { PATH: `${bin}:${Deno.env.get("PATH")}`, REPO: "o/r" },
    }).output();
    const dec = new TextDecoder();
    return { code: out.code, out: dec.decode(out.stdout) + dec.decode(out.stderr) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, ignore, fn });

test("an environment limited to exactly the v* tags passes", async () => {
  const r = await run({});
  assertEquals(r.code, 0, r.out);
  assertStringIncludes(r.out, "limited to the v* tags");
});

test("no environment yet passes, with a notice", async () => {
  const r = await run({ env: 404 });
  assertEquals(r.code, 0, r.out);
  assertStringIncludes(r.out, "notice: no release-mail environment yet");
});

test("an environment open to all branches, or to protected ones, fails", async () => {
  for (const policy of [null, { protected_branches: true, custom_branch_policies: false }]) {
    const r = await run({ env: { deployment_branch_policy: policy } });
    assertEquals(r.code, 1, r.out);
    assertStringIncludes(r.out, "not limited to custom deployment policies");
  }
});

test("any policy list but exactly the v* tag rule fails", async () => {
  const lists = [
    [],
    [{ name: "v*", type: "branch" }],
    [{ name: "*", type: "tag" }],
    [{ name: "v*", type: "tag" }, { name: "main", type: "branch" }],
  ];
  for (const list of lists) {
    const r = await run({ policies: { branch_policies: list } });
    assertEquals(r.code, 1, `${JSON.stringify(list)}: ${r.out}`);
    assertStringIncludes(r.out, "must allow exactly the tag rule v*");
  }
});

test("an answer it cannot read fails closed", async () => {
  for (const world of [{ env: "FAIL" }, { policies: "FAIL" }] as World[]) {
    const r = await run(world);
    assertEquals(r.code, 1, r.out);
    assertStringIncludes(r.out, "could not read");
  }
});

test("preflight's block fails the release on the gate's failure and survives a closed stdout", async () => {
  const src = (await Deno.readTextFile(PREFLIGHT)).replaceAll("\r\n", "\n");
  const m = src.match(/# BEGIN mail-environment-gate\n([\s\S]*?)# END mail-environment-gate/);
  assert(m, "preflight.sh has no mail-environment-gate block");
  const block = `set -euo pipefail\ntrap "" PIPE\nrepo=o/r\nsay() { echo "$@"; }\ncd '${ROOT}'\n${
    m[1]
  }\necho GATE-PASSED >&2`;
  assertEquals((await run({}, block)).code, 0);
  assertEquals((await run({ env: { deployment_branch_policy: null } }, block)).code, 1);
  const closed = await run({}, `exec >&-\n${block}`);
  assertEquals(closed.code, 0, closed.out);
  assertStringIncludes(closed.out, "GATE-PASSED");
});
