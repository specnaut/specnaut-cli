import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import type { CoreEntry } from "../../src/domain/core_bundle.ts";
import { skillDocName } from "../../src/domain/core_bundle.ts";

/** Lookups shared by the tests that lock the chain's rules in the `/task` docs. */

/** A pipeline phase doc — `/task`'s since cli#683. */
export function phase(name: string): CoreEntry {
  const e = CORE_BUNDLE.find((x) =>
    x.category === "phase" && x.name === "task" && skillDocName(x) === name
  );
  if (!e) throw new Error(`missing phase entry: ${name}`);
  return e;
}

/** A document's text with every whitespace run folded to one space, so a lock pins the words of a
 * rule and not where a line happened to wrap. */
export const flat = (text: string) => text.replace(/\s+/g, " ");

/** `text` from `marker` to the next `stop`: the passage a lock reads, so a check that a rule is
 * absent looks where the rule would be written, not at one phrase of it anywhere in the doc. */
export function between(text: string, marker: string, stop: string): string {
  const start = text.indexOf(marker);
  if (start < 0) throw new Error(`lost: ${marker}`);
  const end = text.indexOf(stop, start + marker.length);
  if (end < 0) throw new Error(`nothing after ${marker} ends at ${stop}`);
  return text.slice(start, end);
}

/**
 * A stop, or a question put to the user, in any wording: the one lexicon every absence check that
 * guards "the chain does not stop here" reads a passage with. A rule's own wording that only
 * looks like one ("nothing is asked", "the asked work") is named by the caller as an exemption
 * and cut before the match, so the exemption is visible beside the check that needs it.
 */
const STOP_OR_ASK = /\b(stop|halt|wait|pause|confirm|approv)|\?|\bask/i;

/** Whether `text`, the `exempt` phrases cut out, stops or asks the user anything. */
export function stopsOrAsks(text: string, ...exempt: string[]): boolean {
  return STOP_OR_ASK.test(exempt.reduce((rest, e) => rest.replaceAll(e, " "), text));
}

export function rootAgents(): CoreEntry {
  const e = CORE_BUNDLE.find(
    (x) => x.category === "project-root" && x.suffix === "AGENTS.md",
  );
  if (!e) throw new Error("missing root AGENTS.md entry");
  return e;
}
