// `specnaut project login`'s device handshake, with the reason said when it ends
// without a login. A dropped connection or a refused redirect is a message, not a
// stack.

import { red } from "@std/fmt/colors";
import { login, type LoginDeps } from "../../domain/project/auth_flow.ts";
import { ProjectApiError } from "../../domain/project/project_client.ts";
import { projectFailure } from "./project_token.ts";

const RETRY = "Run `specnaut project login` to try again.";

/** True once credentials are stored; otherwise the reason has been printed. */
export async function deviceLogin(deps: LoginDeps): Promise<boolean> {
  try {
    const result = await login(deps);
    if (result.ok) return true;
    const reason = {
      denied: "authorization was denied.",
      expired: "the code expired before approval.",
      timeout: "timed out waiting for approval.",
      invalid: "the authorization request was invalid.",
    }[result.reason];
    console.error(red(`error: ${reason} ${RETRY}`));
  } catch (e) {
    if (!(e instanceof ProjectApiError)) throw e;
    console.error(red(`error: ${projectFailure(e)}. ${RETRY}`));
  }
  return false;
}
