import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { onPathTargets } from "../../src/domain/command_search_path.ts";
import { programsAt } from "../../src/domain/command_program.ts";
import { pathIndex } from "../../src/domain/path_index.ts";
import { shellSegments } from "../../src/domain/shell_words.ts";

/**
 * A command after a `case` pattern is read as a command: its program, its runner's manifest and
 * the files it carries are read as anywhere else. A word a redirect is aimed at stays in the
 * command it redirects. A word between `case` and the `)` of its pattern may be read as a
 * program: the reading names too much, never too little.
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

/** Whether `command` names `./x.sh`, and reads it at a program's place. */
const runsScript = (command: string) => [
  block(command).paths.includes("x.sh"),
  shellSegments(command).some((words) => programsAt(words).some((at) => words[at] === "./x.sh")),
];

Deno.test("a program a text the shell reads as no case on that line runs is read as a program", () => {
  for (
    const command of [
      "cat <<EOF\ncase x in\nEOF\n(./x.sh)",
      "# note; case x in\n(./x.sh)",
      "case $x { a) b;; }; (./x.sh)",
      "case $x in\na)\n(./x.sh)\n;;\nesac",
      "case $x in\na|./x.sh) b ;; esac",
      "case x in\n./x.sh",
      "case x in a) b ;; c|./x.sh) d",
      "case x in a) b; ./x.sh",
      "env case x in a|./x.sh) b ;; esac",
      "CI=1 case x in a|./x.sh) b ;; esac",
    ]
  ) {
    assertEquals(runsScript(command), [true, true], command);
  }
});

Deno.test("a program in a branch's body is read as a program, after any end of a branch", () => {
  for (
    const command of [
      "case $x in a) (./x.sh) ;; esac",
      "case $x in a) b | ./x.sh ;; esac",
      "case $x in a) b ;& c) ./x.sh ;; esac",
      "case $x in a) b ;;& c) ./x.sh ;; esac",
      "case $x in a) b ;| c) ./x.sh ;; esac",
    ]
  ) {
    assertEquals(runsScript(command), [true, true], command);
  }
});

Deno.test("a `)` closing no `(` starts a command at the next word, after a word `case` too", () => {
  assertEquals(shellSegments("echo case; a | b) c"), [["echo", "case"], ["a"], ["b"], ["c"]]);
});

/** Whether `command` names its runner's manifest, or tries `lint` as a program. */
const runs = (command: string) => {
  const found = block(command);
  return found.paths.includes("package.json") || found.programs.includes("lint");
};

Deno.test("a program after a word that reads as `case` or `esac` is read as a program", () => {
  for (
    const command of [
      "case y in *) noglob case x in ; npm test ;; b) c ;; esac ; noglob esac",
      "( noglob case x in ; npm test ) ; noglob esac # )",
      '( "case" x in a | npm run build ) ; "esac"',
      '( >x case y in a | npm run build ) ; "esac"',
      "case $x in *.ts|*.js) npm run build ;; esac",
      "for f in a; do case $f in *.ts|*.js) lint ;; esac; done",
      "case $a in x) case $b in *.ts|*.js) lint ;; esac ;; esac",
      "case $x in @(*.ts|*.js)) lint ;; esac",
    ]
  ) {
    assertEquals(runs(command), true, command);
  }
});
