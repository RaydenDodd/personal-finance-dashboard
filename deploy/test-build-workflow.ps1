# Isolated workflow smoke test: fake npm/SSH, real Git and artifact verification.
$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("moneymatter-workflow-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$fixture/deploy" -Force | Out-Null
Copy-Item "$PSScriptRoot/build-upload-common.ps1","$PSScriptRoot/artifacts.py","$PSScriptRoot/test-selection.ps1" "$fixture/deploy/"
$global:workflowCalls = @()
function global:npm.cmd {
    $global:workflowCalls += ($args -join ' ')
    if ($args[0] -eq 'run' -and $args[1] -eq 'build') {
        $component = if ($args -contains 'packages/backend') { 'backend' } else { 'frontend' }
        if ($global:failBuildComponent -eq $component) { $global:LASTEXITCODE = 17; Write-Output 'ERROR fixture build failure'; return }
        New-Item -ItemType Directory -Path "packages/$component/dist" -Force | Out-Null
        $outputs = if ($component -eq 'backend') { @('app.js','investment-worker.js') } else { @('index.html') }
        foreach ($file in $outputs) { [IO.File]::WriteAllText((Join-Path $PWD "packages/$component/dist/$file"), 'fixture bundle') }
    }
    if ($args -contains 'fail-pattern') { $global:LASTEXITCODE = 19; Write-Output 'ERROR fixture test failure'; return }
    Write-Output 'Tests  3 passed (3)'
    $global:LASTEXITCODE = 0
}
function global:ssh.exe { $global:LASTEXITCODE = 42 }
function global:tar.exe {
    [IO.File]::WriteAllText($args[1], 'fixture transport')
    $global:LASTEXITCODE = 0
}
function Invoke-FixtureGit {
    & git @args | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Fixture git failed: $args" }
}
Push-Location -LiteralPath $fixture
try {
    Invoke-FixtureGit init -q -b dev
    Invoke-FixtureGit config user.email fixture@example.invalid
    Invoke-FixtureGit config user.name Fixture
    New-Item -ItemType Directory -Path 'packages/frontend','packages/backend','self-hosting/frontend','node_modules','packages/backend/src/migrations' -Force | Out-Null
    [IO.File]::WriteAllText("$fixture/.gitignore", "private/`nnode_modules/`ndist/`n")
    [IO.File]::WriteAllText("$fixture/packages/frontend/nginx.conf", 'fixture')
    [IO.File]::WriteAllText("$fixture/self-hosting/frontend/docker-entrypoint.sh", 'fixture')
    [IO.File]::WriteAllText("$fixture/package.json", '{}')
    [IO.File]::WriteAllText("$fixture/package-lock.json", '{}')
    [IO.File]::WriteAllText("$fixture/packages/backend/src/migrations/fixture.ts", 'fixture migration')
    Invoke-FixtureGit add .
    Invoke-FixtureGit commit -qm fixture
    [IO.File]::WriteAllText("$fixture/README.md", 'fixture docs')
    [IO.File]::WriteAllText("$fixture/packages/frontend/source.ts", 'fixture source')
    Invoke-FixtureGit add README.md packages/frontend/source.ts
    Invoke-FixtureGit commit -qm docs
    Invoke-FixtureGit remote add origin $fixture
    Invoke-FixtureGit fetch origin dev
    . "$fixture/deploy/build-upload-common.ps1"
    Invoke-PrebuiltUpload -Component frontend -NoUpload
    $count = $global:workflowCalls.Count
    if ($count -lt 2 -or -not ($global:workflowCalls[0] -match 'related')) { throw 'Missing markers did not select focused validation.' }
    Invoke-PrebuiltUpload -Component frontend -NoUpload
    if ($global:workflowCalls.Count -ne $count) { throw 'Unchanged artifact rebuilt.' }
    $previous = (& git rev-parse HEAD^).Trim()
    Invoke-PrebuiltUpload -Component frontend -NoUpload -TestBase $previous
    if ($global:workflowCalls.Count -ne $count) { throw 'Passed focused tests or existing build repeated with identical inputs.' }
    Invoke-PrebuiltUpload -Component frontend -NoUpload -TestPattern chosen
    $count++
    if ($global:workflowCalls.Count -ne $count) { throw 'Explicit pattern should run without recompiling a valid artifact.' }
    Invoke-PrebuiltUpload -Component frontend -NoUpload -TestPattern chosen
    if ($global:workflowCalls.Count -ne $count) { throw 'Passed explicit check repeated with identical inputs.' }
    foreach ($attempt in 1..2) {
        $failed = $false
        try { Invoke-PrebuiltUpload -Component frontend -NoUpload -TestPattern fail-pattern } catch { $failed = $true }
        if (-not $failed) { throw 'Failed test did not block workflow.' }
        $count++
        if ($global:workflowCalls.Count -ne $count) { throw 'A failed test result was cached.' }
    }
    $global:failBuildComponent = 'backend'
    try { Invoke-PrebuiltUpload -Component backend -NoUpload -TestPattern chosen; throw 'Expected build failure.' } catch { if ($_ -like '*Expected build failure*') { throw } }
    $checksBefore = @($global:workflowCalls | Where-Object { $_ -like '*typecheck*' }).Count
    $global:failBuildComponent = $null
    Invoke-PrebuiltUpload -Component backend -NoUpload -TestPattern chosen
    if (@($global:workflowCalls | Where-Object { $_ -like '*typecheck*' }).Count -ne $checksBefore) { throw 'Passed backend typecheck repeated after a build failure.' }
    $count = $global:workflowCalls.Count
    # An unrelated release should preserve the compiled artifact and original provenance.
    [IO.File]::WriteAllText("$fixture/packages/backend/source.ts", 'backend-only')
    Invoke-FixtureGit add packages/backend/source.ts
    Invoke-FixtureGit commit -qm backend-only
    Invoke-FixtureGit fetch origin dev
    Invoke-PrebuiltUpload -Component frontend -NoUpload
    if ($global:workflowCalls.Count -ne $count) { throw 'Backend-only change rebuilt frontend.' }
    $failed = $false
    try { Invoke-PrebuiltUpload -Component frontend } catch { $failed = $true }
    if (-not $failed) { throw 'SSH failure was not propagated.' }
    Invoke-PrebuiltUpload -Component frontend -NoUpload
    if ($global:workflowCalls.Count -ne $count) { throw 'Failed upload caused recompilation.' }
    Write-Host 'PASS: focused fallback, explicit options, check/artifact reuse, failure blocking and upload recovery.'
} finally {
    Pop-Location
    Remove-Item Function:/npm.cmd,Function:/ssh.exe,Function:/tar.exe
    # Delete only the exact unique fixture created under the resolved temp directory.
    $resolved = [IO.Path]::GetFullPath($fixture)
    $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if (-not $resolved.StartsWith($temp) -or (Split-Path $resolved -Leaf) -notlike 'moneymatter-workflow-*') { throw 'Unsafe fixture cleanup.' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
