// The headless token (`SPECNAUT_PROJECT_TOKEN`, or one of its earlier names): where
// it may go, and what a refusal does. Unlike a stored credential it is bound to no
// deployment, so it goes only to the canonical endpoint or to the origin the
// environment itself names in `SPECNAUT_PROJECT_API_URL`: never to one a repository
// picked, through `api_url` or a command line it runs.
//
// One refusal policy for every caller (cli#736): say so on stderr, then use the
// user's own login for that deployment. A stored login is keyed by its URL, so it
// reaches nothing a refused token could not; no login there ends as "not
// authenticated". The token itself is sent nowhere either way.

import { DEFAULT_PROJECT_API_URL, normalizeApiUrl } from "./project_config.ts";

/**
 * The names the token went by before: `SPECNAUT_CLOUD_TOKEN` until the backend
 * became Specnaut Project, `SPECFLOW_CLOUD_TOKEN` before the Specnaut rebrand. Read
 * after the current name, so a CI set up before the rename is not logged out.
 */
const LEGACY_TOKEN_VARS = ["SPECNAUT_CLOUD_TOKEN", "SPECFLOW_CLOUD_TOKEN"];

/** `SPECNAUT_PROJECT_API_URL`'s name before the rename; read after it, for the same reason. */
const LEGACY_API_URL_VAR = "SPECNAUT_CLOUD_API_URL";

function firstSet(env: (key: string) => string | undefined, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = env(k);
    if (v !== undefined) return v;
  }
  return undefined;
}

/** A headless token handed over for a deployment, or the origin it was refused for. */
export type HeadlessToken = { token: string } | { refused: string } | null;

/** The headless token for `apiUrl`, or `null` when the environment sets none. */
export function headlessToken(
  apiUrl: string,
  env: (key: string) => string | undefined,
): HeadlessToken {
  const token = firstSet(env, ["SPECNAUT_PROJECT_TOKEN", ...LEGACY_TOKEN_VARS])?.trim();
  if (!token) return null;
  const origin = originOf(apiUrl);
  const named = firstSet(env, ["SPECNAUT_PROJECT_API_URL", LEGACY_API_URL_VAR]) ?? "";
  const allowed = [DEFAULT_PROJECT_API_URL, named].map(originOf);
  return origin && allowed.includes(origin) ? { token } : { refused: origin ?? apiUrl };
}

/** Why a headless token was not sent, for the caller to print. */
export function headlessRefusal(origin: string): string {
  return `SPECNAUT_PROJECT_TOKEN is not sent to ${origin}: a headless token goes only to ` +
    `${DEFAULT_PROJECT_API_URL}, or to the origin SPECNAUT_PROJECT_API_URL names.`;
}

function originOf(url: string): string | null {
  const u = normalizeApiUrl(url);
  return u ? new URL(u).origin : null;
}
