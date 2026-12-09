import { assertEquals } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { parse } from "@std/yaml";
import { bash } from "./install_sh_sandbox.ts";

/**
 * `scripts/release/release-notes.sh` is release.yml's "Generate release notes" step: it runs
 * gen-changelog.ts in strict mode, and passes `--highlights` only when the hand-written lead
 * exists and is not empty. A `deno` that records its arguments stands in for the real one.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const SCRIPT = `${ROOT}scripts/release/release-notes.sh`;
const HIGHLIGHTS = ".specnaut/release/HIGHLIGHTS.md";
const ignore = Deno.build.os === "windows"; // runs on the release's Linux runner

/** The arguments the script hands `deno`, run in a tree whose HIGHLIGHTS.md holds `lead`. */
async function denoArgs(lead: string | null, exit = 0): Promise<string> {
  const dir = await Deno.makeTempDir({ prefix: "release-notes-" });
  try {
    const bin = join(dir, "bin");
    await Deno.mkdir(bin);
    await Deno.writeTextFile(
      join(bin, "deno"),
      `#!/bin/sh\nprintf '%s\\n' "$@" > "$PWD/args"\nexit ${exit}\n`,
    );
    await Deno.chmod(join(bin, "deno"), 0o755);
    if (lead !== null) {
      await Deno.mkdir(join(dir, ".specnaut/release"), { recursive: true });
      await Deno.writeTextFile(join(dir, HIGHLIGHTS), lead);
    }
    const r = await bash([SCRIPT], { PATH: `${bin}:/usr/bin:/bin` }, dir);
    assertEquals(r.code, exit, r.out);
    return (await Deno.readTextFile(join(dir, "args"))).trim();
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

const RUN = "run\n--allow-read\n--allow-write\n--allow-run\n--allow-env\n" +
  "scripts/gen-changelog.ts\n--strict";

Deno.test({
  name: "a hand-written lead is passed to gen-changelog.ts",
  ignore,
  fn: async () => {
    assertEquals(await denoArgs("**A lead.**\n"), `${RUN}\n--highlights\n${HIGHLIGHTS}`);
  },
});

Deno.test({
  name: "no lead, or an empty one, runs gen-changelog.ts strict and without --highlights",
  ignore,
  fn: async () => {
    assertEquals(await denoArgs(null), RUN);
    assertEquals(await denoArgs(""), RUN);
  },
});

Deno.test({
  name: "a gen-changelog.ts failure is the step's failure",
  ignore,
  fn: async () => {
    // denoArgs asserts the script exits with the stub's own code.
    assertEquals(await denoArgs(null, 3), RUN);
  },
});

Deno.test("release.yml generates the notes through the script, with the token in its env", async () => {
  type Step = { name?: string; run?: string; env?: Record<string, string> };
  const wf = parse(await Deno.readTextFile(`${ROOT}.github/workflows/release.yml`)) as {
    jobs: { build: { steps: Step[] } };
  };
  const step = wf.jobs.build.steps.find((s) => s.name === "Generate release notes");
  assertEquals(step?.run?.trim(), "bash scripts/release/release-notes.sh");
  assertEquals(step?.env?.GH_TOKEN, "${{ github.token }}");
});
