import {
  DEFAULT_PROJECT_API_URL,
  normalizeApiUrl,
} from "../../src/domain/project/project_config.ts";

/**
 * cli#872 — which Specnaut Project the end-to-end run of `backlog.md`'s Specnaut Project rows may talk to.
 *
 * The run writes: it creates a project and tasks. So it never starts by accident and never
 * reaches production:
 *   - it runs only through `deno task test:project-e2e`, which sets `SPECNAUT_PROJECT_E2E=1`. A
 *     shell that holds the two variables below for other work does not turn `deno task test`
 *     into a run against that instance;
 *   - `SPECNAUT_PROJECT_API_URL` is the API base, the variable `specnaut project token` already reads
 *     to release `SPECNAUT_PROJECT_TOKEN` to a deployment other than production. No default: an
 *     unset address is a skip, never the CLI's default, which is production;
 *   - the address is held to the CLI's own grammar (`normalizeApiUrl`, the one `request.sh`
 *     applies), and the run is handed its normalised form: curl, which is not the parser `URL`
 *     is, gets the very string checked, so `https://x\@<host>` cannot pass as host `x` and reach
 *     `<host>`. That grammar also keeps plain http to a loopback host: the token would cross the
 *     network in clear. The production API is then refused by its host.
 * No message here echoes the address: a run's output is recorded on a public issue.
 */

export const API_VAR = "SPECNAUT_PROJECT_API_URL";
export const TOKEN_VAR = "SPECNAUT_PROJECT_TOKEN";
export const OPT_IN_VAR = "SPECNAUT_PROJECT_E2E";

const PRODUCTION_HOST = new URL(DEFAULT_PROJECT_API_URL).hostname;

/** `apiUrl` is always `normalizeApiUrl`'s output: the one string every curl call gets. */
export type Target = { apiUrl: string; token: string };
export type Gate = { run: Target } | { skip: string } | { refuse: string };

/** What the run may do, from the environment `env` reads. */
export function gate(env: (key: string) => string | undefined): Gate {
  if (env(OPT_IN_VAR) !== "1") {
    return { skip: "project e2e skipped: it runs only through `deno task test:project-e2e`" };
  }
  const [raw, token] = [API_VAR, TOKEN_VAR].map((k) => env(k)?.trim() ?? "");
  const missing = [[API_VAR, raw], [TOKEN_VAR, token]].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) return { skip: `project e2e skipped: not set: ${missing.join(", ")}` };
  return target(raw, token);
}

/** The run's target, or why `raw` is refused, in words that never hold it. */
function target(raw: string, token: string): Gate {
  const apiUrl = normalizeApiUrl(raw);
  if (apiUrl === null) {
    return {
      refuse: `project e2e refused: ${API_VAR} is not an API base the CLI accepts ` +
        "(https, or plain http to a loopback host)",
    };
  }
  if (new URL(apiUrl).hostname === PRODUCTION_HOST) {
    return { refuse: `project e2e refused: ${API_VAR} names the production API` };
  }
  return { run: { apiUrl, token } };
}
