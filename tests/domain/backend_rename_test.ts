import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  CONFIG_BACKEND_KEYS,
  LOCK_BACKEND_KEYS,
  renamedCommandRefusal,
  renamedFlagRefusal,
  rewriteBackendValues,
} from "../../src/domain/backend_rename.ts";
import { parseLock } from "../../src/domain/installed_lock.ts";

// The `cloud` backend became `project`. A project scaffolded before the rename
// still says `cloud` in its lock and backlog-config until `specnaut upgrade`
// rewrites them; until then it is read as `project`, never as another backend.

const LOCK = (backlog: string, spec: string) =>
  [
    "version: 2",
    "harness: claude",
    `backlog_backend: ${backlog}`,
    "version_scheme: semver",
    `spec_backend: ${spec}`,
    "templates_version: 10.3.0",
    "entries: {}",
    "",
  ].join("\n");

Deno.test("a lock naming the pre-rename backend is read as project, never as local", () => {
  const lock = parseLock(LOCK("cloud", "cloud"));
  assertEquals(lock.backlogBackend, "project");
  assertEquals(lock.specBackend, "project");
});

Deno.test("rewriteBackendValues: cloud becomes project, every other byte kept", () => {
  const config = [
    "# backlog-config.yml — old header kept as written",
    "backend: cloud",
    'api_url: "https://api.specnaut.com"        # comment kept',
    'project_key: "ACME"    # kept',
    "",
  ].join("\n");
  const out = rewriteBackendValues(config, CONFIG_BACKEND_KEYS);
  assertEquals(out.keys, ["backend"]);
  assertEquals(out.text, config.replace("backend: cloud", "backend: project"));

  const lock = rewriteBackendValues(LOCK("cloud", "cloud"), LOCK_BACKEND_KEYS);
  assertEquals(lock.keys, ["backlog_backend", "spec_backend"]);
  assertEquals(lock.text, LOCK("project", "project"));
});

Deno.test("rewriteBackendValues: quotes, a trailing comment and CRLF survive", () => {
  const crlf = "backend: 'cloud'   # the old name\r\napi_url: \"\"\r\n";
  const out = rewriteBackendValues(crlf, CONFIG_BACKEND_KEYS);
  assertEquals(out.text, "backend: 'project'   # the old name\r\napi_url: \"\"\r\n");
  assertEquals(out.keys, ["backend"]);
});

Deno.test("rewriteBackendValues: a second run, or any other value, changes nothing", () => {
  const once = rewriteBackendValues(LOCK("cloud", "local"), LOCK_BACKEND_KEYS);
  assertEquals(once.keys, ["backlog_backend"]);
  const twice = rewriteBackendValues(once.text, LOCK_BACKEND_KEYS);
  assertEquals(twice, { text: once.text, keys: [] });

  // A `#` with no blank before it is part of the YAML value, not a comment.
  for (const value of ["github", "local", "cloudy", '"cloud-x"', "cloud#x"]) {
    const text = `backend: ${value}\n`;
    assertEquals(rewriteBackendValues(text, CONFIG_BACKEND_KEYS), { text, keys: [] });
  }
  // A nested key of the same name is not the top-level backend.
  const nested = "remote:\n  backend: cloud\n";
  assertEquals(rewriteBackendValues(nested, CONFIG_BACKEND_KEYS), { text: nested, keys: [] });
});

Deno.test("the old command and flag values are refused in one line naming the new ones", () => {
  for (const sub of ["login", "logout", "orgs", "board", "token"]) {
    const line = renamedCommandRefusal(sub);
    assertStringIncludes(line, `specnaut project ${sub}`);
    assertStringIncludes(line, "specnaut upgrade");
    assertEquals(line.includes("\n"), false);
  }
  assertStringIncludes(renamedCommandRefusal(undefined), "specnaut project");
  assertEquals(renamedFlagRefusal("--backlog").includes("--backlog project"), true);
  assertEquals(renamedFlagRefusal("--spec-backend").includes("--spec-backend project"), true);
});
