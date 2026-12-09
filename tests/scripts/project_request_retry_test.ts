import { assertEquals, assertStringIncludes } from "@std/assert";
import { run, TOKEN, withServer } from "./project_stub.ts";

// cli#881: a 429 (a rate limit) and a 503 (temporarily unavailable) are refusals: the
// request was not applied, so `request.sh` waits as `Retry-After` says and sends it again,
// a write included. Bounded: past the attempts, or asked to wait too long, it fails with
// exit 22 and names which limit. Nothing else is retried. Real script, real curl, the stub
// server's `/limit/<status>/<n>/<retry-after>/` route.

const BODY = '{"projectKey":"K","title":"t"}';

/** The run's outcome, with the token held off curl's arguments and the output. */
async function send(port: string, route: string, method: "GET" | "POST") {
  const args = [method, method === "GET" ? "/columns?projectKey={project}" : "/tasks"];
  const r = await run("request.sh", args, `http://127.0.0.1:${port}${route}`, {
    body: method === "POST" ? BODY : "",
  });
  assertEquals(r.curlLog.includes(TOKEN), false, r.curlLog);
  assertEquals(r.out.includes(TOKEN), false, r.out);
  return r;
}

Deno.test("request.sh: a write refused on the rate limit is sent again after Retry-After, once applied", async () => {
  await withServer(async (port, requests) => {
    const r = await send(port, "/limit/429/1/2", "POST");
    assertEquals(r.code, 0, r.out);
    assertEquals(JSON.parse(r.stdout).task.key, "K-1");
    assertStringIncludes(
      r.out,
      "rate limit was reached (HTTP 429); retrying in 2s (attempt 2 of 4)",
    );
    const all = await requests();
    assertEquals(all.length, 2, JSON.stringify(all));
    for (const q of all) {
      assertEquals(q.authorization, `Bearer ${TOKEN}`);
      assertEquals(q.body, BODY);
    }
  });
});

Deno.test("request.sh: a 503 with no Retry-After backs off 1s, 2s, 4s; an HTTP-date one 1s", async () => {
  await withServer(async (port, requests) => {
    const r = await send(port, "/limit/503/3/-", "GET");
    assertEquals(r.code, 0, r.out);
    for (const [s, n] of [[1, 2], [2, 3], [4, 4]]) {
      assertStringIncludes(r.out, `unavailable (HTTP 503); retrying in ${s}s (attempt ${n} of 4)`);
    }
    assertEquals((await requests()).length, 4);
  });
  await withServer(async (port, requests) => {
    const r = await send(port, "/limit/503/1/date", "GET");
    assertEquals(r.code, 0, r.out);
    assertStringIncludes(r.out, "retrying in 1s (attempt 2 of 4)");
    assertEquals((await requests()).length, 2);
  });
});

Deno.test("request.sh: a 503 to a write is sent again only when Retry-After gives seconds", async () => {
  await withServer(async (port, requests) => {
    const r = await send(port, "/limit/503/1/-", "POST");
    assertEquals(r.code, 22, r.out);
    assertStringIncludes(r.out, "temporarily unavailable");
    assertEquals((await requests()).length, 1);
  });
  await withServer(async (port, requests) => {
    const r = await send(port, "/limit/503/1/2", "POST");
    assertEquals(r.code, 0, r.out);
    assertEquals((await requests()).length, 2);
  });
});

/** The last line the script wrote on stderr. */
const lastLine = (out: string) => out.trimEnd().split("\n").at(-1) ?? "";

Deno.test("request.sh: past the attempts it fails with 22, its last word naming the limit", async () => {
  for (
    const [status, limit] of [["429", "rate limit"], ["503", "temporarily unavailable"]]
  ) {
    await withServer(async (port, requests) => {
      const r = await send(port, `/limit/${status}/99/0`, "POST");
      assertEquals(r.code, 22, r.out);
      const last = lastLine(r.out);
      assertStringIncludes(last, "error: ", r.out);
      assertStringIncludes(last, limit, r.out);
      assertStringIncludes(last, "after 4 attempts", r.out);
      assertEquals((await requests()).length, 4, status);
    });
  }
});

Deno.test("request.sh: a Retry-After past the longest wait fails at once, naming the limit", async () => {
  for (const ra of ["3600", "12345678901234567890"]) {
    await withServer(async (port, requests) => {
      const r = await send(port, `/limit/429/99/${ra}`, "GET");
      assertEquals(r.code, 22, r.out);
      assertStringIncludes(lastLine(r.out), "rate limit", ra);
      assertEquals((await requests()).length, 1, ra);
    });
  }
});

Deno.test("request.sh: any other HTTP error is not retried, a write least of all", async () => {
  for (const status of ["500", "502", "404"]) {
    await withServer(async (port, requests) => {
      const r = await send(port, `/limit/${status}/99/0`, "POST");
      assertEquals(r.code, 22, `${status}\n${r.out}`);
      assertEquals((await requests()).length, 1, status);
    });
  }
});

Deno.test("request.sh: an HTTP error is said with its status", async () => {
  await withServer(async (port) => {
    const r = await send(port, "/status/404", "GET");
    assertEquals(r.code, 22, r.out);
    assertStringIncludes(r.out, "error: Specnaut Project answered HTTP 404.");
  });
});

Deno.test("request.sh: a connection is bounded in time, a request in flight never is", async () => {
  await withServer(async (port) => {
    const { curlLog } = await send(port, "/ok", "POST");
    assertStringIncludes(curlLog, " --connect-timeout 10 ");
    assertEquals(/ (--max-time|-m) /.test(curlLog), false, curlLog);
  });
});

Deno.test("request.sh: a request that reached no answer is not sent again", async () => {
  const r = await run("request.sh", ["POST", "/tasks"], "http://127.0.0.1:1/ok", { body: BODY });
  assertEquals(r.code !== 0 && r.code !== 22, true, r.out);
  assertEquals(r.curlLog.split("\n").filter((l) => l.startsWith("ARGS ")).length, 1, r.curlLog);
});
