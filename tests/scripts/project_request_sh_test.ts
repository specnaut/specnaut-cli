import { assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { REDIRECT_REFUSED } from "../../src/domain/project/project_wire.ts";
import { PROJECT, run, textRule, TOKEN, withServer } from "./project_stub.ts";

// The Specnaut Project backend reaches Specnaut Project through `request.sh` alone. Real
// scripts, a real curl and a real HTTP server: a shim on PATH records what curl
// was handed, then runs it.

const BODY = '{"projectKey":"K","title":"t"}';
/** [script, its arguments, the body on its stdin]. */
const CALLS: [string, string[], string][] = [
  ["request.sh", ["GET", "/columns?projectKey={project}"], ""],
  ["request.sh", ["POST", "/tasks"], BODY],
  ["request.sh", ["PATCH", "/tasks"], BODY],
  ["item-record.sh", ["1"], ""],
];

Deno.test("request.sh: each request is authorized, and curl's arguments hold only the request", async () => {
  await withServer(async (port, requests) => {
    let seen = 0;
    for (const [script, args, body] of CALLS) {
      const { curlLog, out } = await run(script, args, `http://127.0.0.1:${port}/ok`, { body });
      const all = await requests();
      const mine = all.slice(seen);
      seen = all.length;
      assertEquals(mine.length > 0, true, `${script}: no request\n${out}`);
      for (const r of mine) assertEquals(r.authorization, `Bearer ${TOKEN}`, script);
      assertEquals(curlLog.includes(TOKEN), false, `${script}: ${curlLog}`);
      assertEquals(out.includes(TOKEN), false, `${script}: ${out}`);
    }
  });
});

Deno.test("request.sh: {project} is the configured key, under the API base", async () => {
  await withServer(async (port, requests) => {
    const r = await run(
      "request.sh",
      ["GET", "/tasks?projectKey={project}&number=4"],
      `http://127.0.0.1:${port}/ok`,
    );
    assertEquals(r.code, 0, r.out);
    assertEquals((await requests()).map((q) => q.path), ["/ok/api/v1/tasks"]);
    assertStringIncludes(r.curlLog, `/ok/api/v1/tasks?projectKey=K&number=4`);
  });
});

Deno.test("request.sh: a path that is not a plain API path, or a write with no body, sends nothing", async () => {
  await withServer(async (port, requests) => {
    const url = `http://127.0.0.1:${port}/ok`;
    for (
      const [args, body] of [
        [["GET", "tasks"], ""],
        [["GET", "/tasks x"], ""],
        [["GET", "/@evil.example/x"], ""],
        [["DELETE"], ""],
        [["OPTIONS", "/tasks"], BODY],
        [["POST", "/tasks"], ""],
      ] as [string[], string][]
    ) {
      const r = await run("request.sh", args, url, { body });
      assertEquals(r.code, 2, `${args.join(" ")}\n${r.out}`);
      assertEquals(r.curlLog, "", args.join(" "));
    }
    assertEquals((await requests()).length, 0);
  });
});

Deno.test("request.sh: a body is sent from a file, never on curl's command line", async () => {
  await withServer(async (port) => {
    const body = '{"projectKey":"K","title":"a title the log must not show"}';
    const r = await run("request.sh", ["POST", "/tasks"], `http://127.0.0.1:${port}/ok`, { body });
    assertEquals(r.code, 0, r.out);
    assertStringIncludes(r.curlLog, "--data-binary @");
    assertEquals(r.curlLog.includes("must not show"), false, r.curlLog);
  });
});

Deno.test("request.sh: a redirect is a failure, is said, and is not followed", async () => {
  await withServer(async (port, requests) => {
    for (const [script, args, body] of CALLS) {
      const { code, out } = await run(script, args, `http://127.0.0.1:${port}/moved`, { body });
      assertEquals(code !== 0, true, `${script} succeeded\n${out}`);
      assertStringIncludes(out, `error: ${REDIRECT_REFUSED}.`, script);
    }
    assertEquals((await requests()).filter((r) => r.path.startsWith("/elsewhere")), []);
  });
});

Deno.test("request.sh: curl runs on what the script gives it, whatever the user's own config says", async () => {
  await withServer(async (port, requests) => {
    const curlrc = 'location\nheader = "X-From-User-Config: 1"\n';
    for (const [script, args, body] of CALLS) {
      await run(script, args, `http://127.0.0.1:${port}/moved`, { curlrc, body });
      const { curlLog } = await run(script, args, `http://127.0.0.1:${port}/ok`, { curlrc, body });
      const calls = curlLog.split("\n").filter((l) => l.startsWith("ARGS "));
      assertEquals(calls.length > 0, true, script);
      for (const c of calls) assertEquals(c.startsWith("ARGS -q "), true, `${script}: ${c}`);
    }
    const all = await requests();
    assertEquals(all.length > 0, true);
    assertEquals(all.filter((r) => r.path.startsWith("/elsewhere")), []);
    assertEquals(all.filter((r) => r.extra !== null), []);
  });
});

Deno.test("request.sh: a token is sent exactly as it is, and one with a control character is refused", async () => {
  await withServer(async (port, requests) => {
    const odd = 'a"b\\c';
    const get = ["GET", "/columns?projectKey={project}"];
    await run("request.sh", get, `http://127.0.0.1:${port}/ok`, { token: odd });
    assertEquals((await requests()).map((r) => r.authorization), [`Bearer ${odd}`]);
    const r = await run("request.sh", get, `http://127.0.0.1:${port}/ok`, { token: "a\tb" });
    assertEquals(r.code, 2, r.out);
    assertEquals(r.curlLog, "");
    assertEquals((await requests()).length, 1);
  });
});

Deno.test("no project script but request.sh reaches curl or holds the token", async () => {
  for await (const f of Deno.readDir(PROJECT)) {
    if (f.name === "request.sh") continue;
    const text = await Deno.readTextFile(join(PROJECT, f.name));
    assertEquals(/(^|[\s($])curl\s+-/m.test(text), false, f.name);
    assertEquals(text.includes("Authorization"), false, f.name);
    assertEquals(text.includes("API_TOKEN"), false, f.name);
  }
});

Deno.test("request.sh: every 3xx is a failure, with or without somewhere to go", async () => {
  await withServer(async (port) => {
    for (const status of [300, 301, 302, 303, 304, 308]) {
      const r = await run(
        "request.sh",
        ["GET", "/columns"],
        `http://127.0.0.1:${port}/status/${status}`,
      );
      assertEquals(r.code !== 0, true, `${status}\n${r.out}`);
      assertStringIncludes(r.out, "redirected the request", String(status));
    }
  });
});

Deno.test("request.sh: an HTTP error or no connection fails, and is not called a redirect", async () => {
  await withServer(async (port) => {
    for (
      const url of [
        `http://127.0.0.1:${port}/status/404`,
        `http://127.0.0.1:${port}/status/500`,
        "http://127.0.0.1:1/ok",
      ]
    ) {
      for (const script of ["request.sh", "item-record.sh"]) {
        const args = script === "request.sh" ? ["GET", "/columns"] : ["1"];
        const r = await run(script, args, url);
        assertEquals(r.code !== 0, true, `${script} ${url}\n${r.out}`);
        assertEquals(r.out.includes("redirected"), false, `${script} ${url}\n${r.out}`);
      }
    }
  });
});

Deno.test("request.sh: curl's environment does not gain the token, even under an inherited name", async () => {
  await withServer(async (port) => {
    const { curlLog } = await run(
      "request.sh",
      ["GET", "/columns"],
      `http://127.0.0.1:${port}/ok`,
      {
        env: { API_TOKEN: "inherited" },
      },
    );
    assertEquals(curlLog.includes(" env:\n"), true, curlLog);
  });
});

// deno-lint-ignore no-control-regex
const NOT_PLAIN = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u200e\u200f\u2028-\u202e\u2066-\u2069]/;

Deno.test("request.sh: strings come back normalized, a body keeping its lines", async () => {
  await withServer(async (port) => {
    const r = await run(
      "request.sh",
      ["GET", "/tasks?projectKey={project}&number=1"],
      `http://127.0.0.1:${port}/dirty`,
    );
    assertEquals(r.code, 0, r.out);
    const task = JSON.parse(r.out).task;
    assertEquals(task.title, "t next]0;x");
    assertEquals(task.body, "first\nsecond\tthird\nfourth]0;x");
    assertEquals(r.out.match(NOT_PLAIN), null, JSON.stringify(r.out));
  });
});

Deno.test("request.sh: an answer that is no JSON is a failure", async () => {
  await withServer(async (port) => {
    const { code, out } = await run(
      "request.sh",
      ["GET", "/columns"],
      `http://127.0.0.1:${port}/garbage`,
    );
    assertEquals(code, 22, out);
    assertStringIncludes(out, "something other than JSON");
    assertEquals(out.includes("<html>"), false, out);
  });
});

Deno.test("request.sh: an empty success stays empty, and is not called bad JSON", async () => {
  await withServer(async (port) => {
    const { code, out } = await run(
      "request.sh",
      ["DELETE", "/tasks"],
      `http://127.0.0.1:${port}/status/204`,
    );
    assertEquals(code, 0, out);
    assertEquals(out, "");
  });
});

Deno.test("PROJECT_JSON, and the character rule it is built on, use no regex", async () => {
  const script = await Deno.readTextFile(join(PROJECT, "request.sh"));
  const start = script.indexOf(`PROJECT_JSON="$ISSUE_TEXT_JQ"'`);
  assertEquals(start > 0, true, "the filter moved");
  const filter = (await textRule()) + script.slice(start, script.indexOf("clean'", start));
  assertEquals(/gsub|\btest\(|\bsub\(/.test(filter), false, filter);
});

Deno.test("request.sh: a jq that cannot run the filter is reported as that", async () => {
  await withServer(async (port) => {
    const { code, out } = await run(
      "request.sh",
      ["GET", "/columns"],
      `http://127.0.0.1:${port}/ok`,
      {
        jqRefusesFilter: true,
      },
    );
    assertEquals(code !== 0, true, out);
    assertStringIncludes(out, "cannot run on this version of jq");
    assertEquals(out.includes("other than JSON"), false, out);
  });
});
