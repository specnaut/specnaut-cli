import { assert } from "@std/assert";
import { instructionsRow, notRead } from "./instruction_row.ts";

/**
 * The PowerShell forms the instruction class reads, and those it names as not read whole, are
 * stated in its row of `phases/script-gate.md`'s class table.
 */

Deno.test("the row names each PowerShell PATH form it reads, and each it does not read whole", () => {
  const row = instructionsRow();
  assert(row.includes("its `=` or `+=` glued to the value or not (glued to `$env:Path`, a"), row);
  assert(
    row.includes("shell's split cuts the value short, and it is not read whole), and a list"),
    row,
  );
  assert(
    row.includes("not read whole when an argument follows it, which `pwsh -c` joins to it"),
    row,
  );
  assert(row.includes("(`[Environment]::SetEnvironmentVariable('Path', …)`)"), row);
  assert(row.includes("through a `(…)` (`(Resolve-Path tools).Path`, `(Join-Path $PWD"), row);
  assert(row.includes("or a list holding anything but quoted strings and `$env:Path`"), row);
  assert(row.includes("quoted strings and `$env:Path` joined at a `;` (`$env:Path += ';'"), row);
  assert(row.includes("a pipeline (`|`) or a call (`&`), parts joined other than at a `;`"), row);
  assert(row.includes("or by another operator (`-replace`, `-f`)"), row);
  assert(row.includes('a variable other than `$env:Path` (`"$t;$env:Path"`)'), row);
  assert(row.includes("a typographic quote (`’`, `”`), no item before the line's end"), row);
  assert(row.includes("a string PowerShell reads otherwise than its words do (`'to''ols'`"), row);
  assert(row.includes("or not ended by its `-join ';'`"), row);
  const limits = notRead();
  assert(row.includes("assignment spelled across quotes a shell joins (`'$env:Path'' = …'`)"), row);
  assert(row.includes("is read from its words, its value held to the same rules"), row);
  assert(limits.includes("a path built at run time for `cp`, `mv`, `cd` or `pushd`"), limits);
  assert(limits.includes("reflection through none of those primitives"), limits);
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
