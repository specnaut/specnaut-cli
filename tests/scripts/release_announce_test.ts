import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  ALICE,
  BOB,
  CONFIG,
  json,
  NOTES,
  ROOT,
  run,
  SEND_API,
  TOKEN,
} from "./release_announce_fixture.ts";
import { parseArgs } from "../../scripts/release/announce.ts";

/**
 * `scripts/release/announce.ts` sends the release announcement once the release is live. It never
 * fails the release: missing configuration is a skip, a refused send a warning, and only an
 * accepted send says `sent=true`, the one output the workflow caches as the once-per-run marker.
 * No secret, and no single recipient, reaches anything it prints or writes.
 */

Deno.test("an accepted send posts one mail to every recipient and says sent=true", async () => {
  const r = await run(["v1.2.0"], { env: CONFIG });
  assertEquals(r.outcome, "sent");
  assertEquals(r.sends.length, 1);
  const [send] = r.sends;
  assertEquals(send.url, SEND_API);
  assertEquals(send.headers.get("authorization"), `Bearer ${TOKEN}`);
  assertEquals(send.headers.get("content-type"), "application/json");
  assertEquals(send.body.from, { address: "release@specnaut.com", name: "Specnaut" });
  assertEquals(send.body.to, [ALICE, BOB]);
  assertEquals(send.body.subject, "Specnaut CLI v1.2.0 is out");
  assertStringIncludes(
    String(send.body.html),
    "https://github.com/acme/my-app/releases/tag/v1.2.0",
  );
  assertStringIncludes(String(send.body.text), "- Add a --json flag");
  assertEquals(r.output, "sent=true\n");
  assertEquals(r.marker, "v1.2.0\n");
  assertStringIncludes(r.out, "::notice::");
  assertStringIncludes(r.summary, "sent to 2 recipients");
});

Deno.test("a prerelease is named as one in the subject", async () => {
  const release = json(200, { tag_name: "v1.2.0", prerelease: true, body: NOTES });
  const r = await run(["v1.2.0"], { env: CONFIG, release });
  assertEquals(r.sends[0].body.subject, "Specnaut CLI v1.2.0 is out (prerelease)");
});

Deno.test("--dry-run prints the mail and sends nothing, with or without the secrets", async () => {
  for (const env of [{}, CONFIG]) {
    const r = await run(["v1.2.0", "--dry-run"], { env });
    assertEquals(r.outcome, "dry-run");
    assertEquals(r.sends.length, 0);
    assertStringIncludes(r.out, "Subject: Specnaut CLI v1.2.0 is out");
    assertStringIncludes(r.out, "- Add a --json flag");
    assertStringIncludes(r.out, "<!DOCTYPE html>");
    assertEquals(r.output, "sent=false\n");
    assertEquals(r.marker, "");
  }
});

for (const missing of Object.keys(CONFIG)) {
  Deno.test(`without ${missing} the send is skipped with a notice`, async () => {
    const r = await run(["v1.2.0"], { env: { ...CONFIG, [missing]: "" } });
    assertEquals(r.outcome, "skipped");
    assertEquals(r.sends.length, 0);
    assertStringIncludes(r.out, `::notice::`);
    assertStringIncludes(r.out, missing);
    assertStringIncludes(r.summary, `release mail skipped: ${missing} not set`);
    assertEquals(r.output, "sent=false\n");
    assertEquals(r.marker, "");
  });
}

Deno.test("the marker is written only where --marker names it", () => {
  assertEquals(parseArgs(["v1.2.0"]), { tag: "v1.2.0", dryRun: false });
  assertEquals(parseArgs(["--marker", "m", "v1.2.0", "--dry-run"]), {
    tag: "v1.2.0",
    dryRun: true,
    marker: "m",
  });
});

Deno.test("the script exits 0 whatever happens", async () => {
  const r = await new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-env", `${ROOT}scripts/release/announce.ts`, "not-a-tag"],
    clearEnv: true,
    env: { NO_COLOR: "1", HOME: Deno.env.get("HOME") ?? "", PATH: Deno.env.get("PATH") ?? "" },
  }).output();
  assertEquals(r.code, 0);
  assertStringIncludes(new TextDecoder().decode(r.stdout), "::warning::");
});
