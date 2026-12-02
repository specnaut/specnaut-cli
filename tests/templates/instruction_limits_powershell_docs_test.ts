import { assert, assertEquals } from "@std/assert";
import { instructionsRow, missing, notRead } from "./instruction_row.ts";

/**
 * The PowerShell forms the instruction class reads, and those it names as not read whole, are
 * stated in its row of `phases/script-gate.md`'s class table.
 */

const PS_PHRASES = [
  "its `=` or `+=` glued to the value or not (glued to `$env:Path`, a",
  "shell's split cuts the value short, and it is not read whole), and a list",
  "not read whole when an argument follows it, which `pwsh -c` joins to it",
  "(`[Environment]::SetEnvironmentVariable('Path', …)`)",
  "through a `(…)` (`(Resolve-Path tools).Path`, `(Join-Path $PWD",
  "or a list holding anything but quoted strings and `$env:Path`",
  "quoted strings and `$env:Path` joined at a `;` (`$env:Path += ';'",
  "a pipeline (`|`) or a call (`&`), parts joined other than at a `;`",
  "or by another operator (`-replace`, `-f`)",
  'a variable other than `$env:Path` (`"$t;$env:Path"`)',
  "a typographic quote (`’`, `”`), no item before the line's end",
  "a string PowerShell reads otherwise than its words do (`'to''ols'`",
  "or not ended by its `-join ';'`",
  "assignment spelled across quotes a shell joins (`'$env:Path'' = …'`)",
  "is read from its words, its value held to the same rules",
];
const PS_PHRASES_LIMITS = [
  "a path built at run time for `cp`, `mv`, `cd` or `pushd`",
  "reflection through none of those primitives",
];

Deno.test("the row names each PowerShell PATH form it reads, and each it does not read whole", () => {
  assertEquals(missing(instructionsRow(), PS_PHRASES), []);
  assertEquals(missing(notRead(), PS_PHRASES_LIMITS), []);
});

Deno.test("the row names the PowerShell forms that set PATH no value is read from", () => {
  const row = instructionsRow();
  assert(
    row.includes("names the `env:` drive (`Set-Item env:Path …`, `gci env:`, a wildcard"),
    row,
  );
  assert(row.includes("or the `Environment` provider, makes a drive (`New-PSDrive`, `ndr`"), row);
  assert(row.includes("hands an item cmdlet (`Set-Item`, `New-Item`, `Set-Content`"), row);
  assert(row.includes("a path other than a plain word or string of letters, digits and"), row);
  assert(row.includes("`si @a`, a variable, a `(…)`, a backtick, a wildcard, a `Path` the"), row);
  assert(row.includes("location decides), or runs one after a `|`"), row);
  assert(row.includes("`&` or `.` before a `(`, a quote or a `$`"), row);
  assert(row.includes("one inside a quoted string a nested command runs ends its value"), row);
  assert(row.includes("assigns `$env:Path` in a list or with `??=`"), row);
  assert(row.includes("builds code or a member at run time (`Invoke-Expression`"), row);
  assert(row.includes("hands `pwsh` or `powershell` an encoded command"), row);
  assert(row.includes("writes what the next session inherits (`setx`, the registry's"), row);
  assert(row.includes("as written and as PowerShell's tokenizer reads it, where a `PATH`"), row);
  assert(row.includes("spelled through a backtick, a comment or a line's join"), row);
});
