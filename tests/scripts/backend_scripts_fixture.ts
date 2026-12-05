import { fromFileUrl } from "@std/path";

const SCRIPTS = "../../templates/core/skills/task/scripts";

/** The path of a bundled backlog script, relative to the scripts directory. */
export function scriptSource(rel: string): string {
  return fromFileUrl(new URL(`${SCRIPTS}/${rel}`, import.meta.url));
}
