import { assertEquals, assertStringIncludes } from "@std/assert";
import { run, withServer } from "./project_stub.ts";

/**
 * A Specnaut Project read names its project through `{project}`, the configured key; a write names it in the
 * body's `projectKey`, which a `backlog.md` row fills from `<key>` as the session types it. So
 * `request.sh` holds every write body to the configured key: one naming another project, or none,
 * is refused before a token is asked for, and the body is never echoed.
 */

const REFUSED =
  "request.sh: the request body names another project than project_key; nothing was sent";

Deno.test("request.sh: a write whose body names another project, or none, sends nothing", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    for (
      const body of [
        '{"projectKey":"OTHER-SECRET","number":5}',
        '{"projectKey":"k","number":5}',
        '{"number":5,"title":"OTHER-SECRET"}',
        '[{"projectKey":"K"}]',
        "OTHER-SECRET",
      ]
    ) {
      for (const method of ["POST", "PATCH"]) {
        const r = await run("request.sh", [method, "/tasks"], url, { body });
        assertEquals(r.code, 2, `${method} ${body}\n${r.out}`);
        assertStringIncludes(r.out, REFUSED, body);
        assertEquals(r.out.includes("OTHER-SECRET"), false, r.out);
        assertEquals(r.curlLog, "", body);
      }
    }
    assertEquals((await requests()).length, 0);
  });
});

Deno.test("request.sh: a write whose body names the configured project is sent", async () => {
  await withServer(async (port, requests) => {
    const body = '{"projectKey":"K","number":5,"title":"t"}';
    const r = await run("request.sh", ["PATCH", "/tasks"], `http://127.0.0.1:${port}/ok`, { body });
    assertEquals(r.code, 0, r.out);
    assertEquals((await requests()).length, 1);
  });
});
