import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import { HARNESSES } from "../../src/cli/harnesses.ts";
import { KNOWN_BACKLOG_BACKENDS } from "../../src/domain/installed_lock.ts";
import type { BacklogBackend } from "../../src/domain/installed_lock.ts";
import { run, TOKEN, withServer } from "./project_stub.ts";
import { as, notSent, only, WRITE } from "./project_attribution_fixture.ts";

// cli#882: every write `request.sh` sends names the acting agent in X-Specnaut-Agent; a PUT, an
// attribution, names it in its body and is refused when the two differ. Real scripts, a real curl
// and the stub server: what is read back is what reached the API.

/** [method, path, body] of each write a backlog.md row sends. */
const WRITES: [string, string, string][] = [
  ["POST", "/tasks", '{"projectKey":"K","title":"t"}'],
  ["PATCH", "/tasks", WRITE],
  ["DELETE", "/tasks?projectKey={project}&number=4", ""],
  ["POST", "/comments", '{"projectKey":"K","number":4,"body":"b"}'],
];

Deno.test("a write carries the acting agent; a read, or no agent, carries none", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    for (const [i, [method, path, body]] of WRITES.entries()) {
      const r = await run("request.sh", [method, path], url, as("code-reviewer", { body }));
      assertEquals(r.code, 0, r.out);
      const q = await only(requests, i);
      assertEquals([q.method, q.agent], [method, "code-reviewer"], path);
    }
    await run("request.sh", ["GET", "/tasks?projectKey={project}"], url, as("developer"));
    assertEquals((await only(requests, WRITES.length)).agent, null);
    const anon = await run("request.sh", ["PATCH", "/tasks"], url, as("", { body: WRITE }));
    assertEquals([anon.code, anon.out.includes("SPECNAUT_AGENT")], [0, false], anon.out);
    assertEquals((await only(requests, WRITES.length + 1)).agent, null);
  });
});

const NOT_SEATS = ["Developer", "1developer", "-developer", "developer-", "code--reviewer"]
  .concat(["code_reviewer", "dev\nX-Other: 1", "dévelopeur", "a".repeat(41)]);

Deno.test("a value that is not a seat is left off, and the write still lands", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    for (const [i, seat] of NOT_SEATS.entries()) {
      const r = await run("request.sh", ["PATCH", "/tasks"], url, as(seat, { body: WRITE }));
      assertEquals(r.code, 0, `${JSON.stringify(seat)}\n${r.out}`);
      assertStringIncludes(r.out, "SPECNAUT_AGENT is not a seat; it is left off");
      assertEquals((await only(requests, i)).agent, null, JSON.stringify(seat));
    }
    const longest = `${"a".repeat(38)}-b`;
    await run("request.sh", ["PATCH", "/tasks"], url, as(longest, { body: WRITE }));
    assertEquals((await only(requests, NOT_SEATS.length)).agent, longest);
  });
});

Deno.test("a PUT under a value that is not a seat is refused once, and sends nothing", async () => {
  await withServer(async (port, requests) => {
    const r = await notSent(
      `http://127.0.0.1:${port}/ok`,
      ["status", "K", "4", "idle"],
      "Developer",
    );
    const said = r.out.split("\n").filter((l) => l.startsWith("request.sh:"));
    assertEquals(said, ["request.sh: SPECNAUT_AGENT is not a seat; nothing was sent"]);
    assertEquals((await requests()).length, 0);
  });
});

Deno.test("a PUT whose body names another agent than SPECNAUT_AGENT sends nothing", async () => {
  await withServer(async (port, requests) => {
    const body = '{"projectKey":"K","number":4,"agent":"security-expert","state":"idle"}';
    const r = await run(
      "request.sh",
      ["PUT", "/tasks/agent-status"],
      `http://127.0.0.1:${port}/ok`,
      {
        ...as("developer", { body }),
      },
    );
    assertEquals(r.code, 2, r.out);
    assertStringIncludes(r.out, "names another agent than SPECNAUT_AGENT");
    assertEquals((await requests()).length, 0);
  });
});

Deno.test("request.sh traces nothing of the token, even run under bash -x", async () => {
  await withServer(async (port, requests) => {
    const r = await run("request.sh", ["GET", "/columns"], `http://127.0.0.1:${port}/ok`, {
      env: { SHELLOPTS: "xtrace" },
    });
    assertEquals(r.code, 0, r.out);
    assertStringIncludes(r.out, "+ ", "bash -x traced nothing: the probe did not run");
    assertEquals(r.out.includes(TOKEN), false, r.out);
    assertEquals((await only(requests, 0)).authorization, `Bearer ${TOKEN}`);
  });
});

/** Every file a project on `backend` receives, as `harnessKey` renders it. */
function shipped(harnessKey: string, backend: BacklogBackend): [string, string][] {
  const harness = HARNESSES.find((h) => h.key === harnessKey);
  assert(harness);
  const options = { versionScheme: "semver", specBackend: "local", specAutogen: false } as const;
  const bundle = harness.mapBundle(CORE_BUNDLE, { ...options, backlogBackend: backend });
  return Object.entries(bundle).map(([dest, f]) => [dest, f.content ?? ""]);
}

const SCRIPT = ".specnaut/scripts/backlog/attribute.sh";
const CALLS = ["export SPECNAUT_AGENT=", "attribute.sh status", "attribute.sh verdict"];

Deno.test("nothing is attributed on a GitHub, GitLab or local backend", () => {
  for (const { key } of HARNESSES) {
    for (const backend of KNOWN_BACKLOG_BACKENDS) {
      const naming = shipped(key, backend)
        .filter(([, c]) => /attribute\.sh|SPECNAUT_AGENT|X-Specnaut-Agent/.test(c));
      if (backend !== "project") {
        assertEquals(naming.map(([d]) => d), [], `${key}/${backend}`);
        continue;
      }
      assert(naming.some(([d]) => d === SCRIPT), key);
      // The task skill, wherever this harness keeps it, says when each call is made.
      const skill = naming.filter(([d]) => d !== SCRIPT).map(([, c]) => c).join("\n");
      for (const call of CALLS) assertStringIncludes(skill, call, key);
    }
  }
});
