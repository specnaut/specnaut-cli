// The ratchet judges `file` and `constitution` only (spec 063, FR-015). `class`
// and `function` are read, because the one reader takes them, and judge nothing:
// a line count cannot say where a function or a class starts.

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { CLEAN, FILE, ratchet, repo, stage, UNIT } from "./size_ratchet_fixture.ts";

Deno.test("a class or function limit set in the config judges no file", async () => {
  const config = UNIT("class", 1, 2) + UNIT("function", 1, 2);
  const dir = await repo(10, config);
  await stage(dir, "big.ts", 150);
  const r = await ratchet(dir);
  assertEquals(r.code, 0, r.stdout + r.stderr);
  assertStringIncludes(r.stdout, `1 ${CLEAN} (target 200, ceiling 500, source: default)`);
});

Deno.test("the file limit decides beside a class limit", async () => {
  const dir = await repo(380, FILE(300, 400, UNIT("class", 9000, 9000)));
  await stage(dir, "big.ts", 390);
  const r = await ratchet(dir);
  assertEquals(r.code, 1, r.stdout + r.stderr);
  assertStringIncludes(r.stderr, "big.ts: 380 → 390 (target 300, ceiling 400)");
});

Deno.test("a bad class value stops the ratchet, as any bad value does", async () => {
  const dir = await repo(10, UNIT("class", "3OO", 500));
  await stage(dir, "big.ts", 20);
  const r = await ratchet(dir);
  assertEquals(r.code, 2, r.stdout + r.stderr);
  assertStringIncludes(r.stderr, "'class.target' is '3OO'");
});

// cli#812: the refusal names a bad value only when it is printable ASCII; an escape sequence or a
// C1 byte in it would act on the terminal, as an unescaped path would (cli#807). A C0 byte never
// reaches the value check: the reader refuses its line first (cli#828).
Deno.test("a value holding a control or non-ASCII character is refused without being echoed", async () => {
  const cases = [
    ["3\x9b[2J00", "'file.target' holds a control or non-ASCII character — expected"],
    ["3\x1b[2J\x9b00", "line 2: a control character inside a line"],
    ["3\x0100", "line 2: a control character inside a line"],
    ["3\x7f00", "line 2: a control character inside a line"],
  ];
  for (const [value, refusal] of cases) {
    const dir = await repo(10, UNIT("file", value, 500));
    await stage(dir, "big.ts", 20);
    const r = await ratchet(dir);
    assertEquals(r.code, 2, r.stdout + r.stderr);
    assertStringIncludes(r.stderr, refusal);
    const out = r.stdout + r.stderr;
    assert(!out.includes("\x1b") && !/[\u0080-\u009f]/.test(out), out);
  }
});

// The config reader's awk names its byte ranges as octal escapes: an awk that does not read a POSIX
// bracket class, as some mawk builds do not, would read `[[:cntrl:]]` as a set of letters, and a
// control byte would pass.
Deno.test("the config reader's awk names no POSIX bracket class", async () => {
  const text = await Deno.readTextFile(
    new URL("../../templates/core/specnaut/scripts/bash/_config.sh", import.meta.url),
  );
  const code = text.split("\n").filter((l) => !l.trimStart().startsWith("#"));
  assert(code.some((l) => l.includes("[\\001-\\037\\177]")), "the control range is gone");
  assertEquals(code.filter((l) => l.includes("[[:")), []);
});
