import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { onPathTargets } from "../../src/domain/command_search_path.ts";
import { pathIndex } from "../../src/domain/path_index.ts";
import { shellSegments } from "../../src/domain/shell_words.ts";

/**
 * A command after a `case` pattern is read as a command: its program, its runner's manifest and
 * the files it carries are read as anywhere else. A word a redirect is aimed at stays in the
 * command it redirects.
 */

const enc = (s: string) => new TextEncoder().encode(s);
/** A slash command's ```! block: read through the shell's words alone. */
const block = (command: string) =>
  commandPaths(".claude/commands/c.md", enc(`\`\`\`!\n${command}\n\`\`\`\n`), () => false);

Deno.test("a command after a case pattern names its runner's manifest", () => {
  for (
    const command of ["case $x in *) npm run build ;; esac", "case $x in\n a) npm test ;;\nesac"]
  ) {
    const found = block(command);
    assertEquals([found.paths.includes("package.json"), found.whole], [true, true], command);
  }
});

Deno.test("a command on a line after one a comment opens an array on names its runner's manifest", () => {
  for (const command of ["# x=(\nnpm run build", "path=(tools # (\n bin)\nnpm run build"]) {
    assertEquals(block(command).paths.includes("package.json"), true, command);
  }
});

Deno.test("a command after a case pattern carries the file it sources", () => {
  const found = block("case $x in *) . ./env.sh ;; esac");
  assertEquals([found.sourced, found.whole], [["env.sh"], true]);
});

Deno.test("a quoted or escaped `)` is part of its pattern, and the command after it is read", () => {
  for (
    const command of ['case ")" in ")") npm test ;; esac', "case ')' in \\)) npm test ;; esac"]
  ) {
    assertEquals(block(command).paths.includes("package.json"), true, command);
  }
});

Deno.test("a word after a redirect stays in the command it redirects", () => {
  assertEquals(shellSegments('(cd x && make) > "$LOG"'), [["cd", "x"], ["make", "$LOG"]]);
  assertEquals(shellSegments('(a) 2>"$e"'), [["a", "2", "$e"]]);
  for (const command of ['(cd x; lint) > "$f"', '(a) 2>"$e"', '(cd x && make) > "$LOG"']) {
    assertEquals(block(command).whole, true, command);
  }
});

Deno.test("a pattern after a `|` that holds a glob is read as a command's program: not whole", () => {
  assertEquals(block("case $x in *.ts|*.js) lint ;; esac").whole, false);
});

Deno.test("an assignment-shaped pattern only adds its folder to PATH", () => {
  const found = block("PATH=bin:$PATH; case $x in a|PATH=docs) lint ;; esac");
  const held = pathIndex(
    ["bin/lint", "docs/lint"].map((path) => ({ path, kind: "blob" as const })),
  );
  const on = { folders: found.onPath, programs: found.programs };
  assertEquals(onPathTargets(on, [held], { whole: true }).sort(), ["bin/lint", "docs/lint"]);
});
