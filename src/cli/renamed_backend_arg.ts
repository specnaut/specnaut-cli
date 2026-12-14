import { OLD_BACKEND, renamedFlagRefusal } from "../domain/backend_rename.ts";
import type { Intent } from "./intent.ts";

/**
 * The refusal of a backend flag given the pre-rename value (`--backlog cloud`,
 * `--spec-backend cloud`), or null for any other value: every parser that reads
 * one of those flags asks here first, before it validates the value.
 */
export function renamedBackendArg(
  raw: string | null,
  flag: "--backlog" | "--spec-backend",
): Intent | null {
  return raw === OLD_BACKEND ? { kind: "renamed", message: renamedFlagRefusal(flag) } : null;
}
