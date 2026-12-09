// The fetch every `specnaut project` command builds its client on: the process environment's
// SPECNAUT_AGENT and SPECNAUT_REQUEST_ONCE applied (domain/project/project_wire.ts), read here once.

import { yellow } from "@std/fmt/colors";
import { envFetch } from "../../domain/project/project_wire.ts";

export function envProjectFetch(): typeof fetch {
  return envFetch(fetch, (k) => Deno.env.get(k), (m) => console.error(yellow(`warning: ${m}`)));
}
