import { assert, assertEquals } from "@std/assert";
import { instructionsRow, missing, notRead } from "./instruction_row.ts";
import { RUNNERS } from "../../src/domain/command_runners.ts";
import { WRAPPERS } from "../../src/domain/command_program.ts";
import { HANDS_CODE } from "../../src/domain/assembled_code.ts";

/**
 * What the instruction class does not read is stated in its row of `phases/script-gate.md`'s class
 * table, so a user knows which change a trusted verdict does not cover. Each limit is pinned on the
 * row as the bundle ships it, against the code that sets it where the code holds a list.
 */

/**
 * The runners the row names: each code span of its runner limit, up to the `;` that ends it, the
 * manifests in parentheses aside.
 */
function runnersNamed(limits: string): string[] {
  const lead = "the manifest of a runner other than ";
  const start = limits.indexOf(lead);
  assert(start >= 0, limits);
  const clause = limits.slice(start + lead.length, limits.indexOf(";", start));
  return [...clause.replace(/\([^)]*\)/g, "").matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort();
}

/** The code spans of the parenthesis that follows `lead` in the row. */
function namedAfter(lead: string): string[] {
  const row = instructionsRow();
  const start = row.indexOf(lead);
  assert(start >= 0, lead);
  const clause = row.slice(start + lead.length, row.indexOf(")", start + lead.length));
  return [...clause.matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort();
}

Deno.test("the row names exactly the wrappers whose program is read, and the programs handed code", () => {
  assertEquals(namedAfter("past each wrapper it knows ("), [...WRAPPERS.keys()].sort());
  assertEquals(namedAfter("to a program that hands a shell code ("), [...HANDS_CODE.keys()].sort());
  const row = instructionsRow();
  assert(row.includes("an option it does not know read both as a flag and as taking a value"), row);
  assert(row.includes("in every spelling (a cluster, a glued value, a long name's unique"), row);
  assert(row.includes("and a shell's code `xargs` fills (`xargs -I% sh -c 'tools/%'`"), row);
  assert(row.includes("a wrapper that clears the environment leaves the program to find"), row);
});

Deno.test("the row names exactly the runners whose manifest is read, and says no other's is", () => {
  assertEquals(runnersNamed(notRead()), [...RUNNERS.keys()].sort());
});

Deno.test("the row names the commands a skill, an agent or a slash command holds", () => {
  const row = instructionsRow();
  assert(row.includes("one a skill's, an agent's or a slash command's frontmatter declares"), row);
  assert(row.includes("a skill's or a slash command's `` !`…` `` span"), row);
  assert(row.includes("span or ```` ```! ```` block (an agent's file runs neither)"), row);
  assert(row.includes("or a skill's or a slash command's `allowed-tools` grants"), row);
  assert(
    row.includes("nested in one read as one of its own (a `$(…)`, a backquote, `bash -c"),
    row,
  );
});

const PATH_PHRASES = [
  "each program a command names by name alone in each folder a judged",
  "so the one a wrapper runs too (`timeout 30 lint`, `bash -c 'lint'`)",
  "bare or with a Windows extension (`lint.cmd`)",
  "`PATH` folder that holds any expansion but `$PATH` and that variable",
  "(`$T/bin`, `${X:+…}`, `$(…)`) or a variable past its start",
  "(`./tools/$OS/bin`) under a key or a word spelled `PATH`",
  "as is an empty element (`:tools`, `tools::$PATH`) but for the",
  "a key `path` in any letter case of an `env` object or of Codex's",
  "`$CLAUDE_PROJECT_DIR` or `${CLAUDE_PROJECT_DIR}`, alone or before a `/`",
  "while no judged source spells that name another way",
  "binds a variable through `eval`, an expansion, a name reference or a program",
  "a path with `..` after a variable (`tools/$OS/../run.sh`)",
];
const PATH_PHRASES_LIMITS = [
  "such a folder under another spelling (a key `path`",
  "the folders a shell puts on `PATH` before the session starts",
  "`.envrc`'s `PATH_add`, mise's configuration",
];

Deno.test("the row names the programs on a judged PATH, and the PATH a shell builds as a limit", () => {
  assertEquals(missing(instructionsRow(), PATH_PHRASES), []);
  assertEquals(missing(notRead(), PATH_PHRASES_LIMITS), []);
});

Deno.test("the row states what a command's targets leave unread", () => {
  const limits = notRead();
  assert(limits.includes("a folder a command names (`node server/`)"), limits);
  assert(limits.includes("what a file a command runs itself sources or runs"), limits);
  assert(limits.includes("a path whose file name is a variable alone (`scripts/$NAME`)"), limits);
  assert(limits.includes("or that names no folder before a variable (`$NAME.sh`)"), limits);
});

Deno.test("the row says how each harness reads a `$` in a value that sets the environment", () => {
  const row = instructionsRow();
  assert(row.includes("a value Claude Code's settings `env` holds (copied as typed"), row);
  assert(
    row.includes("or an MCP server's `env` in `.codex/config.toml` (whose reading Codex"),
    row,
  );
  assert(row.includes("when it holds a `$`, a backquote, a `~` or a `%`"), row);
  assert(
    row.includes("(where only `${VAR}` is expanded, from Claude Code's own environment)"),
    row,
  );
  assert(row.includes("when it holds anything but an exact `${PATH}`"), row);
  assert(row.includes("looked up both expanded and as written (`$PATH` copied as typed"), row);
});

const ASSEMBLED_PHRASES = [
  "a program named by an expansion or a pattern (`$CMD`, `./bin/l?nt`)",
  "handed to `eval`, a shell's `-c`, PowerShell's `-Command` or `cmd /c`",
  "or held by a word read as a command line, a quoted sentence holding",
  "(no script, `-s`, `-`, `/dev/stdin`, a heredoc or a here-string)",
  "a process substitution (`<(…)`, `>(…)`, `=(…)`)",
  "(`read PATH`, `for PATH in`, `printf -v PATH`, `set -x PATH`",
  "a binder whose name holds an expansion, or a name reference",
  "or an element of it, `declare PATH[0]=…`, or a default an expansion",
  "(a hook's `matcher`, a server's `url`, `cwd` or `headers`, an",
  "such a key is known at its place in each config, and the same key",
];
const ASSEMBLED_PHRASES_LIMITS = [
  "the code `python -c`, `node -e` or `perl -e` is handed",
  "a program the check does not know as a wrapper (it runs a command",
  "`find -exec`, `parallel`, `npx -c`, `sg`, macOS `script file cmd`",
];

Deno.test("the row names code a command assembles while it runs, and PATH bound otherwise", () => {
  assertEquals(missing(instructionsRow(), ASSEMBLED_PHRASES), []);
  assertEquals(missing(notRead(), ASSEMBLED_PHRASES_LIMITS), []);
});

Deno.test("the row names the search paths and env values whose code it does not read", () => {
  const limits = notRead();
  assert(
    limits.includes("own search path (`PYTHONPATH`, `NODE_PATH`, `PERL5LIB`, `RUBYLIB`)"),
    limits,
  );
  assert(
    limits.includes("(`GIT_SSH_COMMAND`, `GIT_EDITOR`, `GIT_PAGER`, `GIT_CONFIG_KEY_n`"),
    limits,
  );
  assert(
    limits.includes("judged only when its path is a constant (`LD_PRELOAD=./$LIB/x.so`"),
    limits,
  );
});

const CARRIED_PHRASES = [
  "(`.` or `source`, `--rcfile` or `--init-file`, a `.ps1` or `.psm1`",
  "a `.bat` or `.cmd` run or `call`ed, `BASH_ENV` or `ENV`)",
  "or `ZDOTDIR`, `HOME` or `XDG_CONFIG_HOME` set",
  "`CDPATH` (zsh's `cdpath`) or a folder a loader, git or zsh finds code",
  "`FPATH`, bash's `BASH_LOADABLES_PATH`, zsh's `module_path` or `MODULE_PATH`)",
  "or the program zsh runs for a command of redirects alone (`NULLCMD`, `READNULLCMD`)",
  "set, appended to or bound without an assignment (`read HOME`",
  "a repository file named by a constant path from the project",
  "that is not a PowerShell or batch file, which is never read whole",
  "each file a Windows shell may run for a constant path written with no",
  "read at HEAD and at the tip for the `PATH` it sets when each of its",
  "the one target read for its text rather than judged by its bytes",
  "(a virtualenv's `activate`, nvm's or cargo's environment)",
  "so names its config on every merge",
  "or names a shell anywhere among its words, read as one reading its",
  "(`command -v bash`, `lint --shell bash`), so names its config",
];

Deno.test("the row names the files a command runs in its own process, the one read, and its cost", () => {
  assertEquals(missing(instructionsRow(), CARRIED_PHRASES), []);
});
