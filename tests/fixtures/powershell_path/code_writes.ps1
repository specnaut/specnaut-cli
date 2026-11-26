using namespace System.Management.Automation.Language
# The PATH writes of the code a parsed command or member is handed: pwsh's -Command or
# -EncodedCommand, and a scriptblock or InvokeScript given a constant. Dot-sourced by writes.ps1,
# whose Add-CodeWrites parses that code; runs nothing it reads.
Set-StrictMode -Version 3

function Add-ShellWrites($elements, [int] $depth, $writes) {
    for ($i = 0; $i -lt $elements.Count - 1; $i++) {
        $option = [string]$elements[$i].Extent.Text -replace '^[-/–—―]', ''
        $next = $elements[$i + 1]
        if ($next -isnot [StringConstantExpressionAst]) { continue }
        if ($option -eq '') { continue }
        if ('command'.StartsWith($option, 'OrdinalIgnoreCase')) {
            # pwsh runs every argument after -Command, joined with blanks, as one command.
            $rest = @($elements | Select-Object -Skip ($i + 1))
            if ($rest | Where-Object { $_ -isnot [StringConstantExpressionAst] }) { $writes.Add($null) }
            else { Add-CodeWrites (($rest | ForEach-Object Value) -join ' ') $depth $writes }
        }
        if ($option -eq 'ec' -or 'encodedcommand'.StartsWith($option, 'OrdinalIgnoreCase')) {
            Add-EncodedWrites $next.Value $depth $writes
        }
    }
}

# An option PowerShell cannot decode hands it no code the oracle can read: unknown.
function Add-EncodedWrites([string] $value, [int] $depth, $writes) {
    try { $bytes = [Convert]::FromBase64String($value) }
    catch [System.Management.Automation.MethodInvocationException] {
        if ($_.Exception.InnerException -isnot [FormatException]) { throw }
        return $writes.Add($null)
    }
    Add-CodeWrites ([Text.Encoding]::Unicode.GetString($bytes)) $depth $writes
}

$CodeMembers = 'Create', 'InvokeScript', 'NewScriptBlock'
$Reflection = 'SetEnvironmentVariable', 'GetMethod', 'GetMethods', 'InvokeMember', 'SetVariable'

function Add-MemberWrites($m, [int] $depth, $writes) {
    if ($m.Member -isnot [StringConstantExpressionAst]) { $writes.Add($null); return }
    $member = $m.Member.Value
    $target = $m.Expression.Extent.Text
    $code = @($m.Arguments | Where-Object { $_ -is [StringConstantExpressionAst] })
    if ($member -in $CodeMembers) {
        if ($code.Count -eq 0 -or $code.Count -ne @($m.Arguments).Count) { return $writes.Add($null) }
        foreach ($s in $code) { Add-CodeWrites $s.Value $depth $writes }
        return
    }
    if ($member -in $Reflection -or $target -match '(?i)executioncontext|sessionstate') { $writes.Add($null) }
}
