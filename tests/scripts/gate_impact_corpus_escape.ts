import { type Case, change } from "./gate_impact_case.ts";
import { declaration } from "./gate_impact_fixture.ts";
import { adapterCase, malformed, out } from "./gate_impact_corpus_causes.ts";

// A file holding a lone surrogate escape is not JSON, to either twin, wherever the escape sits:
// jq refuses a lone high one at parse and reads a lone low one as U+FFFD, System.Text.Json parses
// both. Each twin scans the raw text, so both name the same widening, read position or not.

/** Each escape as its ASCII bytes. The code point itself is never written to a fixture. */
const HIGH = "\\ud800";
const LOW = "\\udc00";
const MARK = "%LONE%";

/** `json` with `escape` where it holds the mark. */
const escaped = (json: string, escape: string): string => json.replaceAll(MARK, escape);

/** The line the PowerShell reader writes: the refusal, by its type, under the problem. */
const refusal = (what: string) => `gate-impact: ${what} (FormatException: `;

const inDeclaration = (name: string, over: Record<string, unknown>, escape: string): Case => ({
  ...malformed(name, escaped(JSON.stringify(declaration(over)), escape), "not-json"),
  pwshStderr: refusal("declaration not-json"),
});

const COMMIT = "$SPECNAUT_IMPACT_COMMIT";
const snapshot = (commit: string, owners: unknown, extra = "") =>
  `{"schema":1,"commit":"${commit}","complete":true,"owners":${JSON.stringify(owners)}${extra}}`;

const inSnapshot = (name: string, json: string, escape: string): Case => ({
  ...adapterCase(name, out(escaped(json, escape)), "adapter-invalid-json: base"),
  pwshStderr: refusal("adapter output invalid-json"),
});

type Position = [name: string, plant: (name: string, escape: string) => Case];
const POSITIONS: Position[] = [
  [
    "a check's gate name",
    (n, e) => inDeclaration(n, { checks: [{ gate: `a${MARK}`, scoped: "b" }] }, e),
  ],
  [
    "an adapter file",
    (n, e) => inDeclaration(n, { adapter: { command: "a", files: [`a${MARK}`] } }, e),
  ],
  ["a scoped tier", (n, e) => inDeclaration(n, { scoped_tiers: [`fast${MARK}`] }, e)],
  ["a declaration key no check reads", (n, e) => inDeclaration(n, { note: MARK }, e)],
  ["the echoed commit", (n, e) => inSnapshot(n, snapshot(MARK, []), e)],
  [
    "an owner id",
    (n, e) => inSnapshot(n, snapshot(COMMIT, [{ id: `a${MARK}`, roots: [], depends_on: [] }]), e),
  ],
  [
    "an owner root",
    (n, e) =>
      inSnapshot(n, snapshot(COMMIT, [{ id: "a", roots: [`a${MARK}/`], depends_on: [] }]), e),
  ],
  [
    "a snapshot key no check reads",
    (n, e) => inSnapshot(n, snapshot(COMMIT, [], `,"note":"${MARK}"`), e),
  ],
];

const LONE: Case[] = POSITIONS.flatMap(([where, plant]) =>
  ([["high", HIGH], ["low", LOW]] as const).map(([kind, escape]) =>
    plant(`a lone ${kind} surrogate escape in ${where}`, escape)
  )
);

/** Spellings the scan must read as lone: hex in any case, and a backslash escaped beside it. */
const SPELLED: Case[] = [
  ["in upper case", "\\uDC00"],
  ["in mixed case", "\\uDc00"],
  ["high, then an escaped backslash", "\\ud800\\\\udc00"],
  ["low, after an escaped backslash", "\\\\\\udc00"],
  ["high and low, an escaped backslash between them", "\\ud800\\\\\\udc00"],
].map(([how, escape]) => inDeclaration(`a lone surrogate escape ${how}`, { note: MARK }, escape));

/** What is not lone reads as it does today: the change selects its owner, nothing widens. */
const accepted = (name: string, escape: string): Case => ({
  name: `a declaration holding ${name} is read`,
  repo: { declaration: escaped(JSON.stringify(declaration({ note: MARK })), escape) },
  build: change("apps/web/a.ts"),
  code: 0,
  scope: "owners web",
  marks: ["suite-scoped web", "web-scoped web", "always unset"],
});

export const ESCAPES: Case[] = [
  ...LONE,
  ...SPELLED,
  accepted("a surrogate pair escape", `${HIGH}\\udc00`),
  accepted("an escaped backslash before u and a low surrogate's hex", "\\\\udc00"),
];

/** The text each case plants: its adapter's script body, the one file it adds, or its declaration. */
const fixtureText = (c: Case): string =>
  Object.values(c.repo?.files ?? {})[0] ?? c.repo!.declaration!;

/** Every fixture text of this file, for the byte-wise check of the differential test. */
export const ESCAPED: readonly string[] = Object.freeze(ESCAPES.map(fixtureText));
