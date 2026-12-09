import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  ACCOUNT,
  ALICE,
  BOB,
  type Cloudflare,
  CONFIG,
  GH_TOKEN,
  json,
  run,
  SEND_API,
  TOKEN,
} from "./release_announce_fixture.ts";

/**
 * The announcement when something goes wrong: a refused or unreadable answer, a release GitHub
 * cannot return, a marker it cannot write, and the redaction of every secret from every output.
 */

Deno.test("a 200 answering success:false is refused with a warning, never sent", async () => {
  const cloudflare = () =>
    json(200, { success: false, errors: [{ code: 10001, message: "invalid_request_schema" }] });
  const r = await run(["v1.2.0"], { env: CONFIG, cloudflare });
  assertEquals(r.outcome, "refused");
  assertStringIncludes(r.out, "::warning::");
  assertStringIncludes(r.out, "10001 invalid_request_schema");
  assertEquals(r.output, "sent=false\n");
  assertEquals(r.marker, "");
  assert(!r.summary.includes("sent to"), r.summary);
});

Deno.test("a non-2xx answer, or one that is not JSON, is refused with its status", async () => {
  for (const response of [json(403, { success: true }), new Response("<html>", { status: 502 })]) {
    const r = await run(["v1.2.0"], { env: CONFIG, cloudflare: () => response });
    assertEquals(r.outcome, "refused");
    assertStringIncludes(r.out, `HTTP ${response.status}`);
    assertEquals(r.output, "sent=false\n");
    assertEquals(r.marker, "");
  }
});

Deno.test("an answer that is not JSON says why in the warning", async () => {
  const cloudflare = () => new Response("<html>", { status: 502 });
  const r = await run(["v1.2.0"], { env: CONFIG, cloudflare });
  assertStringIncludes(r.out, "HTTP 502, its body is not JSON: SyntaxError");
  const release = new Response("oops", { status: 200 });
  const g = await run(["v1.2.0"], { env: CONFIG, release });
  assertStringIncludes(
    g.out,
    "GitHub returned no notes for v1.2.0 (HTTP 200, its body is not JSON",
  );
});

Deno.test("a sent mail whose marker cannot be written is still sent, with a warning", async () => {
  const r = await run(["v1.2.0"], { env: CONFIG, marker: "missing-dir/marker" });
  assertEquals(r.outcome, "sent");
  assertEquals(r.output, "sent=true\n");
  assertStringIncludes(r.out, "::warning::release mail for v1.2.0 sent, marker not written");
});

Deno.test("a release GitHub cannot return, or a malformed tag, sends nothing", async () => {
  const gone = await run(["v1.2.0"], { env: CONFIG, release: json(404, { message: "Not Found" }) });
  assertEquals([gone.outcome, gone.sends.length], ["refused", 0]);
  assertStringIncludes(gone.out, "HTTP 404");
  const bad = await run(["v1.2.0;rm -rf"], { env: CONFIG });
  assertEquals([bad.outcome, bad.sends.length], ["refused", 0]);
  assertEquals(bad.output, "sent=false\n");
});

Deno.test("no token, account, recipient or GitHub token reaches any output", async () => {
  const echo = `${TOKEN} ${ACCOUNT} ${ALICE.toUpperCase()} ${BOB} ${GH_TOKEN} ${SEND_API}`;
  const cases: Cloudflare[] = [
    () => json(400, { success: false, errors: [{ code: 10205, message: echo }] }),
    () => {
      throw new TypeError(`error sending request for url (${SEND_API}): ${echo}`);
    },
  ];
  for (const cloudflare of cases) {
    const r = await run(["v1.2.0"], { env: CONFIG, cloudflare });
    assertEquals(r.outcome, "refused");
    const everything = `${r.out}\n${r.summary}\n${r.output}`;
    assertStringIncludes(everything, "***");
    for (const secret of [TOKEN, ACCOUNT, ALICE, BOB, GH_TOKEN, CONFIG.RELEASE_MAIL_RECIPIENTS]) {
      assert(!everything.toLowerCase().includes(secret.toLowerCase()), `${secret} printed`);
    }
  }
});
