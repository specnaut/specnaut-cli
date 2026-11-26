using namespace System.Management.Automation.Language
# The PATH writes of a parsed PowerShell text, as its syntax tree and PowerShell's own resolution of
# names, paths and aliases say (oracle.ps1). Each write is the folders it puts on PATH when it is
# built of constants, else $null. Dot-sourced by oracle.ps1; runs nothing it reads.
Set-StrictMode -Version 3
# What resolves a path; rethrow_check.ps1 puts a stand-in here to show a failure stops the oracle.
$PathIntrinsics = $ExecutionContext.SessionState.Path

$Sentinel = [string][char]0 + 'PATH' + [char]0
$WriteVerbs = 'Set', 'New', 'Add', 'Clear', 'Remove', 'Rename', 'Move', 'Copy', 'Push'
# The writes a shell or a member handed code makes, kept apart for the function target.
. (Join-Path $PSScriptRoot code_writes.ps1)

function Test-PathVariable($e) {
    if ($e -isnot [VariableExpressionAst] -or $e.VariablePath.DriveName -ne 'env') { return $false }
    return ($e.VariablePath.UserPath -replace '^env:[\\/]?', '') -eq 'Path'
}

# The value of a constant expression, $env:Path read as the sentinel; throws on any other.
function Get-Constant($e) {
    if ($e -is [StringConstantExpressionAst]) { return , $e.Value }
    if (Test-PathVariable $e) { return , $Sentinel }
    if ($e -is [ExpandableStringExpressionAst]) { return , (Get-ExpandedConstant $e) }
    if ($e -is [ParenExpressionAst]) { $value = Get-Statement $e.Pipeline; return , $value }
    if ($e -is [ArrayExpressionAst] -and $e.SubExpression.Statements.Count -eq 1) {
        $value = Get-Statement $e.SubExpression.Statements[0]
        return , @($value)
    }
    if ($e -is [ArrayLiteralAst]) { return , @($e.Elements | ForEach-Object { Get-Constant $_ }) }
    if ($e -is [BinaryExpressionAst]) { return , (Get-BinaryConstant $e) }
    throw 'not constant'
}

# A "..." string whose only expansion is $env:Path, that read as the sentinel; throws on any other.
function Get-ExpandedConstant($e) {
    $text = $e.Value
    foreach ($n in $e.NestedExpressions) {
        if (-not (Test-PathVariable $n)) { throw 'not constant' }
        $text = $text.Replace($n.Extent.Text, $Sentinel)
    }
    return , $text
}

# Two constants joined by + (neither a list) or by -join; throws on any other operator.
function Get-BinaryConstant($e) {
    if ($e.Operator -eq 'Plus') {
        $l, $r = (Get-Constant $e.Left), (Get-Constant $e.Right)
        if ($l -is [array] -or $r -is [array]) { throw 'not constant' }
        return , ($l + $r)
    }
    if ($e.Operator -eq 'Join') { return , ((Get-Constant $e.Left) -join (Get-Constant $e.Right)) }
    throw 'not constant'
}

function Get-Statement($s) {
    if ($s -is [PipelineAst] -and $s.PipelineElements.Count -eq 1) { $s = $s.PipelineElements[0] }
    if ($s -is [CommandExpressionAst]) { return , (Get-Constant $s.Expression) }
    throw 'not constant'
}

# The folders a value puts on PATH: an array is one string, its items joined by blanks.
function Get-Folders($value) {
    $text = if ($value -is [array]) { $value -join ' ' } else { [string]$value }
    return , @($text -split '[;:]' | Where-Object { $_ -ne '' -and $_ -ne $Sentinel })
}

# Whether a constant argument names an item of the Environment provider, or the registry's.
function Test-EnvironmentPath([string] $path) {
    if ($path -match '(?i)^(hk\w+:|registry::|hkey_).*[\\/]environment$') { return $true }
    $provider = $null; $drive = $null; $paths = $PathIntrinsics
    # A path on no drive or provider PowerShell knows names no item of any provider; any other
    # failure is the oracle's own, and stops it.
    try { $null = $paths.GetUnresolvedProviderPathFromPSPath($path, [ref]$provider, [ref]$drive) }
    catch [System.Management.Automation.MethodInvocationException] {
        $inner = $_.Exception.InnerException
        $unknown = $inner -is [System.Management.Automation.DriveNotFoundException] -or
            $inner -is [System.Management.Automation.ProviderNotFoundException]
        if ($unknown) { return $false }
        throw
    }
    return $provider.Name -eq 'Environment'
}

function Resolve-Name([string] $name, $aliases) {
    if ($aliases.ContainsKey($name)) { $name = $aliases[$name] }
    $c = Get-Command -Name ([WildcardPattern]::Escape($name)) -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($c -is [System.Management.Automation.AliasInfo]) { $c = $c.ResolvedCommand }
    return $c
}

# The aliases a parsed text sets with a constant name and value.
function Get-Aliases($ast) {
    $aliases = @{}
    foreach ($c in $ast.FindAll({ $args[0] -is [CommandAst] }, $true)) {
        $named = @($c.CommandElements | Where-Object { $_ -is [StringConstantExpressionAst] })
        if ($named.Count -ge 3 -and $named[0].Value -match '^(set-alias|new-alias|sal|nal)$') {
            $aliases[$named[1].Value] = $named[2].Value
        }
    }
    return $aliases
}

# Each PATH write of a parsed text: a folder list when built of constants, else $null.
function Get-Writes($ast, [int] $depth) {
    $writes = [System.Collections.Generic.List[object]]::new()
    $aliases = Get-Aliases $ast
    foreach ($a in $ast.FindAll({ $args[0] -is [AssignmentStatementAst] }, $true)) {
        Add-AssignmentWrites $a $writes
    }
    foreach ($c in $ast.FindAll({ $args[0] -is [CommandAst] }, $true)) {
        Add-CommandWrites $c $aliases $depth $writes
    }
    foreach ($m in $ast.FindAll({ $args[0] -is [InvokeMemberExpressionAst] }, $true)) {
        Add-MemberWrites $m $depth $writes
    }
    return , $writes
}

# The write an assignment to $env:Path makes: its folders when built of constants, else $null.
function Add-AssignmentWrites($a, $writes) {
    $left = if ($a.Left -is [ConvertExpressionAst]) { $a.Left.Child } else { $a.Left }
    $targets = @($left)
    if ($left -is [ArrayLiteralAst]) { $targets = @($left.Elements) }
    if (-not ($targets | Where-Object { Test-PathVariable $_ })) { return }
    $folders = $null
    if ($targets.Count -eq 1 -and $a.Operator -in 'Equals', 'PlusEquals') {
        # A value built of anything but constants throws: its folders are not known.
        try {
            $value = Get-Statement $a.Right
            if ($a.Operator -eq 'PlusEquals') { $value = $Sentinel + [string]$value }
            $folders = Get-Folders $value
        } catch [System.Management.Automation.RuntimeException] { $folders = $null }
    }
    $writes.Add($folders)
}

function Add-CodeWrites([string] $code, [int] $depth, $writes) {
    if ($depth -gt 3) { $writes.Add($null); return }
    $t = $null; $e = $null
    $inner = [Parser]::ParseInput($code, [ref]$t, [ref]$e)
    foreach ($w in (Get-Writes $inner ($depth + 1))) { $writes.Add($w) }
}

function Add-CommandWrites($c, $aliases, [int] $depth, $writes) {
    $name = $c.GetCommandName()
    if ($null -eq $name) {
        if ($c.CommandElements[0] -isnot [ScriptBlockExpressionAst]) { $writes.Add($null) }
        return
    }
    $elements = @($c.CommandElements | Select-Object -Skip 1)
    $constants = @($elements | Where-Object { $_ -is [StringConstantExpressionAst] } |
        ForEach-Object Value)
    $info = Resolve-Name $name $aliases
    $resolved = if ($info) { $info.Name } else { $name }
    if ($resolved -match '^(pwsh|powershell)(\.exe)?$') { return Add-ShellWrites $elements $depth $writes }
    if (Test-UnreadCommand $resolved $constants) { return $writes.Add($null) }
    if ($resolved -in 'Invoke-Expression', 'Invoke-Command') {
        if ($constants.Count -eq 0 -or $constants.Count -ne $elements.Count) { return $writes.Add($null) }
        foreach ($s in $constants) { Add-CodeWrites $s $depth $writes }
        return
    }
    if (Test-ItemWrite $c $info $elements $constants) { $writes.Add($null) }
}

# Whether a command writes what the next session inherits, adds a type or makes a drive.
function Test-UnreadCommand([string] $resolved, $constants) {
    $registry = $constants | Where-Object { $_ -match '(?i)[\\/]environment$' }
    $persists = ($resolved -match '^setx(\.exe)?$' -and $constants -contains 'PATH') -or
        ($resolved -match '^reg(\.exe)?$' -and $registry)
    return [bool]($persists -or $resolved -in 'Add-Type', 'New-PSDrive')
}

# Whether a command names an Environment item, or is a core write cmdlet handed a built or piped path.
function Test-ItemWrite($c, $info, $elements, $constants) {
    $bound = $c.CommandElements | Where-Object { $_ -is [CommandParameterAst] -and
        $_.Argument -is [StringConstantExpressionAst] } | ForEach-Object { $_.Argument.Value }
    foreach ($s in @($constants) + @($bound)) { if (Test-EnvironmentPath $s) { return $true } }
    $core = $info -and $info.CommandType -eq 'Cmdlet' -and
        [Microsoft.PowerShell.Commands.CoreCommandBase].IsAssignableFrom($info.ImplementingType)
    $built = $elements | Where-Object {
        $_ -isnot [StringConstantExpressionAst] -and $_ -isnot [CommandParameterAst] }
    $piped = $c.Parent.PipelineElements.IndexOf($c) -gt 0
    return [bool]($core -and $info.Verb -in $WriteVerbs -and ($built -or $piped))
}
