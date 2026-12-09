import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { CORE_BUNDLE, HARNESS_STATIC } from "../../src/templates_bundle.ts";
import { skillDocName } from "../../src/domain/core_bundle.ts";
import { linkTargetPath } from "../../src/domain/context_link.ts";

/**
 * Locks the backlog-reference rule to a single canonical home.
 *
 * The deliverable is explicitly NOT the rule repeated across the fleet: it is
 * one copy plus a reference mechanism. Two channels pick it up — agents through
 * their `skills:` frontmatter, and everything else through a one-line pointer —
 * and neither may restate the rule. The non-duplication test below is what
 * keeps that true past the first release.
 */

const CONTRACT = "backlog-reference-contract";

/**
 * Load-bearing sentences from the contract. Each must appear in exactly ONE
 * bundled entry — the contract itself. A second copy anywhere turns this red.
 */
const LOAD_BEARING = [
  "**Never a number alone** when the title is available.",
  "**Never fabricate a URL.**",
  "Title verbatim.",
  "A degraded reference is still",
];

/** Agents that emit backlog references and pick the contract up via `skills:`. */
const CHANNEL_A = ["product-owner", "developer"] as const;

/** Bundled surfaces with no frontmatter preloading — they carry a pointer. */
const CHANNEL_B_CORE: ReadonlyArray<{ category: string; name: string; doc?: string }> = [
  // The `/task` router (the `board` skill until cli#683). It loads
  // `backlog.md` for the item-listing verbs, so its pointer covers that doc.
  { category: "backlog-skill", name: "task" },
  { category: "backlog-doc", name: "task", doc: "groom.md" },
  { category: "phase", name: "merge" },
  // #560 moved the close and reconcile block out of `merge.md` into this
  // companion, which is where items are actually named now. Both are listed:
  // `merge.md` still specifies the report, and this file does the naming.
  { category: "phase", name: "merge-close" },
  { category: "project-root", name: "root" },
];

/** Harness rules files, which ship through HARNESS_STATIC rather than the core bundle. */
const CHANNEL_B_STATIC: ReadonlyArray<{ harness: string; dest: string }> = [
  { harness: "claude", dest: ".claude/CLAUDE.md" },
  { harness: "codex", dest: ".codex/AGENTS.md" },
  { harness: "cursor", dest: ".cursor/rules/specify-rules.mdc" },
];

function entry(category: string, name: string, doc?: string) {
  // `phase` changed shape in spec 033: `name` is now the owning skill and the
  // document is the suffix, so a phase is addressed by its document name.
  // A `backlog-doc` is addressed by owner AND document: by owner alone it
  // resolved to whichever of the skill's docs the bundle listed first — groom.md
  // while `board` owned three, `backlog.md` once `task` owned five (cli#683),
  // which silently pointed this lock at a different file.
  return CORE_BUNDLE.find((e) =>
    e.category === category &&
    (category === "phase"
      ? skillDocName(e) === name
      : e.name === name && (doc === undefined || e.suffix === doc))
  );
}

Deno.test("the contract ships as a preloaded, non-invocable skill", () => {
  const e = entry("skill", CONTRACT);
  assert(e, `${CONTRACT} missing from CORE_BUNDLE`);
  assert(/^user-invocable:\s*false\s*$/m.test(e.content));
  assertStringIncludes(e.content, "Preloaded, not user-invocable.");
});

Deno.test("the rule's substance lives in exactly one bundled entry", () => {
  for (const sentence of LOAD_BEARING) {
    const core = CORE_BUNDLE.filter((e) => e.content.includes(sentence));
    const staticHits = Object.entries(HARNESS_STATIC).flatMap(([h, files]) =>
      Object.entries(files)
        .filter(([, f]) => f.content.includes(sentence))
        .map(([dest]) => `${h}:${dest}`)
    );
    const where = [...core.map((e) => `${e.category}/${e.name}`), ...staticHits];
    assertEquals(
      where.length,
      1,
      `"${sentence}" must appear once (the contract), found in: ${where.join(", ") || "nowhere"}`,
    );
    assertEquals(where[0], `skill/${CONTRACT}`);
  }
});

Deno.test("Channel A — every reference-emitting agent preloads the contract", () => {
  for (const name of CHANNEL_A) {
    const e = entry("agent", name);
    assert(e, `agent ${name} missing from CORE_BUNDLE`);
    const fm = e.content.match(/^---\n([\s\S]*?)\n---/);
    assert(fm, `agent ${name} has no frontmatter`);
    const line = fm[1].split("\n").find((l) => /^skills:\s/.test(l));
    assert(line, `agent ${name} must have a \`skills:\` line — it emits backlog references`);
    assertStringIncludes(line, CONTRACT);
  }
});

Deno.test("Channel B — every non-preloading surface carries the pointer", () => {
  for (const { category, name, doc } of CHANNEL_B_CORE) {
    const e = entry(category, name, doc);
    assert(e, `${category}/${name} missing from CORE_BUNDLE`);
    assertStringIncludes(
      e.content,
      CONTRACT,
      `${category}/${name} mentions backlog items but does not point at the contract`,
    );
  }
  for (const { harness, dest } of CHANNEL_B_STATIC) {
    const file = HARNESS_STATIC[harness]?.[dest];
    assert(file, `${harness} ${dest} missing from HARNESS_STATIC`);
    // A context link (cli#680) says what its target says: the root AGENTS.md,
    // which CHANNEL_B_CORE asserts carries the pointer.
    if (file.symlinkTo !== undefined) {
      assertEquals(linkTargetPath(dest, file.symlinkTo), "AGENTS.md", `${harness} ${dest}`);
      continue;
    }
    assertStringIncludes(file.content, CONTRACT, `${harness} ${dest} lacks the pointer`);
  }
});

Deno.test("groom.md's local restatement was replaced, not left beside the pointer", () => {
  const e = entry("backlog-doc", "task", "groom.md")!;
  assert(
    !e.content.includes('#<num> "<short title>"'),
    "groom.md must not keep its own partial statement of the rule alongside the pointer",
  );
  assertStringIncludes(e.content, "<backlog-reference>");
});

Deno.test("merge.md's confirmation prompt no longer names a bare number", () => {
  const e = entry("phase", "merge")!;
  assert(
    !e.content.includes('"Close issue #<linked_issue> on the board now?'),
    "the approval prompt must name the item per the contract, not by bare number",
  );
});

// ---------------------------------------------------------------------------
// The URL is built from the configuration by the contract's table (cli#846).
// ---------------------------------------------------------------------------

Deno.test("the contract builds the URL from the configuration, and never from the API host", () => {
  const e = entry("skill", CONTRACT)!;
  assert(!e.content.includes("item_url"), "no script helper builds the URL any more");
  assertStringIncludes(e.content, "| `github` | `https://github.com/<repo>/issues/<n>` | `repo` |");
  assertStringIncludes(e.content, "Never construct a browser URL from the API host.");
});

Deno.test("the project branch renders the url the API returns, and falls back without one (cli#874)", () => {
  const e = entry("skill", CONTRACT)!;
  assertStringIncludes(e.content, "| `project` | the task's `url`, as the API returns it |");
  assertStringIncludes(e.content, "A task with no `url`");
  assert(!e.content.includes("Specnaut Project has no browser URL"), "the deferral is over");
  // Specnaut Project's link is given, not built: the table resolves it.
  assertStringIncludes(e.content, "Resolve the URL by this table and nothing else.");
});
