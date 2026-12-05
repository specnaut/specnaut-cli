import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { shellSegments } from "../../src/domain/shell_words.ts";

/**
 * A word ends where a POSIX shell ends it: at a space, a tab, a newline or an operator. A no-break
 * space, a vertical tab, a form feed, another Unicode space or a carriage return before no newline
 * is part of the word in such a shell, and a blank in PowerShell; a line holding one is read in
 * both ways, its commands added. A carriage return before a newline belongs to the line's end.
 */

const enc = (s: string) => new TextEncoder().encode(s);
/** A slash command's ```! block: read through the shell's words alone. */
const block = (command: string) =>
  commandPaths(".claude/commands/c.md", enc(`\`\`\`!\n${command}\n\`\`\`\n`), () => false);

const [NBSP, VT, FF, CR] = [" ", "\v", "\f", "\r"];

Deno.test("a program after a word a shell reads whole names its runner's manifest", () => {
  for (
    const command of [
      `FOO=1${NBSP}x npm test`,
      `> out${NBSP}x npm test`,
      `>out${CR}x npm test`,
      `FOO=1${VT}x npm test`,
      `FOO=1${FF}x npm test`,
    ]
  ) {
    assertEquals(block(command).paths.includes("package.json"), true, JSON.stringify(command));
  }
});

Deno.test("a folder put on PATH is read as the shell's word, and as split at every blank", () => {
  const onPath = block(`PATH=tools${NBSP}x lint`).onPath;
  assertEquals([onPath.includes(`tools${NBSP}x`), onPath.includes("tools")], [true, true]);
});

Deno.test("a line holding a blank only PowerShell reads is read in both ways", () => {
  assertEquals(shellSegments(`echo a${NBSP}b`), [["echo", `a${NBSP}b`], ["echo", "a", "b"]]);
});

Deno.test("a carriage return before a newline belongs to the line's end", () => {
  for (
    const text of [
      "npm test\nlint",
      "path=(tools\n bin)\nlint",
      "a >| out\nb # x\n",
      "case $x in\n a) npm test ;;\nesac\n",
    ]
  ) {
    assertEquals(shellSegments(text.replaceAll("\n", "\r\n")), shellSegments(text), text);
  }
});

Deno.test("a line read on its own, under an array a comment opens, is read in both ways too", () => {
  for (const line of [`>out${CR}x npm test`, `FOO=1${CR}x npm test`, `FOO=1${NBSP}x npm test`]) {
    const found = block(`# x=(\n${line}`);
    assertEquals(found.paths.includes("package.json"), true, JSON.stringify(line));
  }
});
