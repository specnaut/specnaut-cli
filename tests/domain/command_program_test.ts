import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { programsAt } from "../../src/domain/command_program.ts";

/**
 * The program a command runs is read past the lead words and the wrappers that run the next word
 * (`env`, `exec`, `timeout`, `sudo`, `xargs`…), through their options and leading operands, and
 * code a program is handed (`trap`, `watch`, `su -c`, `env -S`) is read as code: a program or code
 * named by an expansion there is not read whole.
 */

const enc = (s: string) => new TextEncoder().encode(s);
const none = (_path: string) => false;
const hook = (command: string) =>
  enc(JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } }));
const read = (command: string) => commandPaths(".claude/settings.json", hook(command), none);
const kept = (commands: readonly string[]) => commands.filter((c) => read(c).whole);

const WRAPPED = [
  'env -i "$X"',
  "env -u N $X",
  "env -P ./bin $X",
  'exec -a n "$X"',
  'command -- "$X"',
  "time -p $X",
  "builtin $X",
  "timeout 5 $X",
  "nohup $X",
  "nice -n 5 $X",
  "sudo -u u $X",
  "xargs -I{} {}",
  "flock /tmp/l $X",
  "/usr/bin/timeout -- 5 $X",
  "coproc $X",
  "noglob $X",
];

Deno.test("the program a wrapper runs, named by an expansion, is not read whole", () => {
  assertEquals(kept(WRAPPED), []);
});

/** Options the table knows and options it does not, each before the program. */
const OPTIONED = [
  'sudo -E -u u "$T"',
  "xargs -r -n 1 $X",
  "flock -x -n /tmp/l $X",
  "timeout -v -s KILL 5 $X",
  "xargs -I X X",
  "sudo --weird v $X",
  "sudo --weird -u u $X",
  "env --chdir=web -- $X",
];

Deno.test("options a wrapper takes, known or not, are read past, each with its value", () => {
  assertEquals(kept(OPTIONED), []);
});

Deno.test("code a program is handed, built from an expansion, is not read whole", () => {
  const handed = [
    'trap "$X" EXIT',
    "watch $X",
    'su -c "$X" u',
    'script -c "$X"',
    'flock f -c "$X"',
    'env -S "$X"',
    'env --split-string="$X lint"',
    'runuser --command="$X" u',
  ];
  assertEquals(kept(handed), []);
});

Deno.test("a wrapper running a program named as written is read whole", () => {
  const plain = ["timeout 5 lint", "env CI=1 nice -n 5 lint", "trap lint EXIT", "command -v lint"];
  assertEquals(plain.filter((c) => !read(c).whole), []);
});

Deno.test("a wrapper that clears the environment puts the project's folder on PATH", () => {
  for (const command of ["env -i bash -c lint", "env - lint", "exec -c lint"]) {
    const found = read(command);
    assertEquals([found.whole, found.onPath.includes("")], [true, true], command);
  }
});

Deno.test("a runner a wrapper runs reads its manifest", () => {
  for (const command of ["timeout 5 make", "nice -n 5 npm test", "sudo -u ci make"]) {
    const paths = read(command).paths;
    assertEquals(paths.includes("Makefile") || paths.includes("package.json"), true, command);
  }
});

Deno.test("each place a wrapper may leave its program is a candidate", () => {
  assertEquals(programsAt(["timeout", "5", "lint"]), [2]);
  assertEquals(programsAt(["sudo", "--weird", "v", "lint"]), [2, 3]);
  assertEquals(programsAt(["command", "-v", "lint"]), []);
  assertEquals(programsAt(["CI=1", "if", "lint"]), [2]);
  assertEquals(programsAt(["./tools/env", "x"]), [0]);
});
