import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { fromFileUrl } from "@std/path";
import { auditAddendum } from "../../src/domain/addendum_audit.ts";

/**
 * #611 — the addendum seam is documented where a project author looks: the
 * upgrade/preserve docs, with the choice between an addendum and a preserve
 * spelled out, because a seam nobody finds leaves them preserving whole files.
 *
 * The second half guards the examples. Every concrete addendum path any
 * surface prints must name a phase a router actually routes to — an example
 * keyed on a contract doc or a retired phase is a file a reader writes and
 * nothing ever reads, and it fails silently by design (no file, no mention).
 */

const root = fromFileUrl(new URL("../../", import.meta.url));
// CRLF on a Windows checkout (core.autocrlf) must not hide a heading.
const read = async (rel: string) =>
  (await Deno.readTextFile(`${root}${rel}`)).replaceAll("\r\n", "\n");

/** The body of the section opened by `heading`, up to the next heading of the same or higher rank. */
function section(content: string, heading: string): string {
  const start = content.indexOf(`\n${heading}\n`);
  assert(start !== -1, `no "${heading}" section`);
  const rank = heading.match(/^#+/)![0].length;
  const rest = content.slice(start + heading.length + 2);
  const next = rest.search(new RegExp(`\\n#{1,${rank}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

const unwrap = (t: string) => t.replace(/\s*\n\s*/g, " ");

Deno.test("README documents the addendum under upgrading, with when-to-preserve guidance", async () => {
  const upgrading = section(await read("README.md"), "## Upgrading an existing project");
  const addenda = section(upgrading, "### Adding to a bundled phase without preserving it");
  assertStringIncludes(addenda, ".specnaut/addenda/<skill>/<phase>.md");
  const prose = unwrap(addenda);
  // The choice, both sides of it — the AC is guidance, not an announcement.
  assertStringIncludes(prose, "Use an addendum when");
  assertStringIncludes(prose, "A full preserve is still warranted when");
  assertStringIncludes(prose, "`.specnaut/preserve.yml`");
  // Precedence, in the reader's terms.
  assertStringIncludes(prose, "cannot replace or skip a bundled step");
});

Deno.test("the 4.5.0 upgrade guide announces the phase-addenda block and the way off a preserve", async () => {
  // Archived with the other 4.x sections; the link from UPGRADING.md is what a reader follows.
  assertStringIncludes(await read("UPGRADING.md"), "(docs/upgrading/4.0-to-4.5.md)");
  const guide = await read("docs/upgrading/4.0-to-4.5.md");
  const addenda = section(guide, "### Add to a bundled phase without preserving it");
  const prose = unwrap(addenda);
  assertStringIncludes(prose, "<!-- --- Specnaut: phase-addenda --- -->");
  assertStringIncludes(prose, ".specnaut/addenda/<skill>/<phase>.md");
  // The migration: a project that preserved a phase only to add a line.
  assertStringIncludes(prose, "specnaut diff");
  assertStringIncludes(prose, "preserve.yml");
});

Deno.test("every concrete addendum path shown anywhere names a routable phase", async () => {
  const surfaces = [
    "README.md",
    "UPGRADING.md",
    "docs/upgrading/4.0-to-4.5.md",
    "docs/upgrading/7.1-to-7.2.md",
    "templates/core/root/AGENTS.md",
    "templates/core/skills/specnaut/SKILL.md",
    "templates/core/skills/task/SKILL.md",
    "templates/core/skills/release/SKILL.md",
  ];
  // `auditAddendum` is the one home of "does a router read this path" — the
  // same rule `check --project` applies (#622), pinned against the bundled
  // routers by tests/templates/routable_phases_test.ts.
  const seen: string[] = [];
  const bad: string[] = [];
  for (const rel of surfaces) {
    const content = await read(rel);
    for (const m of content.matchAll(/\.specnaut\/addenda\/([a-z-]+\/[a-z-]+\.md)/g)) {
      seen.push(m[0]);
      const finding = auditAddendum(m[1]);
      if (!finding) continue;
      // The upgrade notes are the one surface whose subject is a MOVE: they
      // must name the old address to say where it went (cli#683). Accepted
      // there only for a renamed address whose new address the same notes
      // name too — an old path shown with nowhere to go is still a dead end.
      const to = finding.suggestion;
      const announcesMove = rel === "UPGRADING.md" && finding.problem.kind === "renamed" &&
        to !== null && content.includes(`.specnaut/addenda/${to.skill}/${to.phase}.md`);
      // An archived guide records the addresses of its own release, for a project `upgrade` no
      // longer migrates (cli#845): what moved since is history there, not an instruction.
      const archived = rel.startsWith("docs/upgrading/");
      if (!announcesMove && !archived) bad.push(`${rel}: ${m[0]} — ${finding.problem.kind}`);
    }
  }
  // Non-vacuity: the docs do show a worked path, or this sweep checked nothing.
  assert(seen.length > 0, "no concrete addendum path found on any surface");
  assertEquals(bad, [], "addendum examples that nothing would ever read");
});
