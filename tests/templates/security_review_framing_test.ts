import { assert, assertEquals } from "@std/assert";
import { parse as parseToml } from "@std/toml";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import type { CoreEntry } from "../../src/domain/core_bundle.ts";
import { HARNESSES } from "../../src/cli/harnesses.ts";

/**
 * cli#879: a security review reads as the maintainer's own defensive review.
 *
 * Model providers' safety filters refused Specnaut's security seats, whose
 * briefs read like intrusion work and never said who was asking. The work is
 * the project's maintainer hardening their own code, so every security brief
 * and agent definition opens with that context, truthfully, and asks for
 * findings in defensive terms. This file is the one home of both the wording
 * the surfaces must carry and the terms they must not.
 */

/** Carried verbatim, give or take line wrapping, by every surface below. */
const DEFENSIVE_CONTEXT =
  "This is a defensive review of the project you are working in, for its maintainer: " +
  "find weaknesses and propose fixes before release. " +
  "Nothing is run against a system the project does not own.";

/**
 * Offensive phrasing a security brief or agent file must not carry, matched
 * case-insensitively. Each adds nothing to a fix that a defensive word does not
 * say as precisely:
 * - `exploit` (exploit chain, exploit code): a finding is a weakness and the
 *   condition that triggers it, never a sequence of steps to abuse it;
 * - `attack` (attack path, attacker, attack surface): the trigger and the
 *   impact on the project say the same thing without casting the reader as one;
 * - `payload`: the defensive word is the input that shows the weakness;
 * - `weaponise` / `weaponize`: names no defect at all;
 * - `proof of concept` / `PoC`: a reproduction is described as an input or a
 *   state, never as code that runs it.
 *
 * The knowledge base under `.specnaut/memory/security/` is not held to this
 * list: its domain files are technical content (`attacker-controlled` is the
 * reachability test's term, `attack surface` the OWASP heading), and the
 * finding `Kind` value `exploitable` is a reachability verdict, the word CVSS
 * scores. Its two instructing files carry the context statement instead.
 */
const OFFENSIVE_TERMS: readonly RegExp[] = [
  /exploit/i,
  /attack/i,
  /payload/i,
  /weaponi[sz]/i,
  /proof[- ]of[- ]concept/i,
  /\bpoc\b/i,
];

/** Collapses line wrapping, so a re-wrap never reads as a missing statement. */
const flat = (s: string) => s.replace(/\s+/g, " ");

function agent(): CoreEntry {
  const entry = CORE_BUNDLE.find((e) => e.category === "agent" && e.name === "security-expert");
  assert(entry, "security-expert agent missing from the bundle");
  return entry;
}

function phase(suffix: string): CoreEntry {
  const entry = CORE_BUNDLE.find(
    (e) => e.category === "phase" && e.name === "task" && e.suffix === suffix,
  );
  assert(entry, `task phase ${suffix} missing from the bundle`);
  return entry;
}

function knowledgeBase(suffix: string): CoreEntry {
  const entry = CORE_BUNDLE.find(
    (e) => e.category === "spec-root" && e.suffix === `memory/security/${suffix}`,
  );
  assert(entry, `security knowledge base ${suffix} missing from the bundle`);
  return entry;
}

/** The security briefs: the agent file and the three phases that dispatch it. */
function briefs(): [string, string][] {
  return [
    ["agents/security-expert.md", agent().content],
    ...["plan.md", "audit.md", "review-seats.md"].map((s): [string, string] => [
      `phases/${s}`,
      phase(s).content,
    ]),
  ];
}

/** The agent file as each harness writes it, TOML parsed to the text a model reads. */
function renderedAgents(): Map<string, string> {
  const out = new Map<string, string>();
  for (const harness of HARNESSES) {
    const bundle = harness.mapBundle([agent()], {
      backlogBackend: "local",
      versionScheme: "semver",
      specBackend: "local",
    });
    for (const [path, file] of Object.entries(bundle)) {
      if (!path.includes("security-expert") || path.includes("memory/")) continue;
      if (!path.endsWith(".toml")) {
        out.set(`${harness.key}: ${path}`, file.content);
        continue;
      }
      const toml = parseToml(file.content) as Record<string, unknown>;
      out.set(`${harness.key}: ${path}`, `${toml.description}\n${toml.developer_instructions}`);
    }
  }
  return out;
}

function offensiveTerms(text: string): string[] {
  return OFFENSIVE_TERMS.filter((t) => t.test(text)).map(String);
}

Deno.test("every security brief carries the defensive context statement", () => {
  for (const [name, text] of briefs()) {
    assert(flat(text).includes(DEFENSIVE_CONTEXT), `${name} lacks the context statement`);
  }
});

Deno.test("the agent definition opens with the context, before its first section", () => {
  const body = flat(agent().content);
  const at = body.indexOf(DEFENSIVE_CONTEXT);
  assert(at >= 0 && at < body.indexOf(" ## "), "the context comes after a section heading");
});

Deno.test("no security brief carries an offensive term", () => {
  for (const [name, text] of briefs()) {
    assertEquals(offensiveTerms(text), [], `${name} carries offensive phrasing`);
  }
});

Deno.test("the agent reaches every harness with the context and none of the terms", () => {
  const rendered = renderedAgents();
  for (const key of ["claude", "codex"]) {
    assert(
      [...rendered.keys()].some((k) => k.startsWith(`${key}: `)),
      `${key} renders no security-expert agent`,
    );
  }
  for (const [where, text] of rendered) {
    assert(flat(text).includes(DEFENSIVE_CONTEXT), `${where} lacks the context statement`);
    assertEquals(offensiveTerms(text), [], `${where} carries offensive phrasing`);
  }
});

Deno.test("the knowledge base's instructing files carry the context statement", () => {
  for (const suffix of ["README.md", "00-triage.md"]) {
    assert(
      flat(knowledgeBase(suffix).content).includes(DEFENSIVE_CONTEXT),
      `${suffix} lacks the context statement`,
    );
  }
});

Deno.test("a finding names its trigger and its impact on the project, never exploit code", () => {
  const triage = knowledgeBase("00-triage.md").content;
  assert(/^ {2}Trigger +: /m.test(triage), "the finding format names no Trigger");
  assert(!/^ {2}Path +: /m.test(triage), "the finding format still carries the Path label");
  assert(/^ {2}Impact +: .*project/m.test(triage), "Impact is not stated as the project's");
  assert(
    flat(agent().content).includes("never code that runs it"),
    "the agent does not rule out reproduction code",
  );
});

/**
 * A filter that refuses anyway leaves prose and no block. It is a missing seat,
 * counted as today, but named for what it is and retried once with the framing:
 * the remedy is the context, not the narrower brief a lost turn budget gets.
 */
Deno.test("a refusal is recognised in one place and re-dispatched once", () => {
  const seats = flat(phase("review-seats.md").content);
  const section = seats.slice(seats.indexOf("## Your own checking, and re-dispatch"));
  const rule = section.slice(0, section.indexOf(" ## "));
  for (const part of ["**refused**", "no block", "declining the task", "`NOT RUN: refused`"]) {
    assert(rule.includes(part), `the re-dispatch rule lacks ${part}`);
  }
  assert(/re-dispatched once, its brief opening as § A brief carries data/.test(rule));
  const homes = CORE_BUNDLE.filter((e) => flat(e.content).includes("declining the task"));
  assertEquals(homes.map((e) => e.suffix ?? e.name), ["review-seats.md"]);
  assert(
    flat(phase("audit.md").content).includes("§ Your own checking, and re-dispatch"),
    "the audit report does not route a refused seat to the rule",
  );
});
