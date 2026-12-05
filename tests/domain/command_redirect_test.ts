import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { onPathTargets } from "../../src/domain/command_search_path.ts";
import { programAt } from "../../src/domain/command_program.ts";
import { pathIndex } from "../../src/domain/path_index.ts";
import { shellSegments } from "../../src/domain/shell_words.ts";

/**
 * A redirect hides no program, wherever it is written: its file descriptor and the one word it is
 * aimed at go to the end of the command it redirects, and the `&`, `|` or `!` of its operator
 * starts no command. A word that is no descriptor (quoted, escaped, apart from its operator, or
 * holding more than digits) stays where it is.
 */

const enc = (s: string) => new TextEncoder().encode(s);
/** A slash command's ```! block: read through the shell's words alone. */
const block = (command: string) =>
  commandPaths(".claude/commands/c.md", enc(`\`\`\`!\n${command}\n\`\`\`\n`), () => false);
/** The programs a bare name runs from the folders `command` puts on PATH, among `held`. */
const tried = (command: string, held: string[]) => {
  const found = block(command);
  const index = pathIndex(held.map((path) => ({ path, kind: "blob" as const })));
  const on = { folders: found.onPath, programs: found.programs };
  return onPathTargets(on, [index], { whole: true }).sort();
};
/** The word at the program's place of each command `command` holds. */
const programs = (command: string) =>
  shellSegments(command).map((words) => words[programAt(words)]);

const REDIRECTS = [
  "2>&1",
  ">&2",
  "1>&2",
  "<&-",
  ">&-",
  "<> f",
  ">>out",
  "&>out",
  "&>>out",
  "10>out",
  ">| f",
  ">! f",
  "<<<x",
  "2>/dev/null >out <in",
];

Deno.test("a redirect before a command leaves its runner's manifest named, and the reading whole", () => {
  for (const redirect of REDIRECTS) {
    const found = block(`${redirect} npm run build`);
    assertEquals([found.paths.includes("package.json"), found.whole], [true, true], redirect);
  }
  for (const command of ["<<EOF npm run build\nbody\nEOF", "2>&1 exec npm run build"]) {
    const found = block(command);
    assertEquals([found.paths.includes("package.json"), found.whole], [true, true], command);
  }
});

Deno.test("a redirect's words go to the end of its command, in the order written", () => {
  assertEquals(shellSegments("2>/dev/null >out <in npm run build"), [
    ["npm", "run", "build", "2", "/dev/null", "out", "in"],
  ]);
  assertEquals(shellSegments("npm 2>x run build"), [["npm", "run", "build", "2", "x"]]);
  assertEquals(block("npm 2>x run build").paths.includes("package.json"), true);
});

Deno.test("a redirect before a dot command leaves the file it sources read", () => {
  for (const command of [">&2 . ./env.sh", "2>/dev/null . ./env.sh", "2>&1 . ./env.sh"]) {
    const found = block(command);
    assertEquals([found.sourced, found.whole], [["env.sh"], true], command);
  }
});

Deno.test("a redirect before or after an assignment leaves the folder it puts on PATH tried", () => {
  for (const command of ["2>/dev/null PATH=tools lint", "PATH=tools 2>/dev/null lint"]) {
    assertEquals(tried(command, ["tools/lint"]), ["tools/lint"], command);
  }
});

Deno.test("a word that is no file descriptor stays a program", () => {
  assertEquals(programs('"2">x lint'), ["2"]);
  assertEquals(programs("\\2>x lint"), ["\\2"]);
  assertEquals(programs("2 >x lint"), ["2"]);
  assertEquals(programs("lint2>x"), ["lint2"]);
  assertEquals(tried("PATH=tools2>/dev/null lint", ["tools2/lint"]), ["tools2/lint"]);
});

Deno.test("a redirect from a named descriptor leaves the reading not whole", () => {
  assertEquals(block("{fd}>f npm run build").whole, false);
});

Deno.test("a process substitution a redirect is aimed at is a group of its own: not whole", () => {
  for (const command of ["> >(tee log) npm run build", "< <(gen) npm run build"]) {
    const found = block(command);
    assertEquals([found.paths.includes("package.json"), found.whole], [true, false], command);
  }
  assertEquals(programs("> >(tee log) npm run build"), ["tee", "npm"]);
  assertEquals(programs("< <(gen) npm run build"), ["gen", "npm"]);
});

Deno.test("after a duplication a separator still starts a command", () => {
  for (const command of ["a 2>&1|b", "a >&2&& b", "a 2>&1& b"]) {
    assertEquals(programs(command), ["a", "b"], command);
  }
});

Deno.test("a `<` or `>` in a comment redirects nothing, and a comment ends at its line's end", () => {
  assertEquals(shellSegments("<#c#>$env:Path = 'tools'"), [["#c#", "$env:Path", "=", "tools"]]);
  assertEquals(block("<#c#>$env:Path = 'tools'").onPath.includes("tools"), true);
  assertEquals(shellSegments("# x >y\n2>&1 lint"), [["#", "x", "y"], ["lint", "2", "1"]]);
});

Deno.test("a line using a redirect form POSIX lacks is read in POSIX's reading too", () => {
  for (const command of [">! npm test", ">>! /dev/null npm test", "a &>/dev/null npm test"]) {
    const found = block(command);
    assertEquals([found.paths.includes("package.json"), found.whole], [true, true], command);
  }
  assertEquals(programs(">>! /dev/null npm test"), ["npm", "/dev/null"]);
  assertEquals(programs("a &>/dev/null npm test"), ["a", "a", "npm"]);
});

Deno.test("a descriptor of more than one digit is a program in POSIX's reading", () => {
  const held = ["tools/10", "tools/npm"];
  assertEquals(tried("PATH=tools 10>/dev/null npm test", held), held);
  assertEquals(programs("PATH=tools 10>/dev/null npm test"), ["npm", "10"]);
});

Deno.test("a command of redirects alone is a command of its own, wherever it is", () => {
  assertEquals(shellSegments(">x; lint"), [["x"], ["lint"]]);
  assertEquals(shellSegments("lint; >x"), [["lint"], ["x"]]);
});
