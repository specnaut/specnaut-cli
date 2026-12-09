import { assertEquals } from "@std/assert";
import { withServer } from "./project_stub.ts";
import { notSent, sent } from "./project_attribution_fixture.ts";

// cli#882: `attribute.sh` puts the acting agent's live status on a task and a review seat's
// verdict, and never fails the phase it reports on. Real scripts, a real curl and the stub
// server: what is read back is what reached the API.

const STATUS = "/ok/api/v1/tasks/agent-status";
const VERDICT = "/ok/api/v1/tasks/review-verdict";
const base = { projectKey: "K", number: 42 };

Deno.test("status: working when a phase starts, idle when it ends", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    const start = await sent(
      url,
      ["status", "K", "42", "working", "implement"],
      "developer",
      requests,
    );
    const end = await sent(url, ["status", "K", "42", "idle"], "developer", requests);
    assertEquals([start.method, start.path, end.method, end.path], ["PUT", STATUS, "PUT", STATUS]);
    const working = { ...base, agent: "developer", state: "working", line: "implement" };
    assertEquals([start.body, end.body], [working, { ...base, agent: "developer", state: "idle" }]);
  });
});

Deno.test("status: a line goes only with working, and only when it holds something", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    for (const args of [["idle", "implement"], ["working", ""]]) {
      const { body } = await sent(url, ["status", "K", "42", ...args], "developer", requests);
      assertEquals("line" in body, false, args.join(" "));
    }
  });
});

Deno.test("status: the line is printable, one line, 120 UTF-16 units at most", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    const marks = "a\tb\nc\x1b\u0085d e‮f⁦g";
    const line = `${marks}${"😀".repeat(100)}`;
    const { body } = await sent(url, ["status", "K", "7", "working", line], "developer", requests);
    const expected = `a b c  d e f g${"😀".repeat(53)}`;
    assertEquals(body.line, expected);
    assertEquals(body.line.length <= 120 && body.line.length > 118, true, String(body.line.length));
  });
});

Deno.test("verdict: each review seat's verdict is posted, with its counts", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    const post = (seat: string, args: string[]) =>
      sent(url, ["verdict", "K", "42", ...args], seat, requests);
    const code = await post("code-reviewer", ["needs_followup", "0", "0", "2", "10000"]);
    const sec = await post("security-expert", ["fail", "1", "0", "0", "0"]);
    const a11y = await post("accessibility-expert", ["pass"]);
    assertEquals([code.path, sec.path, a11y.path], [VERDICT, VERDICT, VERDICT]);
    assertEquals(code.body.counts, { critical: 0, high: 0, medium: 2, low: 10000 });
    assertEquals(sec.body, {
      ...base,
      agent: "security-expert",
      verdict: "fail",
      counts: { critical: 1, high: 0, medium: 0, low: 0 },
    });
    assertEquals(a11y.body, { ...base, agent: "accessibility-expert", verdict: "pass" });
  });
});

Deno.test("an attribution Specnaut Project refuses, or cannot take, exits 0 and says so", async () => {
  await withServer(async (port, requests) => {
    const refused = [400, 403, 404, 409, 500].map((s) => `http://127.0.0.1:${port}/status/${s}`);
    for (const url of [...refused, "http://127.0.0.1:9"]) {
      await notSent(url, ["status", "K", "42", "working", "review"], "code-reviewer");
    }
    assertEquals((await requests()).length, refused.length);
  });
});

/** Calls that cannot be sent as the contract has them, and the seat each runs as. */
const MALFORMED: [string[], string][] = [
  [["status", "K", "42", "working"], ""],
  [["status", "K", "42", "busy"], "developer"],
  [["status", "K", "0", "idle"], "developer"],
  [["verdict", "K", "42", "ok"], "code-reviewer"],
  [["verdict", "K", "42", "pass", "0", "0", "0"], "code-reviewer"],
  [["verdict", "K", "42", "pass", "0", "0", "0", "10001"], "code-reviewer"],
  [["verdict", "OTHER", "42", "pass"], "code-reviewer"],
  [["review", "K", "42"], "code-reviewer"],
];

Deno.test("a call that is not the contract's sends nothing, and exits 0", async () => {
  await withServer(async (port, requests) => {
    for (const [args, seat] of MALFORMED) await notSent(`http://127.0.0.1:${port}/ok`, args, seat);
    assertEquals((await requests()).length, 0);
  });
});

Deno.test("a 429 or 503 is one attempt: no Retry-After wait holds the phase", async () => {
  for (const status of [503, 429]) {
    await withServer(async (port, requests) => {
      const url = `http://127.0.0.1:${port}/limit/${status}/5/30`;
      await notSent(url, ["verdict", "K", "42", "pass"], "code-reviewer");
      assertEquals((await requests()).length, 1, `${status}: sent again`);
    });
  }
});

Deno.test("an API that holds its answer past 5s does not hold the phase", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/slow/8000`;
    await notSent(url, ["status", "K", "42", "working", "review"], "code-reviewer");
    assertEquals((await requests()).length, 1);
  });
});
