import { assignmentOf, programAt } from "./command_program.ts";
import { climb } from "./project_path.ts";
import { READ_AS_WRITTEN } from "./project_variable.ts";
import { psReadings } from "./powershell_text.ts";
import { namesOtherwise } from "./variable_binders.ts";
import { isPowerShell, shellOf } from "./shell_launch.ts";

/**
 * The files a command runs in its own process, whose PATH, functions and aliases carry back into
 * it: a POSIX shell's `.` or `source`, bash's `--rcfile` and `--init-file`, a PowerShell script run
 * in the session (`.ps1` or `.psm1` called, dot-sourced or by its path, `Import-Module`, `using
 * module`), a batch file (`.bat` or `.cmd`, by its path or through `call`), and the file a variable
 * names for a shell to read at its start (`BASH_ENV`, `ENV`), or the folders it reads its start-up
 * files from (`ZDOTDIR`, `HOME`, `XDG_CONFIG_HOME`), set on a command or in a config's environment,
 * or bound otherwise than by an assignment (`read HOME`, `export ZDOTDIR`, `declare -n r=ENV`).
 * So are the folders `cd` searches (`CDPATH`) and the names code is found by (`LOADER_NAMES`).
 *
 * Each makes the reading not whole, but for a POSIX file of the repository named as a constant path
 * from the project (`./env.sh`, `tools/env.sh`), never a PowerShell or batch one: its bytes are
 * read at HEAD and at the tip (`instruction_commands.ts`), and it is whole when every line of it is
 * blank, a comment, or an assignment of a constant, `$PATH` or the project's variable
 * (`onlyAssignments`). Anything else may define a function, an alias or a hashed path that a bare
 * name then runs, which no reading of PATH gives. A `pwsh -File` script runs in a process of its
 * own, and carries nothing back.
 */

/** What the commands of a group carry over: whether one is not read whole, the files to read. */
export type Carried = { unread: boolean; readonly files: string[] };

/**
 * The variables a shell reads its start-up from: the files `BASH_ENV` and `ENV` name, and the
 * folders it reads its start-up files from. The one list every test of them is built from.
 */
export const START_NAMES: readonly string[] =
  "BASH_ENV ENV ZDOTDIR HOME XDG_CONFIG_HOME CDPATH cdpath".split(" ");
/**
 * What a loader, git, bash or zsh finds code by that the text does not hold: the folders of a
 * library, a `git-<sub>` program, a zsh function or module, a bash builtin; and the program zsh
 * runs for a command of redirects alone (`NULLCMD`, `READNULLCMD`). A closed set, unlike the
 * module paths of interpreters, which the docs state as a limit.
 */
export const LOADER_NAMES: readonly string[] = `LD_LIBRARY_PATH LD_AUDIT DYLD_LIBRARY_PATH
  DYLD_FALLBACK_LIBRARY_PATH DYLD_FRAMEWORK_PATH DYLD_FALLBACK_FRAMEWORK_PATH GIT_EXEC_PATH FPATH
  fpath BASH_LOADABLES_PATH module_path MODULE_PATH NULLCMD READNULLCMD`.split(/\s+/);
const NAMES_SOURCE = [...START_NAMES, ...LOADER_NAMES].join("|");
/** One of them in any letter case, as Windows reads a name. */
const START_UP = new RegExp(`^(?:${NAMES_SOURCE})$`, "i");
/** One of them as a POSIX shell names it, in its exact case (`env -i` names no `ENV`). */
const BOUND = new RegExp(`^(?:${NAMES_SOURCE})$`);
/** PowerShell's spelling of one being set or read. */
const PS_START_UP = new RegExp(`^\\$\\{?env:(?:${NAMES_SOURCE})\\b`, "i");
/** Those naming a file read whole, rather than a folder of start-up files. */
const START_FILE = /^(?:bash_env|env)$/i;
/**
 * A word that changes the folder a relative path is read from: a program in any letter case, as
 * PowerShell reads one, or `env`'s option (`-C`, `--chdir`), as written.
 */
const MOVES = /^(?:cd|pushd|popd|chdir|set-location|sl|push-location|pop-location)$/i;
const movesFolder = (word: string) =>
  MOVES.test(word) || word === "-C" || word.startsWith("--chdir");

/**
 * What the commands of a group carry over. `moved`: the group runs from a folder of its own (a
 * server's `cwd`), from which a relative path is not the project's. `shell`: the shell a harness
 * runs it with (a hook's `shell`), a Windows one as much as a group starting `pwsh` or `cmd`.
 */
export function carriedFiles(
  commands: readonly (readonly string[])[],
  moved = false,
  shell?: string,
): Carried {
  const carried: Carried = { unread: false, files: [] };
  const windows = [shell ?? "", ...commands.flat()].some(isWindowsShell);
  for (const words of commands) {
    for (const operand of operandsOf(words, windows)) note(carried, operand);
    noteWords(carried, words);
  }
  const moves = moved || commands.some((words) => words.some(movesFolder));
  if (moves && carried.files.length > 0) [carried.unread, carried.files.length] = [true, 0];
  return carried;
}

/**
 * Notes in `carried` what one command's words set or bind of {@link START_NAMES} and
 * {@link LOADER_NAMES}: an assignment is read as a key (`noteKey`); any other word naming one
 * (`namesOtherwise`), or PowerShell's `$env:` spelling as written or as its tokenizer reads it,
 * leaves the reading not whole.
 */
function noteWords(carried: Carried, words: readonly string[]): void {
  for (const word of words) {
    const set = assignmentOf(word);
    if (set !== undefined) noteKey(carried, set.name, set.append ? undefined : set.value);
    const read = [word, ...psReadings(word).map((r) => r.text)];
    if (read.some((w) => PS_START_UP.test(w))) carried.unread = true;
  }
  const assigns = (word: string) => BOUND.test(assignmentOf(word)?.name ?? "");
  if (namesOtherwise(words, BOUND, assigns)) carried.unread = true;
}

/**
 * Notes in `carried` what a key `key` set to `value` carries: a start-up file, or not whole. An
 * appended value (`undefined`) adds to one no reading names, so it names no file.
 */
export function noteKey(carried: Carried, key: string, value: string | undefined): void {
  if (!START_UP.test(key)) return;
  if (START_FILE.test(key)) note(carried, value);
  else carried.unread = true;
}

/** Notes `written` as a file to read, or the reading as not whole when it names none. */
function note(carried: Carried, written: string | undefined): void {
  const file = written === undefined ? undefined : repositoryFile(written);
  if (file === undefined) carried.unread = true;
  else if (!carried.files.includes(file)) carried.files.push(file);
}

/** What makes a path no constant: an expansion, the home, a `%VAR%`, a pattern, a brace list. */
const NOT_CONSTANT = /[$`~%*?[{]/;

/**
 * A constant path from the project, as written: a slash in it (`./env.sh`), no expansion, no
 * pattern, not rooted, and inside the project. A bare name is searched on PATH first; any other
 * is not one file the repository holds.
 */
function repositoryFile(written: string): string | undefined {
  const path = written.replaceAll("\\", "/");
  if (!path.includes("/") || NOT_CONSTANT.test(path) || /^(?:[A-Za-z]:)?\//.test(path)) return;
  const parts = climb([], path);
  return parts.length === 0 || parts[0] === ".." ? undefined : parts.join("/");
}

/** A script PowerShell runs in its session, or cmd in its own, when named as a program. */
const IN_PROCESS = /\.(?:ps1|psm1|bat|cmd)$/i;
const isWindowsShell = (word: string) => isPowerShell(word) || shellOf(word) === "cmd";
/** What PowerShell, then cmd's `PATHEXT`, try for a path written without an extension. */
const WINDOWS_EXTENSIONS = [".ps1", ".psm1", ".bat", ".cmd", ".exe", ".com"];

/**
 * The files a Windows shell may run for `word`, a constant path with a slash and no extension
 * (`./tools/env` runs `tools/env.ps1`, `tools\env` runs `env.cmd`): none for another word.
 */
export function windowsSiblings(word: string): string[] {
  const last = word.split(/[\\/]/).at(-1) ?? "";
  if (!/[\\/]/.test(word) || NOT_CONSTANT.test(word) || last === "" || /\.\w+$/.test(last)) {
    return [];
  }
  return WINDOWS_EXTENSIONS.map((extension) => word + extension);
}

/**
 * The file operands of one command that run a file in its process (the module's doc), each
 * `undefined` that is a PowerShell or batch file: its lines are no POSIX shell's, so no reading of
 * them is whole. In a group a Windows shell runs (`windows`), so is a path it completes with an
 * extension (`windowsSiblings`), run or dot-sourced.
 */
function operandsOf(words: readonly string[], windows: boolean): (string | undefined)[] {
  const out = rcFiles(words);
  const at = programAt(words);
  if (at < 0) return out;
  const [program, rest] = [words[at].toLowerCase(), words.slice(at + 1)];
  const script = (w = "") => IN_PROCESS.test(w) || (windows && windowsSiblings(w).length > 0);
  const operand = rest[0] === "--" ? rest[1] : rest[0];
  if (program === "." || program === "source") out.push(script(operand) ? undefined : operand);
  else if (["call", "import-module", "ipmo"].includes(program)) out.push(undefined);
  else if (program === "using" && rest[0]?.toLowerCase() === "module") out.push(undefined);
  else if (script(words[at])) out.push(undefined);
  return out;
}

/** The files bash's `--rcfile` and `--init-file` name among one command's words. */
function rcFiles(words: readonly string[]): (string | undefined)[] {
  return words.flatMap((word, i) => {
    const glued = /^--(?:rcfile|init-file)=(.*)$/s.exec(word);
    if (glued !== null) return [glued[1]];
    return word === "--rcfile" || word === "--init-file" ? [words[i + 1]] : [];
  });
}

/** A file larger than this is not read: no file of assignments is. */
export const MAX_SOURCED_BYTES = 64 * 1024;

const SAFE = "[A-Za-z0-9_./:,@+=-]";
const READ = READ_AS_WRITTEN;
const VALUE = `(?:${SAFE}|${READ}|"(?:${SAFE}| |${READ})*"|'(?:${SAFE}| )*')*`;
/** `[export] NAME=value`, the value a constant, `$PATH` or the project's variable. */
const ASSIGNED = new RegExp(`^(?:export[ \\t]+)?([A-Za-z_][A-Za-z0-9_]*)=${VALUE}[ \\t]*$`);

/**
 * Whether every line of `text` is blank, a comment, or an assignment of a constant, `$PATH` or the
 * project's variable, quoted or not, to a variable other than one a shell reads its start-up from.
 * No command, function, alias or source of another file: its PATH is then all it can carry over.
 */
export function onlyAssignments(text: string): boolean {
  return text.split(/\r?\n/).every((line) => {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) return true;
    const set = ASSIGNED.exec(trimmed);
    return set !== null && !START_UP.test(set[1]);
  });
}
