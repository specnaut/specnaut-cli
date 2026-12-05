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
    ["tools"],
    ["bin"],
    ["lint"],
  ]);
  assertEquals(shellSegments("path=(tools\nlint"), [["path=(", "tools", "lint"], ["tools"], [
    "lint",
  ]]);
});

Deno.test("each line of a text whose array spans lines is read as commands of its own too", () => {
  assertEquals(shellSegments("# x=(\nnpm run build"), [
    ["#", "x=(", "npm", "run", "build"],
    ["#"],
    ["npm", "run", "build"],
  ]);
  const lines = shellSegments("path=(tools # (\n bin)\nnpm test\nlint");
  assertEquals(lines.slice(-2), [["npm", "test"], ["lint"]]);
  assertEquals(shellSegments("path=(tools bin); lint"), [["path=(", "tools", "bin", ")"], [
    "lint",
  ]]);
});

Deno.test("a `(` inside a word only ends the word, and one opening a group starts a command", () => {
  assertEquals(shellSegments("Bash(npm test:*)"), [["Bash", "npm", "test:*"]]);
  assertEquals(shellSegments("(cd x; lint) && y"), [["cd", "x"], ["lint"], ["y"]]);
  assertEquals(shellSegments('x="(a" (b)'), [["x=(a"], ["b"]]);
});
