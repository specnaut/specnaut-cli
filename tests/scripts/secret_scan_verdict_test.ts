import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { join } from "@std/path";
import { type Backend, type Project, project } from "./backlog_tracker_fixture.ts";

/**
 * `secret-scan.sh`, past secret_scan_test.ts and secret_scan_clean_test.ts: a verdict comes only
 * from checks that ran, a link-reference definition inside a container is cleaned or refused like
 * one at the start of a line, a credential is judged with each cleaned span read as a space, and a
 * cleaned file is replaced whole.
 */

const TOKEN = `glpat-${"a1".repeat(10)}`;

async function within<T>(
  body: (p: Project) => Promise<T>,
  backend: Backend = "github",
): Promise<T> {
  const p = await project(backend);
  try {
    return await body(p);
  } finally {
    await p.cleanup();
  }
}

/** Writes `text`, scans it, and returns the verdict with the file as the scan left it. */
async function scan(p: Project, text: string, flags: string[] = [], env?: Record<string, string>) {
  await p.write("body.md", text);
  const r = await p.run("secret-scan.sh", [...flags, "body.md"], env);
  return { ...r, after: await Deno.readTextFile(join(p.dir, "body.md")) };
}

// Past a pipe's buffer, so every bash needs a temp file for a here-string; and that file cannot be
// written: no file may grow past 512 bytes, and the signal that would end the shell is ignored.
const FILLER = "plain words in a line\n".repeat(4000);
const NO_FILES = "trap '' XFSZ; ulimit -f 1; bash .specnaut/scripts/backlog/secret-scan.sh";
/** Each body, with the flags it is scanned under: what it holds is never cleaned away there. */
const UNREACHED: [string, string][] = [
  [`${FILLER}${TOKEN}\n`, ""],
  [`${FILLER}${TOKEN}\n`, "--no-clean"],
  [`${FILLER}a\u200bb\n`, "--no-clean"],
  [`/assign me\n${FILLER}`, "--no-clean"],
];

Deno.test({
  name: "secret-scan.sh gives no CLEAN when its input cannot reach grep",
  ignore: Deno.build.os === "windows", // ulimit -f and XFSZ are POSIX
  fn: () =>
    within(async (p) => {
      for (const [text, flags] of UNREACHED) {
        await p.write("body.md", text);
        const r = await p.sh(`${NO_FILES} ${flags} body.md`);
        const label = `${flags} ${JSON.stringify(text.slice(-12))}: ${r.code} ${r.stderr}`;
        assert(r.code === 1 || r.code === 2, label);
        assert(!r.stdout.includes("CLEAN"), label);
      }
    }, "gitlab"),
});

Deno.test({
  name: "secret-scan.sh names the refused line when no file may be written",
  ignore: Deno.build.os === "windows", // ulimit -f and XFSZ are POSIX
  fn: () =>
    within(async (p) => {
      // The lines are split through a pipe, not a temporary file: the refusal still points.
      await p.write("body.md", `${FILLER}${TOKEN}\n`);
      const r = await p.sh(`${NO_FILES} --no-clean body.md`);
      assertEquals(r.code, 1, r.stderr);
      assertStringIncludes(r.stderr, " on line 4001");
    }),
});

/** Each definition, as written and as the cleaning leaves it: its `[` escaped, so it shows. */
const DEFINITIONS: [string, string][] = [
  ["> [x]: https://example.com/a", "> \\[x]: https://example.com/a"],
  ["- [x]: https://example.com/a", "- \\[x]: https://example.com/a"],
  ["1. > * [x]: https://example.com/a", "1. > * \\[x]: https://example.com/a"],
  ["    [x]: https://example.com/a", "    \\[x]: https://example.com/a"],
  ["[a\\]b]: https://example.com/a", "\\[a\\]b]: https://example.com/a"],
  ["> [a\nb]: https://example.com/a", "> \\[a\nb]: https://example.com/a"],
];

Deno.test("secret-scan.sh cleans a link-reference definition inside a container, and refuses it unclean", () =>
  within(async (p) => {
    for (const [def, shown] of DEFINITIONS) {
      const text = `Intro\n${def}\nEnd\n`;
      const judged = await scan(p, text, ["--no-clean"]);
      assertEquals(judged.code, 1, `${def}: ${judged.stderr}`);
      assertStringIncludes(judged.stderr, "REFUSED hidden");
      const cleaned = await scan(p, text);
      assertEquals([cleaned.code, cleaned.after], [0, `Intro\n${shown}\nEnd\n`], cleaned.stderr);
    }
    // A line opening with `[` is no definition, and a bracket that runs on with no `]:` after it.
    for (const text of ["[x] done\n", "> [x](https://example.com) here\n", "[draft\nnotes\n"]) {
      const r = await scan(p, text, ["--no-clean"]);
      assertEquals([r.code, r.stdout], [0, "CLEAN\n"], `${text}: ${r.stderr}`);
    }
  }));

Deno.test("secret-scan.sh judges a credential with each cleaned span read as a space", () =>
  within(async (p) => {
    for (const glue of ["<!-- note -->", "\u200b", "\r"]) {
      const r = await scan(p, `see abc${glue}${TOKEN} here\n`);
      assertEquals(r.code, 1, `${JSON.stringify(glue)}: ${r.stderr}`);
      assertStringIncludes(r.stderr, "REFUSED secret");
    }
    const kept = await scan(p, `see abc${TOKEN} here\n`);
    assertEquals(kept.code, 0, "glued as written, the pattern reads no credential");
  }));

Deno.test({
  name: "secret-scan.sh replaces a cleaned file whole, and does not rewrite through a link",
  ignore: Deno.build.os === "windows", // symlinks need a privilege Windows runners lack
  fn: () =>
    within(async (p) => {
      await p.write("target.md", "a\u200bb\n");
      await Deno.symlink(join(p.dir, "target.md"), join(p.dir, "link.md"));
      const r = await p.run("secret-scan.sh", ["link.md"]);
      assertEquals(r.code, 2, r.stderr);
      assertEquals(await Deno.readTextFile(join(p.dir, "target.md")), "a\u200bb\n");
      await p.write("body.md", "a\u200bb\n");
      const before = (await Deno.stat(join(p.dir, "body.md"))).ino;
      const cleaned = await p.run("secret-scan.sh", ["body.md"]);
      assertEquals(cleaned.code, 0, cleaned.stderr);
      assert((await Deno.stat(join(p.dir, "body.md"))).ino !== before, "written in place");
      const left = [...Deno.readDirSync(p.dir)].filter((e) => e.name.startsWith(".secret-scan."));
      assertEquals(left, []);
    }),
});
