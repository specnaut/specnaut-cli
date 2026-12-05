// cli#719 — `branch-naming.sh` keeps a short word only when it appears in
// uppercase in the description. `${word^^}` is a bad substitution on the bash
// 3.2 macOS ships, so the acronym branch never ran there.

import { assertEquals } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { git, type Run, run } from "./git_sandbox.ts";
import { bashArgv } from "../helpers/bash_argv.ts";

const SCRIPTS = fromFileUrl(new URL("../../templates/core/specnaut/scripts/", import.meta.url));

const DARWIN = Deno.build.os === "darwin";

/** macOS's stock bash: the one the script's defects live on, whatever `bash` PATH finds first. */
const BASH = DARWIN ? "/bin/bash" : "bash";

Deno.test({
  name: "on macOS the script is held to bash 3.2",
  ignore: !DARWIN,
  fn: async () => {
    // Were /bin/bash ever a newer one, `${word^^}` would pass here and the
    // scenarios below would prove nothing about the bash users have.
    const r = await run(BASH, ["-c", 'printf %s "${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]}"'], ".");
    assertEquals(r.stdout, "3.2");
  },
});

/** What the scenarios vary. */
type Input = { description: string; shortName?: string };

const RUNNERS = [
  {
    name: "bash",
    quietStderr: true,
    run: ({ description, shortName }: Input, cwd: string) => {
      // Through bashArgv: on Windows a newline in a direct argument splits it in two.
      const bash = bashArgv([
        join(SCRIPTS, "bash/create-new-feature.sh"),
        "--json",
        "--dry-run",
        ...(shortName === undefined ? [] : ["--short-name", shortName]),
        description,
      ]);
      return run(BASH, bash.args, cwd, bash.env);
    },
  },
];

const SCENARIOS: Array<{ label: string; input: Input; slug: string }> = [
  {
    label: "an uppercase acronym is kept",
    input: { description: "Fix UI in cli" },
    slug: "fix-ui-cli",
  },
  {
    label: "a lowercase short word is dropped",
    input: { description: "fix ui in cli" },
    slug: "fix-cli",
  },
  {
    label: "repeated hyphens collapse",
    input: { description: "anything", shortName: "foo -- bar baz" },
    slug: "foo-bar-baz",
  },
  {
    label: "a newline in the short name becomes a hyphen",
    input: { description: "anything", shortName: "foo\nbar" },
    slug: "foo-bar",
  },
];

async function withRepo(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: "branch-slug-" });
  try {
    await git(dir, "init", "-q", "-b", "main");
    await fn(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

/** The JSON object is the last stdout line. */
const lastJson = (r: Run) => JSON.parse(r.stdout.trim().split("\n").at(-1) ?? "");

for (const runner of RUNNERS) {
  for (const { label, input, slug } of SCENARIOS) {
    Deno.test(`branch slug [${runner.name}]: ${label}`, async () => {
      await withRepo(async (dir) => {
        const r = await runner.run(input, dir);
        assertEquals(r.code, 0, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
        assertEquals(lastJson(r).BRANCH_NAME, `001-${slug}`);
        if (runner.quietStderr) assertEquals(r.stderr, "");
      });
    });
  }
}
