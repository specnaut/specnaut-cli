import { assertEquals } from "@std/assert";
import { walk } from "@std/fs";
import { fromFileUrl, relative } from "@std/path";

/**
 * Spec 038, SC-004 and FR-015: the constitution lives at `docs/constitution.md`,
 * and its size thresholds in `.specnaut/memory/size-limits.md`. A shipped file
 * still naming the old address sends an agent to a file `upgrade` has moved
 * away — it reads nothing, and says nothing. A file still parsing a
 * `## Size limits` table judges sizes against a section the bootstrap no
 * longer carries.
 *
 * The population is every shipped file — `templates/`, `plugin/`, `src/`,
 * `README.md`, `AGENTS.md` — not a list of the readers found today, because the
 * next one will be written somewhere else.
 */

const ROOT = fromFileUrl(new URL("../../", import.meta.url));

/** The legacy literal, spelled so this file does not match itself. */
const LEGACY = [".specnaut", "memory", "constitution.md"].join("/").slice(".specnaut/".length);
const SIZE_HEADING = "## Size" + " limits";

/**
 * Modules allowed to name the old path. None since cli#845: the move from it
 * belongs to releases before 9.0.0, and `upgrade` refuses those projects.
 */
const MIGRATION = new Set<string>([]);

/** The one file allowed to define the size rule and its heading. */
const SIZE_HOME = "templates/core/specnaut/memory/size-limits.md";

/** Modules allowed to parse an old constitution's size table. None since cli#845. */
const HEADING_MIGRATION = new Set<string>([]);

/**
 * Files another phase of this spec rewrites, on a branch not yet merged here.
 * Each entry must still offend — the stale-entry test fails the moment one is
 * fixed, so the list empties itself as those branches land. Empty since the
 * ratchet reads `.specnaut/size-limits.yml` (T029).
 */
const PENDING: Readonly<Record<string, readonly ("legacy" | "heading")[]>> = {};

type Finding = { path: string; kind: "legacy" | "heading" };

/**
 * The bundle's RELEASE_HISTORY quotes past releases' highlights verbatim: a record of what shipped,
 * never rewritten, which names the old address where a release did. It sends no agent anywhere.
 */
const HISTORY = "export const RELEASE_HISTORY";
function withoutReleaseHistory(path: string, text: string): string {
  const at = path === "src/templates_bundle.ts" ? text.indexOf(HISTORY) : -1;
  return at < 0 ? text : text.slice(0, at);
}

async function shippedFiles(): Promise<{ path: string; text: string }[]> {
  const out: { path: string; text: string }[] = [];
  for (const dir of ["templates", "plugin", "src"]) {
    for await (const e of walk(`${ROOT}${dir}`, { includeDirs: false })) {
      const path = relative(ROOT, e.path).replaceAll("\\", "/");
      out.push({ path, text: withoutReleaseHistory(path, await Deno.readTextFile(e.path)) });
    }
  }
  for (const path of ["README.md", "AGENTS.md"]) {
    out.push({ path, text: await Deno.readTextFile(`${ROOT}${path}`) });
  }
  return out;
}

/** Every shipped file that names the old address, or carries the size heading outside its home. */
function findings(files: { path: string; text: string }[]): Finding[] {
  const out: Finding[] = [];
  for (const { path, text } of files) {
    if (!MIGRATION.has(path) && text.includes(LEGACY)) out.push({ path, kind: "legacy" });
    if (path !== SIZE_HOME && !HEADING_MIGRATION.has(path) && text.includes(SIZE_HEADING)) {
      out.push({ path, kind: "heading" });
    }
  }
  return out;
}

Deno.test("no shipped file names the legacy constitution path or parses a ## Size limits table", async () => {
  const unexpected = findings(await shippedFiles())
    .filter((f) => !(PENDING[f.path] ?? []).includes(f.kind))
    .map((f) => `${f.path} (${f.kind})`);
  assertEquals(unexpected, []);
});

Deno.test("every pending entry still offends — remove it once its rewrite lands", async () => {
  const found = new Set(findings(await shippedFiles()).map((f) => `${f.path} ${f.kind}`));
  const stale = Object.entries(PENDING)
    .flatMap(([path, kinds]) => kinds.map((k) => `${path} ${k}`))
    .filter((key) => !found.has(key));
  assertEquals(stale, []);
});

Deno.test("the matcher catches both shapes", () => {
  const legacy = `read \`.specnaut/${LEGACY}\` first`;
  assertEquals(findings([{ path: "templates/core/agents/x.md", text: legacy }]), [
    { path: "templates/core/agents/x.md", kind: "legacy" },
  ]);
  assertEquals(findings([{ path: "src/domain/x.ts", text: `${SIZE_HEADING}\n` }]), [
    { path: "src/domain/x.ts", kind: "heading" },
  ]);
  assertEquals(findings([{ path: SIZE_HOME, text: `${SIZE_HEADING}\n` }]), []);
});
