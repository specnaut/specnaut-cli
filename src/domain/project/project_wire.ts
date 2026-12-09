// What every Specnaut Project HTTP client reads off a response, in one place: which statuses
// mean "unavailable" or "redirected", what counts as a JSON object body, and how a
// server value is made safe to use. No client imports another for these.
//
// The redirect rule (cli#736): no Specnaut Project request follows a redirect. Each one carries
// a token, and many a body, and `api_url` is the only host anyone vetted; a 307 would
// re-send that body elsewhere. The API contract has no redirects, and the project
// scripts ask curl for none. In these clients a 3xx therefore reads as its own
// failure, never as an outage: retrying changes nothing.
//
// What the environment asks of every request (cli#882) is here too: the acting agent's seat on a
// write, and a bound on each request for a best-effort caller. request.sh holds the same two
// rules; the domain reads no `Deno.env` itself (cli#695), so the lookup is handed in (envFetch).

type FetchFn = typeof fetch;

/** The one wording for that failure, wherever it surfaces. */
export const REDIRECT_REFUSED =
  "Specnaut Project redirected the request, and the CLI follows no redirect: check the API URL";

/** Send a Specnaut Project request: the one place a client reaches `fetch`, so none can follow a redirect. */
export function projectFetch(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  return fetchFn(url, { ...init, redirect: "manual" });
}

/** Specnaut Project answered with a redirect, which no client follows. */
export function isRedirectStatus(status: number): boolean {
  return status >= 300 && status < 400;
}

/** Specnaut Project could not be reached (0) or failed itself (5xx): the one rule for "retrying may help". */
export function isUnavailableStatus(status: number): boolean {
  return status === 0 || status >= 500;
}

/** A JSON value when it is an object, else null: the one rule every client's body reading uses. */
export function jsonObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/**
 * The body as an object; a body that is anything else (no JSON, `null`, an array, a
 * primitive) reads as `{}`. A connection dropped mid-body rejects: an outage is not
 * an empty answer.
 */
export async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return jsonObject(JSON.parse(text)) ?? {};
  } catch (e) {
    if (e instanceof SyntaxError) return {};
    throw e;
  }
}

/** A string field of a body, safe to print, or null. */
export function strField(json: Record<string, unknown>, key: string): string | null {
  const v = json[key];
  return typeof v === "string" ? cleanText(v) : null;
}

/** Coerce a server value to a string with control / non-printable characters
 *  stripped, C1 included, so hostile or misconfigured API output can't inject
 *  terminal escape sequences (ANSI / OSC) when the CLI prints org names, board
 *  column names, task titles or an error (#398 hardening). */
export function cleanText(v: unknown): string {
  // deno-lint-ignore no-control-regex
  return String(v ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, "");
}

/** Clamp a (possibly NaN) number into [lo, hi], falling back to lo. */
export function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/**
 * A seat, as the Specnaut Project API takes it: lowercase words of letters and digits joined by `-`, a
 * letter first, 40 characters at most. request.sh spells it too
 * (tests/domain/project_env_fetch_test.ts keeps the two equal).
 */
export const SEAT = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export function isSeat(value: string): boolean {
  return value.length <= 40 && SEAT.test(value);
}

/** The bound on one request under SPECNAUT_REQUEST_ONCE=1, as request.sh's curl has it. */
export const ONCE_TIMEOUT_MS = 5000;

const WRITES = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * `fetchFn`, sending `X-Specnaut-Agent: <SPECNAUT_AGENT>` on an authenticated write, and, under
 * `SPECNAUT_REQUEST_ONCE=1`, aborting any request after `timeoutMs`. A SPECNAUT_AGENT that is no
 * seat is left off, said once through `warn`: attribution never fails the write it rides on.
 */
export function envFetch(
  fetchFn: FetchFn,
  env: (key: string) => string | undefined,
  warn: (message: string) => void,
  timeoutMs = ONCE_TIMEOUT_MS,
): FetchFn {
  let agent = env("SPECNAUT_AGENT") || null;
  if (agent !== null && !isSeat(agent)) {
    warn("SPECNAUT_AGENT is not a seat; it is left off.");
    agent = null;
  }
  const once = env("SPECNAUT_REQUEST_ONCE") === "1";
  if (agent === null && !once) return fetchFn;
  return ((input: string | URL | Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    const method = (init.method ?? "GET").toUpperCase();
    if (agent && WRITES.has(method) && headers.has("Authorization")) {
      headers.set("X-Specnaut-Agent", agent);
    }
    if (!once) return fetchFn(input, { ...init, headers });
    return bounded(fetchFn, input, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
  }) as FetchFn;
}

/**
 * A request whose answer, body included, is read within its signal's bound. A bound reached is a
 * TypeError, as a lost connection is: to every client, Specnaut Project could not be reached.
 */
async function bounded(fetchFn: FetchFn, input: string | URL | Request, init: RequestInit) {
  try {
    const res = await fetchFn(input, init);
    const body = await res.arrayBuffer(); // A 204 or a 3xx has none, and must be given none.
    return new Response(body.byteLength ? body : null, {
      status: res.status,
      headers: res.headers,
    });
  } catch (e) {
    if (e instanceof DOMException) throw new TypeError(`Specnaut Project did not answer in time`);
    throw e;
  }
}
