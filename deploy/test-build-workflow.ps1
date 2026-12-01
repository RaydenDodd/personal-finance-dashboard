# Isolated workflow smoke test: fake npm/SSH, real Git and artifact verification.
$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("moneymatter-workflow-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$fixture/deploy" -Force | Out-Null
Copy-Item "$PSScriptRoot/build-upload-common.ps1","$PSScriptRoot/artifacts.py" "$fixture/deploy/"
$global:workflowCalls = @()
function global:npm.cmd {
    $global:workflowCalls += ($args -join ' ')
    if ($args[0] -eq 'run' -and $args[1] -eq 'build') {
        New-Item -ItemType Directory -Path 'packages/frontend/dist' -Force | Out-Null
        [IO.File]::WriteAllText((Join-Path $PWD 'packages/frontend/dist/index.html'), 'fixture bundle')
    }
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
    New-Item -ItemType Directory -Path 'packages/frontend','packages/backend','self-hosting/frontend','node_modules' -Force | Out-Null
    [IO.File]::WriteAllText("$fixture/.gitignore", "private/`nnode_modules/`ndist/`n")
    [IO.File]::WriteAllText("$fixture/packages/frontend/nginx.conf", 'fixture')
    [IO.File]::WriteAllText("$fixture/self-hosting/frontend/docker-entrypoint.sh", 'fixture')
    [IO.File]::WriteAllText("$fixture/package.json", '{}')
    Invoke-FixtureGit add .
    Invoke-FixtureGit commit -qm fixture
    [IO.File]::WriteAllText("$fixture/README.md", 'fixture docs')
    Invoke-FixtureGit add README.md
    Invoke-FixtureGit commit -qm docs
    Invoke-FixtureGit remote add origin $fixture
    Invoke-FixtureGit fetch origin dev
    . "$fixture/deploy/build-upload-common.ps1"
    Invoke-PrebuiltUpload -Component frontend -NoUpload
    $count = $global:workflowCalls.Count
    if ($count -lt 2) { throw 'First build did not run validation and build.' }
    Invoke-PrebuiltUpload -Component frontend -NoUpload
    if ($global:workflowCalls.Count -ne $count) { throw 'Unchanged artifact rebuilt.' }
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
    Write-Host 'PASS: initial validation, cache reuse, unrelated commit reuse and upload failure recovery.'
} finally {
    Pop-Location
    Remove-Item Function:/npm.cmd,Function:/ssh.exe,Function:/tar.exe
    # Delete only the exact unique fixture created under the resolved temp directory.
    $resolved = [IO.Path]::GetFullPath($fixture)
    $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if (-not $resolved.StartsWith($temp) -or (Split-Path $resolved -Leaf) -notlike 'moneymatter-workflow-*') { throw 'Unsafe fixture cleanup.' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
