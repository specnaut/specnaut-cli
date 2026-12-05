import { assertEquals } from "@std/assert";
import { arrayName, shellSegments } from "../../src/domain/shell_words.ts";

/**
 * A command string is split into its commands' words as a shell reads them: the separators that
 * start another command, an array an assignment opens, and a `(` that is part of a word.
 */

Deno.test("an array an assignment opens keeps its `(` on its word and its `)` as a word", () => {
  assertEquals(shellSegments("path=(tools $path); lint"), [
    ["path=(", "tools", "$path", ")"],
    ["lint"],
  ]);
  assertEquals(shellSegments("typeset -a path+=(bin)"), [["typeset", "-a", "path+=(", "bin", ")"]]);
  assertEquals([arrayName("path=("), arrayName("path+=("), arrayName("path=")], [
    "path",
    "path",
    undefined,
  ]);
});

Deno.test("a line's end inside an array is a blank, and one that never closes has no `)`", () => {
  assertEquals(shellSegments("path=(tools\n  bin)\nlint"), [
    ["path=(", "tools", "bin", ")"],
    ["lint"],
  ]);
  assertEquals(shellSegments("path=(tools\nlint"), [["path=(", "tools", "lint"]]);
});

Deno.test("a `(` inside a word, or opening a group, is read as before", () => {
  assertEquals(shellSegments("Bash(npm test:*)"), [["Bash", "npm", "test:*"]]);
  assertEquals(shellSegments("(cd x; lint) && y"), [["cd", "x"], ["lint"], ["y"]]);
  assertEquals(shellSegments('x="(a" (b)'), [["x=(a"], ["b"]]);
});
