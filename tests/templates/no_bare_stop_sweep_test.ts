import { assert, assertEquals } from "@std/assert";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import type { CoreEntry } from "../../src/domain/core_bundle.ts";

/**
 * cli#868 — a check that blocks tells the agent how to repair and continue; no stop waits for a
 * person (epic cli#858). The children rewrote the stops they owned; this sweep reads every bundled
 * skill document, so a stop an edit puts back tomorrow is caught the day it lands, wherever it is.
 *
 * A sentence that says stop, halt, "ask the user" or "and wait" passes only if it carries its own
 * repair (what is run again, or how the run goes on), if it states the stop only to refuse it, or
 * if it is one of the fenced stops below — named in it or in the sentence before it, in the same
 * paragraph, list item or table row. A repair one sentence away does not count: a row that maps
 * one case to a repair and the next to a bare stop must not pass on its neighbour. Code blocks are
 * commands, not instructions, and are not read.
 */

/** The documents an agent follows: skill entry points, their phases and their beside-docs. */
const SKILL_DOCS = new Set(["skill", "phase", "backlog-skill", "backlog-doc"]);

const STOP = /\b(stop|stops|halt|halts)\b|\bask the user\b|\band wait\b/i;

/** What a repair reads like: something run again, or the run going on without it. */
const REPAIR = /repair|\bagain\b|once more|\bretr(y|ied)\b|\bgoes on\b|\bgo on\b|\bcontinue/i;

/** A repair word the sentence refuses ("never retry silently") is no repair. */
const NO_REPAIR = /\b(never|not|no|nothing)\s+(\w+\s+)?(retr\w*|repair\w*|continu\w*|again)/g;

/** A stop named only to say it does not happen. */
const NEGATED = [
  "no stop",
  "never a stop",
  "not a stop",
  "never stops",
  "stops nothing",
  "nothing stops",
  "reason to stop",
  "do not stop",
  "does not stop",
  "do not ask the user",
];

/**
 * The stops that stay, each keyed by a phrase of the sentence that states it (never a line number:
 * the files move). Keep this list short: a new entry is a stop someone must justify here.
 */
const FENCED: ReadonlyArray<readonly [phrase: string, why: string]> = [
  ["merge: manual", "the review verdict as the merge request — the project opted in"],
  ["under `manual`", "the one question `merge: manual` asks before landing"],
  ["stop before merging", "the per-run instruction that selects `manual`"],
  ["whether anything stops here", "a pointer to the one home of the stop rule (auto-chain.md)"],
  ["says whether anything after it stops", "the same pointer, from the plan report"],
  ["the one step you cannot take back", "publishing a release is irreversible and public"],
  ["wait before publishing", "the release body is seen before the irreversible publish"],
  [
    "a quota hold",
    "the harness refused the next phase: routing around it is what the hold forbids",
  ],
  [
    "say what is uncommitted and stop",
    "a release tags what is committed; the agent never commits for it",
  ],
  ["or stop after 20 turns", "a harness feature's own condition, quoted as an example"],
  ["`stop`/`off`", "a harness command's aliases, not an instruction"],
];

const lower = (s: string) => s.toLowerCase();

/** The paragraphs, list items and table rows of a Markdown document, each as its sentences. */
function blocks(content: string): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  let fenced = false;
  const flush = () => {
    const text = current.join(" ").replace(/\s+/g, " ").trim();
    if (text) out.push(text.split(/(?<=[.!?])\s+(?=[A-Z*`"(_|])/));
    current = [];
  };
  for (const line of content.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      flush();
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const opens = /^\s*$|^\s*\||^\s*#|^\s*([-*]|\d+\.)\s/.test(line);
    if (opens) flush();
    current.push(line);
    if (/^\s*\|/.test(line)) flush();
  }
  flush();
  return out;
}

/** The sentences of one document that state a stop with nothing beside it to get past it. */
function bareStops(content: string): string[] {
  const hits: string[] = [];
  for (const sentences of blocks(content)) {
    sentences.forEach((sentence, i) => {
      if (!STOP.test(sentence)) return;
      const own = lower(sentence);
      if (NEGATED.some((n) => own.includes(n))) return;
      if (REPAIR.test(own.replace(NO_REPAIR, ""))) return;
      const context = lower(sentences.slice(Math.max(0, i - 1), i + 1).join(" "));
      if (FENCED.some(([phrase]) => context.includes(lower(phrase)))) return;
      hits.push(sentence);
    });
  }
  return hits;
}

const docs = (): CoreEntry[] => CORE_BUNDLE.filter((e) => SKILL_DOCS.has(e.category));
const where = (e: CoreEntry) => `${e.name}/${e.suffix ?? "SKILL.md"}`;

Deno.test("no bundled skill document states a stop with no repair beside it (cli#868)", () => {
  const hits: string[] = [];
  for (const entry of docs()) {
    for (const sentence of bareStops(entry.content)) hits.push(`${where(entry)}: ${sentence}`);
  }
  assertEquals(hits, []);
});

Deno.test("every fenced stop is still in a bundled document — no dead allow-list entry", () => {
  const text = lower(docs().map((e) => e.content.replace(/\s+/g, " ")).join("\n"));
  for (const [phrase, why] of FENCED) {
    assert(text.includes(lower(phrase)), `fenced "${phrase}" (${why}) is in no document`);
  }
});

Deno.test("the sweep flags a bare stop and passes a repaired, a refused or a fenced one", () => {
  assertEquals(bareStops("An exit it does not list is a finding: quote it and stop."), [
    "An exit it does not list is a finding: quote it and stop.",
  ]);
  assertEquals(bareStops("| 4 | the tree is dirty | commit, or stop whoever holds it |").length, 1);
  assertEquals(bareStops("Escalate. Then STOP and ask the user how to proceed."), [
    "Then STOP and ask the user how to proceed.",
  ]);
  assertEquals(
    bareStops("A hard failure: stop, ask how to proceed; never retry silently.").length,
    1,
  );
  assertEquals(bareStops("Apply its repair and run it again; a second failure stops."), []);
  assertEquals(bareStops("The end of `plan` is a report, never a stop."), []);
  assertEquals(bareStops("Under `merge: manual` a no stops on the branch."), []);
  assertEquals(bareStops("```\ngit stop\n```"), []);
});
