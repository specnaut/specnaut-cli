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
 * The knowledge base's domain files are not held to this list: they are
 * technical content (`attacker-controlled`, the OWASP `Attack surface`
 * heading). Its two instructing files are, as is the agent's memory seed, with
 * two exact words allowed through `ALLOWED`:
 * - `exploitable`, the finding `Kind` value in `00-triage.md`: a reachability
 *   verdict, the word CVSS scores, and a label readers of a finding may parse;
 * - `**Attack surface**` in `README.md`, the name of the section every domain
 *   file still opens with, which the README has to call by its name.
 */
const OFFENSIVE_TERMS: readonly RegExp[] = [
  /exploit/i,
  /attack/i,
  /payload/i,
  /weaponi[sz]/i,
  /proof[- ]of[- ]concept/i,
  /\bpoc\b/i,
];

/** Exact words a file may keep, masked before the terms are matched. */
const ALLOWED: Record<string, readonly RegExp[]> = {
  "memory/security/00-triage.md": [/\bexploitable\b/gi],
  "memory/security/README.md": [/\*\*Attack surface\*\*/g],
};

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

function offensiveTerms(text: string, where = ""): string[] {
  const masked = (ALLOWED[where] ?? []).reduce((t, allowed) => t.replace(allowed, ""), text);
  return OFFENSIVE_TERMS.filter((t) => t.test(masked)).map(String);
}

/** Every other file that instructs a security reviewer: held to the terms, not the statement. */
function instructing(): [string, string][] {
  const memory = CORE_BUNDLE.find(
    (e) => e.category === "agent-memory" && e.name === "security-expert",
  );
  assert(memory, "security-expert memory seed missing from the bundle");
  return [
    ...["README.md", "00-triage.md"].map((s): [string, string] => [
      `memory/security/${s}`,
      knowledgeBase(s).content,
    ]),
    ["phases/review.md", phase("review.md").content],
    ["agents/security-expert/memory/MEMORY.md", memory.content],
  ];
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

Deno.test("no security brief or instructing file carries an offensive term", () => {
  for (const [name, text] of [...briefs(), ...instructing()]) {
    assertEquals(offensiveTerms(text, name), [], `${name} carries offensive phrasing`);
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
  assert(
    flat(agent().content).includes("the impact on the project and its users"),
    "the agent ranks by an impact other than the Impact field's",
  );
  const regression = "Fix may name the regression test that proves the weakness closed: " +
    "the input, the call, and the refusal expected.";
  for (const [where, text] of [["00-triage.md", triage], ["the agent", agent().content]]) {
    assert(flat(text).includes(regression), `${where} does not let Fix name its regression test`);
  }
});

/**
 * A filter that refuses anyway leaves prose, sometimes with a clean block after
 * it, sometimes declining only part of the scope. The prose decides, never the
 * block: a part declined is a part nobody looked at. The one retry changes the
 * brief, so it is not the repeat the narrower-brief rule forbids.
 */
Deno.test("a refusal is recognised by its prose, in one place, and retried once", () => {
  const seats = flat(phase("review-seats.md").content);
  const section = seats.slice(seats.indexOf("## Your own checking, and re-dispatch"));
  const rule = section.slice(0, section.indexOf(" ## "));
  for (
    const part of [
      "prose **declines** the task or any part of its scope",
      "`NOT RUN: refused: <the part>`",
      "zero towards `SEATS_REPORTED` whatever block follows",
      "Instead of the bullet above",
      "its one re-dispatch",
      "naming that part in scope",
      "the context statement",
      "not a repeat",
    ]
  ) {
    assert(rule.includes(part), `the refusal rule lacks: ${part}`);
  }
  const homes = CORE_BUNDLE.filter((e) => flat(e.content).includes("declines** the task"));
  assertEquals(homes.map((e) => e.suffix ?? e.name), ["review-seats.md"]);
});

Deno.test("an audit routes a refused seat before it splits one seat from several", () => {
  const audit = flat(phase("audit.md").content);
  const route = audit.indexOf("§ Your own checking, and re-dispatch");
  const oneSeat = audit.indexOf("**One seat**");
  assert(route >= 0 && route < oneSeat, "the refused seat is routed only in the several-seat case");
  const lone = audit.slice(oneSeat, audit.indexOf("**Several seats**"));
  assert(
    lone.includes("`SEATS_REPORTED: 0`") && lone.includes("`TOP_ISSUES: NOT RUN: refused`"),
    "a lone refused seat leaves no block saying so",
  );
});

Deno.test("a clean report is one whose every severity count is 0", () => {
  assert(flat(phase("review-seats.md").content).includes("(every severity count `0`)"));
});
