import { assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { bashFile } from "./bash_file.ts";
import { PROJECT } from "./project_stub.ts";

// cli#881: `retry_wait`, request.sh's decision on a 429 or a 503, run alone on a headers
// file written here: the header shapes and the limits a real server and a real wait make
// slow or impossible to reach (a 1xx block first, an odd-case name, an ESC byte, the
// total budget). The function is cut out of the one shipped file, never copied.

/** `retry_wait`'s text, from its first line to the `}` closing it. */
async function retryWait(): Promise<string> {
  const lines = (await Deno.readTextFile(join(PROJECT, "_retry_wait.sh"))).split(/\r?\n/);
  const start = lines.indexOf("retry_wait() {");
  assertEquals(start >= 0, true, "retry_wait moved out of _retry_wait.sh");
  return lines.slice(start, lines.indexOf("}", start) + 1).join("\n");
}

type Wait = { code: number; delay: string; err: string };

/** `retry_wait <status> <method> <attempt> <waited>` on a headers file holding `headers`. */
async function decide(
  headers: string | null,
  status: string,
  method: string,
  attempt: number,
  waited = 0,
): Promise<Wait> {
  const dir = await Deno.makeTempDir({ prefix: "retry-wait-" });
  try {
    const file = join(dir, "headers");
    if (headers !== null) await Deno.writeTextFile(file, headers);
    await Deno.writeTextFile(join(dir, "fn.sh"), await retryWait());
    const { code, stdout, stderr } = await bashFile(
      'set -euo pipefail; . ./fn.sh; retry_wait "$@" ./headers',
      [status, method, String(attempt), String(waited)],
      { cwd: dir },
    );
    const dec = new TextDecoder();
    return { code, delay: dec.decode(stdout).trim(), err: dec.decode(stderr) };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

/** A refusal's headers, CRLF as on the wire, with `extra` header lines. */
const refusal = (status: string, ...extra: string[]) =>
  [`HTTP/1.1 ${status} No`, ...extra, "Content-Length: 0", "", ""].join("\r\n");
const CONTINUE = "HTTP/1.1 100 Continue\r\n\r\n";

Deno.test("retry_wait: Retry-After is read in any case, CRLF, from the final block only", async () => {
  assertEquals(
    (await decide(CONTINUE + refusal("429", "rEtRy-AfTeR: 2"), "429", "POST", 1)).delay,
    "2",
  );
  assertEquals(
    (await decide(
      "HTTP/1.1 100 Continue\r\nRetry-After: 9\r\n\r\n" + refusal("429"),
      "429",
      "GET",
      1,
    )).delay,
    "1",
  );
  assertEquals((await decide(refusal("429", "Retry-After:\t7 "), "429", "GET", 1)).delay, "7");
  assertEquals((await decide(null, "429", "GET", 2)).delay, "2");
});

Deno.test("retry_wait: a Retry-After that is not plain seconds takes the backoff", async () => {
  for (
    const [value, delay] of [
      ["-5", "1"],
      ["0002", "2"],
      ["08", "8"],
      ["1.5", "1"],
      ["Wed, 21 Oct 2026 07:28:00 GMT", "1"],
      ["2\x1b[31m", "1"],
    ]
  ) {
    const r = await decide(refusal("429", `Retry-After: ${value}`), "429", "GET", 1);
    assertEquals([r.code, r.delay], [0, delay], JSON.stringify(value));
    assertEquals(r.err.includes("\x1b"), false, JSON.stringify(r.err));
  }
});

Deno.test("retry_wait: the backoff doubles with each attempt", async () => {
  const delays = [];
  for (const attempt of [1, 2, 3]) {
    delays.push((await decide(refusal("503"), "503", "GET", attempt)).delay);
  }
  assertEquals(delays, ["1", "2", "4"]);
});

Deno.test("retry_wait: past one wait of 60s, 4 attempts or 75s in all, it fails with 22 naming the limit", async () => {
  for (
    const [ra, attempt, waited, says] of [
      ["61", 1, 0, "over 60s"],
      ["12345678901234567890", 1, 0, "over 60s"],
      ["0", 4, 0, "after 4 attempts"],
      ["30", 3, 60, "75s in all"],
    ] as const
  ) {
    const r = await decide(refusal("429", `Retry-After: ${ra}`), "429", "GET", attempt, waited);
    assertEquals([r.code, r.delay], [22, ""], `${ra}\n${r.err}`);
    assertStringIncludes(r.err, "rate limit", ra);
    assertStringIncludes(r.err, says, ra);
  }
  const atBudget = await decide(refusal("429", "Retry-After: 30"), "429", "GET", 2, 45);
  assertEquals([atBudget.code, atBudget.delay], [0, "30"]);
});

Deno.test("retry_wait: a 503 to a POST or PATCH is retried only on a Retry-After in seconds", async () => {
  for (const method of ["POST", "PATCH"]) {
    for (
      const headers of [
        refusal("503"),
        refusal("503", "Retry-After: Wed, 21 Oct 2026 07:28:00 GMT"),
      ]
    ) {
      const r = await decide(headers, "503", method, 1);
      assertEquals([r.code, r.delay], [22, ""], `${method}\n${r.err}`);
      assertStringIncludes(r.err, "temporarily unavailable", method);
    }
    assertEquals((await decide(refusal("503", "Retry-After: 2"), "503", method, 1)).delay, "2");
  }
  assertEquals((await decide(refusal("503"), "503", "DELETE", 1)).delay, "1");
  assertEquals((await decide(refusal("429"), "429", "POST", 1)).delay, "1");
});
