/**
 * Emails the maintainers the announcement of a published CLI release (cli#883), through
 * Cloudflare Email Sending's REST API. release-mail.yml runs it once the release is live.
 *
 *   deno run --allow-env --allow-net=api.github.com,api.cloudflare.com --allow-write \
 *     scripts/release/announce.ts <tag> [--dry-run] [--marker <file>]
 *
 * It never fails the release, so it always exits 0. Missing configuration is a notice and a skip;
 * a send Cloudflare refuses (a non-2xx answer, or a 2xx saying `success: false`) is a warning.
 * Only an accepted send writes `sent=true` to GITHUB_OUTPUT and the `--marker` file, which the
 * workflow caches so the same tag is never announced twice. Anything else writes `sent=false`.
 *
 * `--dry-run` prints the subject, the text and the HTML instead of sending; it needs no secret.
 *
 * The token, the account ID, the recipient list and each recipient in it are replaced by `***` in
 * every line printed or written: a Cloudflare error, or a failed request's URL, can echo them, and
 * the runner masks a secret whole, never a single address split out of one.
 */

import { renderMail, SENDER } from "./announce-mail.ts";

type Io = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  print: (line: string) => void;
};
type Outcome = "sent" | "skipped" | "refused" | "dry-run";

const CONFIG = [
  "RELEASE_MAIL_CLOUDFLARE_TOKEN",
  "RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID",
  "RELEASE_MAIL_RECIPIENTS",
] as const;
const TAG = /^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const REPO = /^[\w.-]+\/[\w.-]+$/;

/** A failure to say as a warning: the send did not happen, and the release is untouched. */
class Refused extends Error {}

function recipientsOf(list: string): string[] {
  return [...new Set(list.split(/[\s,;]+/).filter(Boolean))];
}

/** Every value the run must never print, longest first so a list goes before its members. */
function secretsOf(io: Io): string[] {
  const values = [...CONFIG.map((k) => io.env(k) ?? ""), io.env("GH_TOKEN") ?? ""];
  values.push(...recipientsOf(io.env("RELEASE_MAIL_RECIPIENTS") ?? ""));
  return values.filter((v) => v.trim() !== "").sort((a, b) => b.length - a.length);
}

function redactor(secrets: string[]): (s: string) => string {
  const quoted = secrets.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = quoted.length ? new RegExp(quoted.join("|"), "gi") : null;
  return (s) => pattern ? s.replace(pattern, "***") : s;
}

/** A workflow command's message: `%`, CR and LF are its own syntax. */
const command = (kind: string, msg: string) =>
  `::${kind}::${msg.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`;

async function append(path: string | undefined, text: string): Promise<void> {
  if (path) await Deno.writeTextFile(path, text, { append: true });
}

/** A response's JSON, or why it has none: the reason goes into the warning, never away. */
type Answer = { body?: unknown; prerelease?: unknown; success?: unknown; errors?: unknown } | null;

async function readJson(res: Response): Promise<{ value: Answer; why: string }> {
  try {
    return { value: await res.json(), why: "" };
  } catch (e) {
    return { value: null, why: `, its body is not JSON: ${String(e)}` };
  }
}

/** The tag's release from GitHub: its notes and whether it is a prerelease. */
async function fetchRelease(io: Io, repo: string, tag: string) {
  const token = io.env("GH_TOKEN");
  const res = await io.fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "specnaut-release-mail",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  const { value: body, why } = await readJson(res);
  if (!res.ok || typeof body?.body !== "string") {
    throw new Refused(`GitHub returned no notes for ${tag} (HTTP ${res.status}${why})`);
  }
  return { notes: body.body as string, prerelease: body.prerelease === true };
}

/** One POST to Cloudflare; anything but a 2xx saying `success: true` is refused. */
async function send(io: Io, mail: ReturnType<typeof renderMail>, to: string[]): Promise<void> {
  const account = encodeURIComponent(io.env("RELEASE_MAIL_CLOUDFLARE_ACCOUNT_ID")!);
  const res = await io.fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/email/sending/send`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${io.env("RELEASE_MAIL_CLOUDFLARE_TOKEN")}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from: SENDER, to, ...mail }),
    },
  );
  const { value: answer, why } = await readJson(res);
  if (res.ok && answer?.success === true) return;
  const errors = Array.isArray(answer?.errors)
    ? answer.errors.map((e: { code?: unknown; message?: unknown }) => `${e.code} ${e.message}`)
    : [];
  throw new Refused(`Cloudflare refused the send (HTTP ${res.status}${why}) ${errors.join("; ")}`);
}

type Args = { tag: string; dryRun: boolean; marker?: string };

export function parseArgs(args: string[]): Args {
  const parsed: Args = { tag: "", dryRun: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dry-run") parsed.dryRun = true;
    else if (args[i] === "--marker") parsed.marker = args[++i];
    else parsed.tag = args[i];
  }
  return parsed;
}

type Report = (kind: "notice" | "warning", message: string) => Promise<void>;

async function run(args: Args, io: Io, say: (l: string) => void, report: Report): Promise<Outcome> {
  const { tag, dryRun, marker } = args;
  const repo = io.env("GITHUB_REPOSITORY") || "specnaut/specnaut-cli";
  if (!TAG.test(tag) || !REPO.test(repo)) throw new Refused(`'${tag}' in '${repo}' is no release`);
  const missing = CONFIG.filter((k) => !io.env(k)?.trim());
  if (!dryRun && missing.length) {
    await report("notice", `release mail skipped: ${missing.join(", ")} not set`);
    return "skipped";
  }
  const url = `https://github.com/${repo}/releases/tag/${tag}`;
  const mail = renderMail({ tag, url, ...(await fetchRelease(io, repo, tag)) });
  if (dryRun) {
    say(`Subject: ${mail.subject}\n\n${mail.text}\n----- HTML -----\n${mail.html}`);
    return "dry-run";
  }
  const to = recipientsOf(io.env("RELEASE_MAIL_RECIPIENTS")!);
  await send(io, mail, to);
  if (marker) {
    // Sent is sent: a marker that cannot be written costs only the once-per-run guard.
    try {
      await Deno.writeTextFile(marker, `${tag}\n`);
    } catch (e) {
      await report("warning", `release mail for ${tag} sent, marker not written: ${String(e)}`);
    }
  }
  const n = `${to.length} recipient${to.length === 1 ? "" : "s"}`;
  await report("notice", `release mail for ${tag} sent to ${n}`);
  return "sent";
}

/** The whole run; it never throws, and every line it prints or writes is redacted. */
export async function announce(args: string[], io: Io): Promise<Outcome> {
  const redact = redactor(secretsOf(io));
  const say = (line: string) => io.print(redact(line));
  const write = (name: string, text: string) =>
    append(io.env(name), redact(text))
      .catch((e) => say(command("warning", `could not write ${name}: ${e}`)));
  const report: Report = async (kind, message) => {
    say(command(kind, message));
    await write("GITHUB_STEP_SUMMARY", `${message}\n`);
  };
  let outcome: Outcome;
  try {
    outcome = await run(parseArgs(args), io, say, report);
  } catch (e) {
    const why = e instanceof Refused ? e.message : `the request failed: ${String(e)}`;
    await report("warning", `release mail not sent: ${why}`);
    outcome = "refused";
  }
  await write("GITHUB_OUTPUT", `sent=${outcome === "sent"}\n`);
  return outcome;
}

if (import.meta.main) {
  await announce(Deno.args, {
    env: (name) => Deno.env.get(name),
    fetch,
    print: (line) => console.log(line),
  });
  Deno.exit(0);
}
