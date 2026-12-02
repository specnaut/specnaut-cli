import { assert } from "@std/assert";
import { flat, phase } from "./task_docs.ts";

/** The `instructions` row of `phases/script-gate.md`'s class table, as the bundle ships it. */
export function instructionsRow(): string {
  const row = phase("script-gate").content.split("\n").find((l) =>
    l.startsWith("| `instructions` |")
  );
  assert(row !== undefined, "script-gate.md has no `instructions` row");
  return flat(row);
}

/** The row's stated limits: what follows `Not read:`, up to the cell's end. */
export function notRead(): string {
  const row = instructionsRow();
  const start = row.indexOf("Not read: ");
  assert(start >= 0, "the `instructions` row states no limit");
  return row.slice(start, row.indexOf(" | ", start));
}

/** The phrases of `phrases` that `text` does not hold. */
export const missing = (text: string, phrases: readonly string[]): string[] =>
  phrases.filter((phrase) => !text.includes(phrase));
