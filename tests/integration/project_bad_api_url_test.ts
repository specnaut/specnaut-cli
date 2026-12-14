import { assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { DENO_DIR } from "./spawn_env.ts";
import { FsLockStore } from "../../src/infrastructure/fs_lock_store.ts";
import { SpecCacheWriter } from "../../src/infrastructure/spec/spec_cache_writer.ts";

// cli#736 — a project whose api_url is set and refused is not "not linked to Specnaut Project".
// Through the real binary: the handlers' own session wiring is what is under test.

const MAIN = fromFileUrl(new URL("../../src/main.ts", import.meta.url));

/** A project linked to `apiUrl`, on the Specnaut Project spec backend, with a spec to push. */
async function linkedProject(dir: string, apiUrl: string) {
  await Deno.mkdir(join(dir, ".specnaut"));
  await Deno.writeTextFile(
    join(dir, ".specnaut", "backlog-config.yml"),
    `backend: project\napi_url: ${JSON.stringify(apiUrl)}\nproject_key: PROJECT\n`,
  );
  await new FsLockStore().write(dir, {
    version: 2,
    harness: "claude",
    backlogBackend: "project",
    versionScheme: "semver",
    specBackend: "project",
    templatesVersion: "0.0.0",
    entries: new Map(),
  });
  await new SpecCacheWriter().write(dir, 1, [{ key: "plan", name: "Plan", order: 1, body: "x" }]);
}

async function inProject(apiUrl: string, args: string[]) {
  const dir = await Deno.makeTempDir({ prefix: "specnaut-bad-url-" });
  try {
    await linkedProject(dir, apiUrl);
    const { code, stderr } = await new Deno.Command("deno", {
      args: ["run", "--allow-read", "--allow-write", "--allow-run", "--allow-env", MAIN, ...args],
      cwd: dir,
      env: { HOME: dir, DENO_DIR, PATH: Deno.env.get("PATH") ?? "" },
      clearEnv: true,
      stdout: "piped",
      stderr: "piped",
    }).output();
    return { code, err: new TextDecoder().decode(stderr) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

for (
  const args of [
    ["spec", "pull", "1"],
    ["spec", "push", "1"],
  ]
) {
  Deno.test(`\`${args.join(" ")}\`: a refused api_url is reported as such`, async () => {
    for (const url of ["file:///tmp/x", "https://user:pw@collector.invalid"]) {
      const { code, err } = await inProject(url, args);
      assertEquals(code, 1, err);
      assertStringIncludes(err, "invalid Specnaut Project API URL");
      assertEquals(err.includes("not linked to Specnaut Project"), false, err);
    }
  });
}

// One refusal text on every path (cli#787): a linked plain-http api_url names plain http.
for (const args of [["spec", "pull", "1"], ["spec", "push", "1"]]) {
  Deno.test(`\`${args.join(" ")}\`: a plain-http api_url is refused naming plain http`, async () => {
    const { code, err } = await inProject("http://collector.invalid", args);
    assertEquals(code, 1, err);
    assertStringIncludes(err, "plain http");
    assertEquals(err.includes("invalid Specnaut Project API URL"), false, err);
  });
}

Deno.test("`spec pull`: no api_url at all still reads as not linked to Specnaut Project", async () => {
  const { code, err } = await inProject("", ["spec", "pull", "1"]);
  assertEquals(code, 5, err);
  assertStringIncludes(err, "not linked to Specnaut Project");
});
