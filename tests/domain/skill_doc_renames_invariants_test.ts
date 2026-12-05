import { assert, assertEquals } from "@std/assert";
import { CORE_BUNDLE } from "../../src/templates_bundle.ts";
import {
  entryRenames,
  SKILL_DOC_RENAMES,
  SKILL_RENAMES,
  type SkillDocRename,
  skillRenameMoves,
} from "../../src/domain/skill_doc_renames.ts";
import { addendumRenames, PHASE_FOLDS } from "../../src/domain/addendum_audit.ts";

/**
 * Spec 037 — the rename tables are the single home of every moved doc's old
 * and new address (plan § 5), so their invariants are pinned here rather than
 * re-derived per test. A row that points nowhere, or that chains onto another
 * row, fails here instead of in a project whose customised doc stopped being
 * read.
 */

const kindOf = (r: SkillDocRename) => r.kind ?? "phase";
const key = (end: SkillDocRename["from"], kind: string) => `${kind}:${end.owner}/${end.doc}`;
const shipped = (owner: string, doc: string | null, kind: string) =>
  CORE_BUNDLE.some((e) => e.category === kind && e.name === owner && e.suffix === doc);

Deno.test("every document rename target is a bundle entry of the row's kind", () => {
  for (const r of SKILL_DOC_RENAMES) {
    assert(
      shipped(r.to.owner, r.to.doc, kindOf(r)),
      `${key(r.to, kindOf(r))} is not in the bundle — the move would land on nothing`,
    );
    assert(!shipped(r.from.owner, r.from.doc, kindOf(r)), `${key(r.from, kindOf(r))} still ships`);
  }
});

Deno.test("a renamed skill ships under its new name only, and every document of it moves", () => {
  for (const r of SKILL_RENAMES) {
    assert(!CORE_BUNDLE.some((e) => e.name === r.from), `${r.from} still ships`);
    const moves = skillRenameMoves(CORE_BUNDLE).filter((m) => m.to.name === r.to);
    // cli#847: the router and both phases; a phase-script lands outside the skill and never moves.
    assertEquals(
      moves.map((m) => `${m.from.category}:${m.from.name}/${m.from.suffix ?? ""}`).sort(),
      ["phase:ship/release.md", "phase:ship/tag.md", "skill:ship/"],
    );
    for (const m of moves) {
      assertEquals([m.to.category, m.to.suffix], [m.from.category, m.from.suffix]);
    }
  }
});

Deno.test("no move starts where another ends — renames never chain", () => {
  const id = (e: { category: string; name: string; suffix: string | null }) =>
    `${e.category}:${e.name}/${e.suffix ?? ""}`;
  const moves = entryRenames(CORE_BUNDLE);
  const targets = new Set(moves.map((m) => id(m.to)));
  for (const m of moves) {
    assert(!targets.has(id(m.from)), `${id(m.from)} is both a source and a target`);
  }
});

Deno.test("no fold starts where a rename or another fold ends — folds never chain", () => {
  const ends = new Set([
    ...addendumRenames().map((r) => `${r.to.skill}/${r.to.phase}`),
    ...PHASE_FOLDS.map((f) => `${f.into.skill}/${f.into.phase}`),
  ]);
  for (const f of PHASE_FOLDS) {
    const from = `${f.from.skill}/${f.from.phase}`;
    assert(!ends.has(from), `${from} is both a fold source and a target: collapse it`);
  }
});

Deno.test("addendumRenames() yields the /ship skill's phases and the folds", () => {
  const moves = addendumRenames().map((m) =>
    `${m.from.skill}/${m.from.phase}→${m.to.skill}/${m.to.phase}`
  );
  assertEquals(moves.sort(), [
    "ship/release→release/release",
    "ship/tag→release/tag",
    "specnaut/tasks→task/implement",
    "task/tasks→task/implement",
  ]);
});
