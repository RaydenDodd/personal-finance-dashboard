$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/test-selection.ps1"
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("moneymatter-selection-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$fixture/packages/frontend/src","$fixture/packages/frontend/public","$fixture/packages/frontend/tests" -Force | Out-Null
function Git-Fixture { & git @args | Out-Null; if ($LASTEXITCODE -ne 0) { throw "Fixture git failed: $args" } }
function Assert-Selection { param($Condition,$Message); if (-not $Condition) { throw $Message } }
function Commit-Fixture { Git-Fixture add .; Git-Fixture commit -qm fixture; return (& git rev-parse HEAD) }
Push-Location $fixture
try {
    Git-Fixture init -q
    Git-Fixture config user.email fixture@example.invalid
    Git-Fixture config user.name Fixture
    [IO.File]::WriteAllText("$fixture/package.json", '{"scripts":{},"dependencies":{}}')
    [IO.File]::WriteAllText("$fixture/packages/frontend/src/source.ts", 'before')
    $first = Commit-Fixture
    [IO.File]::WriteAllText("$fixture/packages/frontend/src/source.ts", 'after')
    $second = Commit-Fixture
    $s = Get-ComponentTestSelection -Component frontend -Commit $second
    Assert-Selection ($s.Mode -eq 'related' -and $s.Base -eq $first) 'Absent baseline must use valid parent and related tests.'
    $s = Get-ComponentTestSelection -Component frontend -Commit $second -Baseline bad-baseline
    Assert-Selection ($s.Mode -eq 'related' -and $s.Base -eq $first) 'Stale baseline must fall back to parent.'
    $s = Get-ComponentTestSelection -Component frontend -Commit $second -TestBase $first
    Assert-Selection ($s.Mode -eq 'related' -and $s.Base -eq $first) 'Explicit TestBase was ignored.'
    $s = Get-ComponentTestSelection -Component frontend -Commit $second -TestPattern chosen
    Assert-Selection ($s.Mode -eq 'pattern') 'Explicit pattern was ignored.'
    $s = Get-ComponentTestSelection -Component frontend -Commit $second -FullTests
    Assert-Selection ($s.Mode -eq 'full') 'Explicit full suite unavailable.'
    [IO.File]::WriteAllText("$fixture/package.json", '{"scripts":{"test:deploy":"fixture"},"dependencies":{}}')
    $third = Commit-Fixture
    $s = Get-ComponentTestSelection -Component frontend -Commit $third -TestBase $second
    Assert-Selection ($s.Mode -eq 'related') 'Deployment-only npm scripts must not cause full application tests.'
    [IO.File]::WriteAllText("$fixture/package.json", '{"scripts":{},"dependencies":{"example":"1"}}')
    $fourth = Commit-Fixture
    $s = Get-ComponentTestSelection -Component frontend -Commit $fourth -TestBase $third
    Assert-Selection ($s.Mode -eq 'full') 'Actual dependency change lost conservative validation.'
    $s = Get-ComponentTestSelection -Component frontend -Commit $fourth -TestPattern chosen
    Assert-Selection ($s.Mode -eq 'pattern') 'Dependency detection must not override an explicit pattern.'
    [IO.File]::WriteAllText("$fixture/tsconfig.json", '{}')
    $fifth = Commit-Fixture
    $s = Get-ComponentTestSelection -Component frontend -Commit $fifth -TestBase $fourth
    Assert-Selection ($s.Mode -eq 'full') 'Compiler change must retain conservative validation.'
    [IO.File]::WriteAllText("$fixture/packages/frontend/public/icon.svg", 'asset')
    $sixth = Commit-Fixture
    $s = Get-ComponentTestSelection -Component frontend -Commit $sixth -TestBase $fifth
    Assert-Selection ($s.Mode -eq 'related') 'Public asset change must not be mistaken for test config.'
    [IO.File]::WriteAllText("$fixture/packages/frontend/tests/browser-storage-setup.ts", 'setup')
    $seventh = Commit-Fixture
    $s = Get-ComponentTestSelection -Component frontend -Commit $seventh -TestBase $sixth
    Assert-Selection ($s.Mode -eq 'full') 'Test setup change must retain conservative validation.'
    $rejected = $false
    try { Get-ComponentTestSelection -Component frontend -Commit $seventh -TestBase missing | Out-Null } catch { $rejected = $true }
    Assert-Selection $rejected 'Invalid explicit base must fail rather than change the range.'
    $chunks = @(Split-RelatedTestFiles -Files @('long-source-a.ts','long-source-b.ts','long-source-c.ts') -MaximumLength 22)
    Assert-Selection ($chunks.Count -eq 3) 'Large focused selections must be chunked, not upgraded to full.'
    Write-Host 'PASS: 13 test-selection policy scenarios.'
} finally {
    Pop-Location
    $resolved = [IO.Path]::GetFullPath($fixture)
    if (-not $resolved.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath())) -or (Split-Path $resolved -Leaf) -notlike 'moneymatter-selection-*') { throw 'Unsafe fixture cleanup.' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
