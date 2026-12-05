import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";

/**
 * An array assigned to `path` adds its folders to PATH: zsh ties the array to PATH, and a reading
 * that cannot know the shell reads every source's folders together, never one in place of another.
 */

const enc = (s: string) => new TextEncoder().encode(s);
const none = (_path: string) => false;
/** A slash command's ```! block: read through the shell's words alone, its lines kept. */
const block = (command: string) =>
  commandPaths(".claude/commands/c.md", enc(`\`\`\`!\n${command}\n\`\`\`\n`), none);
const hook = (command: string) =>
  commandPaths(
    ".claude/settings.json",
    enc(JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } })),
    none,
  );
const sorted = (xs: readonly string[]) => [...xs].sort();
const read = (command: string) => {
  const found = block(command);
  return [sorted(found.onPath), found.whole];
};

Deno.test("an array assigned to path puts each of its folders on PATH", () => {
  assertEquals(read("path=(tools $path); lint"), [["tools"], true]);
  assertEquals(read("path+=(bin); lint"), [["bin"], true]);
  assertEquals(read("path=(tools bin ${path}); lint"), [["bin", "tools"], true]);
  assertEquals(read('path=("tools" ""); lint'), [["", "tools"], true]);
  // A config's bytes are read line by line too, for what a parser rejects: a folder more there.
  const hooked = hook("path=(tools $path); lint");
  assertEquals([hooked.onPath.includes("tools"), hooked.whole], [true, true]);
});

Deno.test("an array assigned to path in any letter case, or behind a declaring word, adds its folders", () => {
  assertEquals(read("typeset -a path=(tools); lint"), [["tools"], true]);
  assertEquals(read("declare -a path=(tools); lint"), [["tools"], true]);
  assertEquals(read("local path=(tools); lint"), [["tools"], true]);
  assertEquals(read("export path=(tools); lint"), [["tools"], true]);
  assertEquals(read("PATH=(tools $PATH); lint"), [["tools"], true]);
  assertEquals(read("Path+=(bin); lint"), [["bin"], true]);
});

Deno.test("an array assigned to path keeps the folders the source puts on PATH otherwise", () => {
  const found = block("PATH=bin:$PATH; path=(docs); lint");
  assertEquals(sorted(found.onPath), ["$PATH", "bin", "docs"]);
  assertEquals(found.whole, true);
});

Deno.test("an array assigned to another name puts nothing on PATH", () => {
  assertEquals(read("files=(tools bin); lint"), [[], true]);
  assertEquals(read("dirs+=(tools)\nlint"), [[], true]);
});

Deno.test("an array element that is no constant folder leaves the reading not whole", () => {
  const elements = ["$(x)", "*/bin", "$d", "`x`", "~/bin", "b{in,ox}", "=lint"];
  for (const element of elements) {
    assertEquals(block(`path=(tools ${element}); lint`).whole, false, element);
  }
});

Deno.test("an array that never closes, an element assigned, or set -A, leaves the reading not whole", () => {
  for (
    const command of ["path=(tools", "path[1]=x", "PATH[0]=x", "set -A path x", "set -A PATH x"]
  ) {
    assertEquals(block(`${command}; lint`).whole, false, command);
  }
});

Deno.test("an array written over several lines is one assignment", () => {
  assertEquals(read("path=(tools\n  bin $path)\nlint"), [["bin", "tools"], true]);
  assertEquals(read("path=(\n  tools\n)\nlint"), [["tools"], true]);
});

Deno.test("a quoted value that starts with a parenthesis is a folder, not an array", () => {
  assertEquals(block('PATH="(tools" lint').onPath.includes("(tools"), true);
  assertEquals(block("PATH=\\(tools lint").onPath.includes("(tools"), true);
});
