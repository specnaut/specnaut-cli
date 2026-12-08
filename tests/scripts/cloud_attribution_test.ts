import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import { HARNESSES } from "../../src/cli/harnesses.ts";
import { KNOWN_BACKLOG_BACKENDS } from "../../src/domain/installed_lock.ts";
import type { BacklogBackend } from "../../src/domain/installed_lock.ts";
import { run, type StubRequest, withServer } from "./cloud_stub.ts";

// cli#882: a Cloud board credits the agent that acts. Every write `request.sh` sends names it in
// X-Specnaut-Agent, and `attribute.sh` puts its live status and a review seat's verdict. Real
// scripts, a real curl and the stub server: what is read back is what reached the API.

const WRITE = '{"projectKey":"K","number":4,"status":"In review"}';
const as = (seat: string) => ({ env: { SPECNAUT_AGENT: seat } });

/** The one request the stub received since `seen` of them, and how many it has now. */
async function only(requests: () => Promise<StubRequest[]>, seen: number) {
  const all = await requests();
  assertEquals(all.length, seen + 1, JSON.stringify(all.slice(seen)));
  return all[seen];
}

Deno.test("a write carries the acting agent; a read carries none", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    const calls: [string, string, string][] = [
      ["POST", "/tasks", '{"projectKey":"K","title":"t"}'],
      ["PATCH", "/tasks", WRITE],
      ["DELETE", "/tasks?projectKey={project}&number=4", ""],
      ["POST", "/comments", '{"projectKey":"K","number":4,"body":"b"}'],
    ];
    for (const [i, [method, path, body]] of calls.entries()) {
      const r = await run("request.sh", [method, path], url, { body, ...as("code-reviewer") });
      assertEquals(r.code, 0, r.out);
      const q = await only(requests, i);
      assertEquals([q.method, q.agent], [method, "code-reviewer"], path);
    }
    const r = await run("request.sh", ["GET", "/tasks?projectKey={project}"], url, as("developer"));
    assertEquals(r.code, 0, r.out);
    assertEquals((await only(requests, calls.length)).agent, null);
    const anon = await run("request.sh", ["PATCH", "/tasks"], url, { body: WRITE, ...as("") });
    assertEquals(anon.code, 0, anon.out);
    assertEquals(anon.out.includes("SPECNAUT_AGENT"), false, anon.out);
    assertEquals((await only(requests, calls.length + 1)).agent, null);
  });
});

Deno.test("a value that is not a seat is left off, and the write still lands", async () => {
  const notSeats = [
    "Developer",
    "1developer",
    "-developer",
    "developer-",
    "code--reviewer",
    "code_reviewer",
    "dev\nX-Other: 1",
    "dévelopeur",
    "a".repeat(41),
  ];
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    for (const [i, seat] of notSeats.entries()) {
      const r = await run("request.sh", ["PATCH", "/tasks"], url, { body: WRITE, ...as(seat) });
      assertEquals(r.code, 0, `${JSON.stringify(seat)}\n${r.out}`);
      assertStringIncludes(r.out, "SPECNAUT_AGENT is not a seat");
      assertEquals((await only(requests, i)).agent, null, JSON.stringify(seat));
    }
    const longest = `${"a".repeat(38)}-b`;
    const r = await run("request.sh", ["PATCH", "/tasks"], url, { body: WRITE, ...as(longest) });
    assertEquals(r.code, 0, r.out);
    assertEquals((await only(requests, notSeats.length)).agent, longest);
  });
});

Deno.test("status: working when a phase starts, idle when it ends", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    const start = await run("attribute.sh", ["status", "K", "42", "working", "implement"], url, {
      ...as("developer"),
    });
    assertEquals([start.code, start.out], [0, ""]);
    const end = await run("attribute.sh", ["status", "K", "42", "idle"], url, as("developer"));
    assertEquals([end.code, end.out], [0, ""]);
    const sent = await requests();
    assertEquals(sent.map((q) => [q.method, q.path]), [
      ["PUT", "/ok/api/v1/tasks/agent-status"],
      ["PUT", "/ok/api/v1/tasks/agent-status"],
    ]);
    assertEquals(sent.map((q) => JSON.parse(q.body)), [
      { projectKey: "K", number: 42, agent: "developer", state: "working", line: "implement" },
      { projectKey: "K", number: 42, agent: "developer", state: "idle" },
    ]);
  });
});

Deno.test("status: the line is one line of at most 120 characters", async () => {
  await withServer(async (port, requests) => {
    const line = `a\tb\nc\x1b[31m${"é".repeat(200)}`;
    const r = await run(
      "attribute.sh",
      ["status", "K", "7", "working", line],
      `http://127.0.0.1:${port}/ok`,
      as("developer"),
    );
    assertEquals(r.code, 0, r.out);
    const sent = JSON.parse((await only(requests, 0)).body).line as string;
    assertEquals([...sent].length, 120);
    assertEquals(sent.startsWith("a b c [31m"), true, sent);
  });
});

Deno.test("verdict: each review seat's verdict is posted, with its counts", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    const seats: [string, string[]][] = [
      ["code-reviewer", ["needs_followup", "0", "0", "2", "10000"]],
      ["security-expert", ["fail", "1", "0", "0", "0"]],
      ["accessibility-expert", ["pass"]],
    ];
    for (const [seat, args] of seats) {
      const r = await run("attribute.sh", ["verdict", "K", "42", ...args], url, as(seat));
      assertEquals([r.code, r.out], [0, ""], seat);
    }
    const sent = await requests();
    assertEquals(sent.map((q) => q.path), Array(3).fill("/ok/api/v1/tasks/review-verdict"));
    assertEquals(sent.map((q) => JSON.parse(q.body)), [
      {
        projectKey: "K",
        number: 42,
        agent: "code-reviewer",
        verdict: "needs_followup",
        counts: { critical: 0, high: 0, medium: 2, low: 10000 },
      },
      {
        projectKey: "K",
        number: 42,
        agent: "security-expert",
        verdict: "fail",
        counts: { critical: 1, high: 0, medium: 0, low: 0 },
      },
      { projectKey: "K", number: 42, agent: "accessibility-expert", verdict: "pass" },
    ]);
  });
});

Deno.test("a failed or refused attribution exits 0, says so, and fails nothing", async () => {
  await withServer(async (port, requests) => {
    const ok = `http://127.0.0.1:${port}/ok`;
    // The row an attribution follows lands first, and stands whatever the attribution meets.
    const row = await run("request.sh", ["PATCH", "/tasks"], ok, {
      body: WRITE,
      ...as("developer"),
    });
    assertEquals(row.code, 0, row.out);
    const refused = [400, 403, 404, 409, 500].map((s) => `http://127.0.0.1:${port}/status/${s}`);
    for (const url of [...refused, "http://127.0.0.1:9"]) {
      const r = await run("attribute.sh", ["status", "K", "42", "working", "review"], url, {
        ...as("code-reviewer"),
      });
      assertEquals(r.code, 0, `${url}\n${r.out}`);
      assertStringIncludes(r.out, "attribute.sh: not sent", url);
    }
    // A call that cannot be sent as the contract has it sends nothing, and exits 0 too.
    const malformed: [string[], string][] = [
      [["status", "K", "42", "working"], ""],
      [["status", "K", "42", "busy"], "developer"],
      [["status", "K", "0", "idle"], "developer"],
      [["verdict", "K", "42", "ok"], "code-reviewer"],
      [["verdict", "K", "42", "pass", "0", "0", "0"], "code-reviewer"],
      [["verdict", "K", "42", "pass", "0", "0", "0", "10001"], "code-reviewer"],
      [["verdict", "OTHER", "42", "pass"], "code-reviewer"],
      [["review", "K", "42"], "code-reviewer"],
    ];
    for (const [args, seat] of malformed) {
      const r = await run("attribute.sh", args, ok, as(seat));
      assertEquals(r.code, 0, `${args.join(" ")}\n${r.out}`);
      assertStringIncludes(r.out, "attribute.sh: not sent", args.join(" "));
    }
    const reached = (await requests()).slice(1).map((q) => q.path);
    assertEquals(reached.length, refused.length, reached.join("\n"));
  });
});

/** Every file a project on `backend` receives, as its harness renders it. */
function shipped(harnessKey: string, backend: BacklogBackend): [string, string][] {
  const harness = HARNESSES.find((h) => h.key === harnessKey);
  assert(harness);
  const bundle = harness.mapBundle(CORE_BUNDLE, {
    backlogBackend: backend,
    versionScheme: "semver",
    specBackend: "local",
    specAutogen: false,
  });
  return Object.entries(bundle).map(([dest, f]) => [dest, f.content ?? ""]);
}

Deno.test("nothing is attributed on a GitHub, GitLab or local backend", () => {
  for (const { key } of HARNESSES) {
    for (const backend of KNOWN_BACKLOG_BACKENDS) {
      const files = shipped(key, backend);
      const naming = files.filter(([, c]) =>
        /attribute\.sh|SPECNAUT_AGENT|X-Specnaut-Agent/.test(c)
      );
      if (backend !== "cloud") {
        assertEquals(naming.map(([d]) => d), [], `${key}/${backend}`);
        continue;
      }
      const script = ".specnaut/scripts/backlog/attribute.sh";
      assert(naming.some(([d]) => d === script), key);
      // The task skill, wherever this harness keeps it, says when each call is made.
      const skill = naming.filter(([d]) => d !== script).map(([, c]) => c).join("\n");
      for (
        const call of ["export SPECNAUT_AGENT=", "attribute.sh status", "attribute.sh verdict"]
      ) {
        assertStringIncludes(skill, call, key);
      }
    }
  }
});

Deno.test("a 429 or 503 is one attempt: no Retry-After wait holds the phase", async () => {
  for (const status of [503, 429]) {
    await withServer(async (port, requests) => {
      const url = `http://127.0.0.1:${port}/limit/${status}/5/30`;
      const began = performance.now();
      const r = await run("attribute.sh", ["verdict", "K", "42", "pass"], url, as("code-reviewer"));
      const took = performance.now() - began;
      assertEquals(r.code, 0, r.out);
      assertStringIncludes(r.out, "attribute.sh: not sent");
      assert(took < 5000, `${status}: took ${took}ms`);
      assertEquals((await requests()).length, 1, `${status}: sent again`);
    });
  }
});
