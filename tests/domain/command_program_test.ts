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

Deno.test("an option's effect holds in every spelling of it", () => {
  const spelled = [
    "xargs -rI% %",
    "xargs -0IX X",
    "xargs --repl=X X",
    'env --split="$X"',
    "xargs -Z lint",
  ];
  assertEquals(kept(spelled), []);
  for (const command of ["env -P ./bin lint", "env -iP ./bin lint", "env -vP ./bin lint"]) {
    assertEquals(read(command).onPath.includes("bin"), true, command);
  }
});

Deno.test("a wrapper is known in any letter case and by any path to it", () => {
  const spelled = [
    '../../../usr/bin/env "$X"',
    '~root/../../usr/bin/env "$X"',
    'Env "$X"',
    'SUDO -u u "$X"',
    './tools/env "$X"',
    'C:\\Windows\\System32\\nice.EXE "$X"',
  ];
  assertEquals(kept(spelled), []);
});

Deno.test("code a shell is handed through xargs, which xargs fills, is not read whole", () => {
  const filled = ["ls tools/hooks | xargs -I% sh -c 'tools/hooks/%'", "ls | xargs sh -c"];
  assertEquals(kept(filled), []);
  assertEquals(kept(["ls | xargs sh -c lint"]).length, 1);
});

Deno.test("a wrapper running a program named as written is read whole", () => {
  const plain = ["timeout 5 lint", "env CI=1 nice -n 5 lint", "trap lint EXIT", "command -v lint"];
  assertEquals(plain.filter((c) => !read(c).whole), []);
});

/** Each spelling of an option that clears the environment, or unsets PATH. */
const CLEARING = [
  "env -i bash -c lint",
  "env - lint",
  "exec -c lint",
  "env -vi bash -c lint",
  "exec -lc bash -c lint",
  "env --ignore-env bash -c lint",
  "env -uPATH bash -c lint",
  "env --unset=PATH bash -c lint",
  "env -Z bash -c lint",
];

Deno.test("a wrapper that clears the environment puts the project's folder on PATH", () => {
  assertEquals(kept(["env -i bash -c lint", "exec -lc bash -c lint"]).length, 2);
  for (const command of CLEARING) {
    const found = read(command);
    assertEquals(found.onPath.includes(""), true, command);
  }
});

Deno.test("a runner a wrapper runs reads its manifest", () => {
  const runs = [["timeout 5 make", "Makefile"], ["nice -n 5 npm test", "package.json"], [
    "sudo -u ci just",
    "justfile",
  ], ["NPM test", "package.json"]];
  for (const [command, manifest] of runs) {
    assertEquals(read(command).paths.includes(manifest), true, command);
  }
});

Deno.test("each place a wrapper may leave its program is a candidate", () => {
  assertEquals(programsAt(["timeout", "5", "lint"]), [2]);
  assertEquals(programsAt(["sudo", "--weird", "v", "lint"]), [2, 3]);
  assertEquals(programsAt(["command", "-v", "lint"]), []);
  assertEquals(programsAt(["CI=1", "if", "lint"]), [2]);
  assertEquals(programsAt(["./tools/env", "x"]), [0, 1]);
});
