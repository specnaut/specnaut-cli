import { fromFileUrl, join } from "@std/path";
import { announce } from "../../scripts/release/announce.ts";

/**
 * One run of `scripts/release/announce.ts` with GitHub and Cloudflare stubbed, its files in a
 * fresh folder, for release_announce_test.ts and release_announce_failures_test.ts. Every value
 * below is made up.
 */

export const ROOT = fromFileUrl(new URL("../../", import.meta.url));
export const TOKEN = "cf-token-0123456789abcdef";
export const ACCOUNT = "acct0123456789abcdef0123456789ab";
export const GH_TOKEN = "ghs_runscopedtoken0123456789";
export const ALICE = "alice@example.com";
export const BOB = "bob@example.org";
const RELEASE_API = "https://api.github.com/repos/acme/my-app/releases/tags/v1.2.0";
export const SEND_API =
  `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/email/sending/send`;
export const NOTES = "### Features\n\n- Add a `--json` flag";

export const CONFIG = {
  RELEASE_MAIL_CLOUDFLARE_TOKEN: TOKEN,
  RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
  RELEASE_MAIL_RECIPIENTS: `${ALICE}, ${BOB}`,
};

export type Sent = { url: string; headers: Headers; body: Record<string, unknown> };
export type Cloudflare = (sent: Sent) => Response | Promise<Response>;

export const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const accepted: Cloudflare = () =>
  json(200, { success: true, errors: [], result: { delivered: [ALICE, BOB] } });

/** One run of the script, its files in a fresh folder, GitHub and Cloudflare stubbed. */
export async function run(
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
