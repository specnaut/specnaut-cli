import { assertEquals } from "@std/assert";
import { commandPaths } from "../../src/domain/command_targets.ts";
import { computedItemPath, PS_UNREAD_FORMS } from "../../src/domain/powershell_forms.ts";
import { psReadings } from "../../src/domain/powershell_text.ts";

/**
 * Each PowerShell form that sets PATH, or may, in a way no reading of a value gives whole, names
 * its source on its own: a line holding that form alone is matched by it and by no other, as
 * written or as PowerShell reads it, so dropping any one form leaves a line read whole.
 */

const none = (_path: string) => false;
const hook = (command: string) =>
  new TextEncoder().encode(
    JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } }),
  );
const whole = (command: string) => commandPaths(".claude/settings.json", hook(command), none).whole;

/** One line per form, each holding that form alone. */
const ONE_FORM_EACH = [
  "Set-Location Environment::",
  'Set-Item "$($d):Path" tools',
  "Set-Item \"env$(':')Path\" tools",
  "New-PSDrive -Name E -PSProvider Environment -Root ''",
  "ndr E Environment ''",
  "mount E Environment ''",
  "$s.Drive.New($d, 'global')",
  "& ('Get-' + 'Date')",
  "[Environment]::$m($n, $v)",
  "[Environment]::('Set' + 'X')($n, $v)",
  "[Environment].GetMethod($m).Invoke($null, $a)",
  "$t.InvokeMember($m, 'InvokeMethod', $null, $null, $a)",
  "[Environment]::SetEnvironmentVariable($n, $v)",
  '. "$d/x.ps1"',
  ". ('x' + '.ps1')",
  "$p.AddScript($c).Invoke()",
  "$p.AddCommand($n)",
  "$ic.ExpandString($s)",
  "$s.SessionState.PSVariable.Set($n, $v)",
  "$c.ExecutionContext",
];

/**
 * The forms `line` matches, as written or as PowerShell reads it: `PS_UNREAD_FORMS`, then an item
 * path.
 */
function formsOf(line: string): string[] {
  const texts = [line, ...psReadings(line).map((r) => r.text)];
  const forms = PS_UNREAD_FORMS.filter(([, p]) => texts.some((t) => p.test(t))).map(([f]) => f);
  return texts.some(computedItemPath) ? [...forms, "an item path not read as a constant"] : forms;
}

Deno.test("each form names its source alone, no other form matching it", () => {
  assertEquals(ONE_FORM_EACH.filter(whole), []);
  const shared = ONE_FORM_EACH.map((l) => [l, formsOf(l)] as const).filter(([, f]) =>
    f.length !== 1
  );
  assertEquals(shared, []);
});
