import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { LOADER_NAMES, onlyAssignments, START_NAMES } from "../../src/domain/sourced_files.ts";

/**
 * A file a command runs in its own process carries its PATH, functions and aliases back into that
 * command. One named as a constant path from the project is handed to the caller to read; any
 * other makes the reading not whole.
 */

const enc = (s: string) => new TextEncoder().encode(s);
const none = (_path: string) => false;
const json = (value: unknown) => enc(JSON.stringify(value));
const hooks = (hook: Record<string, unknown>) => ({ Stop: [{ hooks: [hook] }] });
const read = (command: string) =>
  commandPaths(".claude/settings.json", json({ hooks: hooks({ type: "command", command }) }), none);
/** Whether `command` is read whole, and the files it hands the caller. */
const carried = (command: string) => [read(command).whole, read(command).sourced];

Deno.test("each form naming a repository file hands it to the caller, the reading still whole", () => {
  const forms: [string, string][] = [
    [". ./env.sh && lint", "env.sh"],
    ["source tools/env.sh; lint", "tools/env.sh"],
    ["source -- ./env.sh; lint", "env.sh"],
    ["bash --rcfile ./rc.sh scripts/x.sh", "rc.sh"],
    ["bash --init-file=./rc.sh scripts/x.sh", "rc.sh"],
    ["BASH_ENV=./env.sh bash scripts/x.sh", "env.sh"],
    ["ENV=./env.sh lint", "env.sh"],
  ];
  for (const [command, file] of forms) assertEquals(carried(command), [true, [file]], command);
});

/** The forms that carry a file over without naming one of the repository. */
const NO_FILE = [
  ". ~/.cargo/env; lint",
  "source env.sh; lint",
  'source "$VENV/bin/activate"; lint',
  ". /etc/profile; lint",
  ". ../outside.sh; lint",
  "source",
  "bash --rcfile ~/.rc scripts/x.sh",
  "Import-Module PSReadLine; lint",
  "Import-Module -Force; lint",
  "using module Tools",
  "call env.bat",
  "BASH_ENV=$HOME/.env bash scripts/x.sh",
  "BASH_ENV+=./env.sh bash scripts/x.sh",
  "ZDOTDIR=./z zsh scripts/x.zsh",
  "HOME=. lint",
  "XDG_CONFIG_HOME=./cfg lint",
  "export ENV=env.sh; lint",
  "$env:HOME = 'x'; lint",
  "cd sub && . ./env.sh && lint",
];

Deno.test("a form naming no repository file is not read whole", () => {
  const kept = NO_FILE.filter((command) => read(command).whole);
  assertEquals(kept, []);
  assertEquals(read("cd sub && . ./env.sh && lint").sourced, []);
});

/** The variables that bring in code a command's text does not name, each of both lists. */
const NAMES = [...START_NAMES, ...LOADER_NAMES];
const BINDINGS = [
  (n: string) => `read ${n} < .x; lint`,
  (n: string) => `for ${n} in ./x; do lint; done`,
  (n: string) => `printf -v ${n} ./x; lint`,
  (n: string) => `declare -n r=${n}; r=./x; lint`,
  (n: string) => `mapfile -t ${n} < .x; lint`,
  (n: string) => `getopts a ${n}; lint`,
  (n: string) => `export ${n}; lint`,
  (n: string) => `local ${n}[0]=./x; lint`,
];

Deno.test("a start-up, cd or loader variable bound without an assignment is not read whole", () => {
  const forms = NAMES.flatMap((n) => BINDINGS.map((bind) => bind(n)));
  assertEquals(forms.filter((command) => read(command).whole), []);
});

Deno.test("a cd or loader variable set, or one PowerShell's tokenizer spells, is not read whole", () => {
  const set = [
    "CDPATH=./tools; cd bin && lint",
    "cdpath=(tools); cd bin && lint",
    "LD_LIBRARY_PATH=./lib lint",
    "GIT_EXEC_PATH=./git lint",
    "fpath=(./fns); lint",
    "${env:ZDOTDI`R} = 'tools'; lint",
    ": ${CDPATH:=tools}; cd bin && ./lint",
    "set -a; : ${BASH_ENV:=./x}; bash -c lint",
  ];
  assertEquals(set.filter((command) => read(command).whole), []);
});

Deno.test("a name only like a start-up one, or `env`'s own option, is read whole", () => {
  assertEquals(["env -i lint", "HOME_BIN=x lint", "env lint"].filter((c) => !read(c).whole), []);
});

/** The forms that run a PowerShell or batch file in the caller's session or process. */
const WINDOWS_CARRIED = [
  "./tools/env.ps1; lint",
  "& .\\tools\\env.ps1; lint",
  ". ./tools/env.ps1; lint",
  "source tools/env.psm1; lint",
  "Import-Module ./tools/m.psm1; lint",
  "using module ./tools/m.psm1",
  "call tools\\env.bat && lint",
  "call tools\\env && lint",
  "tools/env.cmd && lint",
];

Deno.test("a carried PowerShell or batch file is never read whole, nor handed to the caller", () => {
  const read_ = WINDOWS_CARRIED.map((command) => [command, ...carried(command)]);
  assertEquals(read_.filter(([, whole, files]) => whole || (files as string[]).length > 0), []);
});

Deno.test("a path a Windows shell completes with an extension is carried, and its siblings judged", () => {
  const windows = ["pwsh -c './tools/env; lint'", "powershell -Command '. ./tools/env; lint'"];
  assertEquals(windows.filter((command) => read(command).whole), []);
  const shell = { type: "command", shell: "powershell", command: ". ./tools/env; lint" };
  const hook = commandPaths(".claude/settings.json", json({ hooks: hooks(shell) }), none);
  assertEquals([hook.whole, hook.sourced], [false, []]);
  const paths = read("./tools/env; lint").paths;
  assertEquals(
    ["ps1", "psm1", "bat", "cmd", "exe", "com"].every((e) => paths.includes(`tools/env.${e}`)),
    true,
  );
  assertEquals(carried(". ./tools/env && lint"), [true, ["tools/env"]]);
});

Deno.test("a script run in a process of its own carries nothing back", () => {
  assertEquals(carried("pwsh -NoProfile -File ./tools/x.ps1"), [true, []]);
  assertEquals(carried("bash ./tools/x.sh"), [true, []]);
});

Deno.test("a start-up variable set in a config's environment carries over too", () => {
  const settings = (env: Record<string, string>) =>
    commandPaths(".claude/settings.json", json({ env }), none);
  const bashEnv = settings({ BASH_ENV: "./env.sh" });
  assertEquals([bashEnv.whole, bashEnv.sourced], [true, ["env.sh"]]);
  for (const key of ["ZDOTDIR", "HOME", "XDG_CONFIG_HOME", "bash_env"]) {
    assertEquals(settings({ [key]: "~/x" }).whole, false, key);
  }
  // A server run from a folder of its own reads a relative path from there.
  const server = { command: "bash", args: ["-c", ". ./env.sh && serve"] };
  const mcp = (s: object) => commandPaths(".mcp.json", json({ mcpServers: { s } }), none);
  assertEquals([mcp(server).whole, mcp(server).sourced], [true, ["env.sh"]]);
  const moved = mcp({ ...server, cwd: "srv" });
  assertEquals([moved.whole, moved.sourced], [false, []]);
  assertEquals(read("env -C sub bash -c '. ./env.sh && lint'").whole, false);
});

/** Files of assignments of constants, `$PATH` or the project's variable. */
const ASSIGNMENTS = [
  "",
  "# tools",
  'export PATH="./bin:$PATH"',
  "PATH=${CLAUDE_PROJECT_DIR}/bin:${PATH}",
  "export NODE_ENV=production",
  "LABEL='a b'",
  "﻿X=1\r\nY=2",
];

/** Files holding anything else: a command, a source, a value built, a start-up name. */
const NOT_ASSIGNMENTS = [
  "lint",
  ". ./more.sh",
  "source ./env.sh",
  'export PATH="$HOME/bin:$PATH"',
  "PATH=$(pwd)/bin",
  "PATH=`pwd`/bin",
  "PATH=~/bin:$PATH",
  "alias lint=./x",
  "lint() { ./x; }",
  "hash -p ./x lint",
  "X=1; lint",
  "X=a b",
  "export BASH_ENV=./x",
  "ZDOTDIR=./z",
  "export PATH",
  'X="$PATHX"',
];

Deno.test("a file of assignments of constants, PATH or the project's variable is all one may carry", () => {
  assertEquals(ASSIGNMENTS.filter((t) => !onlyAssignments(t)), []);
  assertEquals(NOT_ASSIGNMENTS.filter(onlyAssignments), []);
});
