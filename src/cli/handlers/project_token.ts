// The `specnaut project` commands' bearer token, with the reason said when there is
// none. A logged-out user is told to log in; an unavailable Specnaut Project is not, because
// their login is fine and is kept.

import { dim, red } from "@std/fmt/colors";
import { accessToken } from "../../domain/project/auth_flow.ts";
import {
  isRedirected,
  isUnavailable,
  ProjectApiError,
  type ProjectClient,
} from "../../domain/project/project_client.ts";
import { REDIRECT_REFUSED } from "../../domain/project/project_wire.ts";
import { hasControl } from "../../domain/terminal_text.ts";
import type { CredentialStore } from "../../domain/project/credentials.ts";

/** What went wrong with a Specnaut Project request, in the CLI's own words (§ I). */
export function projectFailure(e: ProjectApiError): string {
  if (isRedirected(e)) return REDIRECT_REFUSED;
  return `Specnaut Project ${
    isUnavailable(e) ? "cannot be reached" : "answered unexpectedly"
  }; retry`;
}

/** Print a token for a script to read, once it is well formed. The exit code. */
export function printToken(token: string, fix = "run `specnaut project login`"): number {
  if (hasControl(token)) {
    console.error(red(`error: the token is not usable; ${fix}.`));
    return 1;
  }
  console.log(token);
  return 0;
}

/**
 * A token for `apiUrl`, or null once the reason has been printed. Never prints the
 * token. `loginHint` is what a logged-out user is told to do: only `project token`
 * reads SPECNAUT_PROJECT_TOKEN, so only it may offer that.
 */
export async function requireProjectToken(
  apiUrl: string,
  client: ProjectClient,
  store: CredentialStore,
  loginHint = "run `specnaut project login`.",
): Promise<string | null> {
  try {
    const token = await accessToken({ apiUrl, client, store, now: () => Date.now() });
    if (token) return token;
    console.error(red("error: not authenticated with Specnaut Project."));
    console.error(dim(`  ${loginHint}`));
  } catch (e) {
    if (!(e instanceof ProjectApiError)) throw e;
    console.error(red(`error: ${projectFailure(e)}. Your login is kept.`));
  }
  return null;
}
