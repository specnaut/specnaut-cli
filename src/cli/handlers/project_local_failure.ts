// What `spec` explains in one line and exit 1 on: a failure found on this
// machine, before any request, whose message is the whole explanation.

import { ProjectConfigUnreadable } from "../../infrastructure/fs_backlog_config_store.ts";
import { InvalidApiUrl } from "../../domain/project/project_config.ts";
import { CredentialRefused } from "../../domain/project/credential_check.ts";

/** The link file cannot be read, its api_url is not plain, or the text holds a credential. */
export function isLocalFailure(e: unknown): e is Error {
  return e instanceof ProjectConfigUnreadable || e instanceof InvalidApiUrl ||
    e instanceof CredentialRefused;
}
