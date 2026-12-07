import { assertEquals } from "@std/assert";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";

/**
 * cli#869 — the end of `plan` is a report, never a stop. The guards that pin the new contract read
 * three files, and a fourth (`.specnaut/workflow.yml`'s comment) kept the old one. This sweep reads
 * every bundled template entry, so a surface added tomorrow is covered the day it is added.
 *
 * Each text is read as prose: a comment marker opening a line (`#`, `//`) is dropped and every
 * whitespace run folded, so a phrase a YAML or shell comment wrapped over two lines still matches.
 */
const STALE = [
  "stop 1",
  "mandatory stop",
  "approve the plan",
  "stops at most once",
  "stopped on a question",
];

const prose = (text: string) =>
  text.replace(/^[ \t]*(#|\/\/)[ \t]?/gm, "").replace(/\s+/g, " ").toLowerCase();

Deno.test("no bundled template still states a stop at the end of plan", () => {
  const hits: string[] = [];
  for (const entry of CORE_BUNDLE) {
    const text = prose(entry.content);
    for (const phrase of STALE) {
      if (text.includes(phrase)) {
        hits.push(`${entry.category}/${entry.name}/${entry.suffix}: "${phrase}"`);
      }
    }
  }
  assertEquals(hits, []);
});
