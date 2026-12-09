import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl, join } from "@std/path";
import { announce, parseArgs } from "../../scripts/release/announce.ts";

/**
 * `scripts/release/announce.ts` sends the release announcement once the release is live. It never
 * fails the release: missing configuration is a skip, a refused send a warning, and only an
 * accepted send says `sent=true`, the one output the workflow caches as the once-per-tag marker.
 * No secret, and no single recipient, reaches anything it prints or writes.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));
const TOKEN = "cf-token-0123456789abcdef";
const ACCOUNT = "acct0123456789abcdef0123456789ab";
const GH_TOKEN = "ghs_runscopedtoken0123456789";
const ALICE = "alice@example.com";
const BOB = "bob@example.org";
const RELEASE_API = "https://api.github.com/repos/acme/my-app/releases/tags/v1.2.0";
const SEND_API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/email/sending/send`;
const NOTES = "### Features\n\n- Add a `--json` flag";

const CONFIG = {
  RELEASE_MAIL_CLOUDFLARE_TOKEN: TOKEN,
  RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
  RELEASE_MAIL_RECIPIENTS: `${ALICE}, ${BOB}`,
};

type Sent = { url: string; headers: Headers; body: Record<string, unknown> };
type Cloudflare = (sent: Sent) => Response | Promise<Response>;

const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const accepted: Cloudflare = () =>
  json(200, { success: true, errors: [], result: { delivered: [ALICE, BOB] } });

/** One run of the script, its files in a fresh folder, GitHub and Cloudflare stubbed. */
async function run(
  args: string[],
  opts: {
    env?: Record<string, string>;
    cloudflare?: Cloudflare;
    release?: Response;
    marker?: string;
  } = {},
) {
  const dir = await Deno.makeTempDir({ prefix: "announce-" });
  try {
    const paths = {
      GITHUB_OUTPUT: join(dir, "output"),
      GITHUB_STEP_SUMMARY: join(dir, "summary"),
    };
    const marker = join(dir, opts.marker ?? "marker");
    const sends: Sent[] = [];
    const lines: string[] = [];
    const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === RELEASE_API) {
        return opts.release ?? json(200, { tag_name: "v1.2.0", prerelease: false, body: NOTES });
      }
      if (url.startsWith("https://api.cloudflare.com/")) {
        const sent = {
          url,
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body)),
        };
        sends.push(sent);
        return await (opts.cloudflare ?? accepted)(sent);
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const env = { GITHUB_REPOSITORY: "acme/my-app", GH_TOKEN, ...paths, ...opts.env };
    const outcome = await announce([...args, "--marker", marker], {
      env: (k) => env[k as keyof typeof env],
      fetch: fetchStub as typeof fetch,
      print: (l) => lines.push(l),
    });
    // A file the run did not write reads as empty; any other read error fails the test.
    const read = (p: string) =>
      Deno.readTextFile(p).catch((e) => {
        if (e instanceof Deno.errors.NotFound) return "";
        throw e;
      });
    return {
      outcome,
      sends,
      out: lines.join("\n"),
      output: await read(paths.GITHUB_OUTPUT),
      summary: await read(paths.GITHUB_STEP_SUMMARY),
      marker: await read(marker),
    };
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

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
