# Shared Windows build and upload implementation.
function Invoke-PrebuiltUpload {
    param([Parameter(Mandatory)][ValidateSet('frontend','backend')][string]$Component, [string]$SshHost = 'raspberrypi5', [switch]$NoUpload, [switch]$Test, [switch]$FullTests, [switch]$TraceCommands, [string]$TestPattern, [string]$TestBase)
    $ErrorActionPreference = 'Stop'
    $root = Split-Path -Parent $PSScriptRoot
    Push-Location -LiteralPath $root
    $transcriptStarted = $false
    $log = $null
    $totalTimer = [Diagnostics.Stopwatch]::StartNew()
    try {
        $logDir = Join-Path $root 'private/deploy-logs'
        New-Item -ItemType Directory -Path $logDir -Force | Out-Null
        $log = Join-Path $logDir ("build-$Component-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $PID + '.log')
        Start-Transcript -Path $log | Out-Null
        $transcriptStarted = $true
        Write-Host "Build log: $log"
        if ($TraceCommands) { Set-PSDebug -Trace 1 }
        function Invoke-Checked {
            param([string]$Command, [string[]]$Arguments)
            Write-Host ("> " + $Command + " " + ($Arguments -join ' ')) -ForegroundColor Cyan
            $commandTimer = [Diagnostics.Stopwatch]::StartNew()
            if ($Command -eq 'python' -and $Arguments[0] -eq 'deploy/artifacts.py') {
                $result = & $Command @Arguments
                if ($LASTEXITCODE -eq 0) { Write-Host "Artifact $($Arguments[1]): verified" }
                else { Write-Host $result }
            } else { & $Command @Arguments }
            $exitCode = $LASTEXITCODE
            Write-Host ("Elapsed: {0:N1}s ({1})" -f $commandTimer.Elapsed.TotalSeconds, $Command) -ForegroundColor DarkCyan
            if ($exitCode -ne 0) { throw "$Command failed (exit $exitCode)." }
        }
        $changes = & git status --porcelain --untracked-files=no
        if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Commit or stash tracked changes before building.' }
        $fetchLock = [Threading.Mutex]::new($false, 'MoneyMatterDeploymentGitFetch')
        try {
            if (-not $fetchLock.WaitOne(60000)) { throw 'Timed out waiting for git fetch lock.' }
            try { Invoke-Checked git @('fetch','origin','dev') } finally { $fetchLock.ReleaseMutex() }
        } finally { $fetchLock.Dispose() }
        $commit = & git rev-parse HEAD
        if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[0-9a-f]{40}$') { throw 'Cannot resolve HEAD.' }
        $remote = & git rev-parse origin/dev
        if ($LASTEXITCODE -ne 0 -or $remote -ne $commit) { throw 'Pull dev first; HEAD must match origin/dev.' }
        if ($FullTests -and ($Test -or $TestPattern -or $TestBase)) { throw 'Use -FullTests alone.' }
        if ($TestPattern -and $TestBase) { throw 'Use either -TestPattern or -TestBase.' }
        Invoke-Checked python @('deploy/artifacts.py','check',$Component)
        $planJson = & python deploy/artifacts.py plan $Component
        if ($LASTEXITCODE -ne 0) { throw 'Artifact planning failed.' }
        $plan = $planJson | ConvertFrom-Json
        $reuse = $plan.reuse -and -not ($FullTests -or $TestPattern -or $TestBase -or $Test)
        $name = "$Component-$commit"
        $artifact = Join-Path $root "private/$name"
        if ($reuse) {
            Write-Host "Reusing verified $Component artifact from $($plan.builtCommit)" -ForegroundColor Green
            if ([IO.Path]::GetFullPath($plan.reuse) -ne [IO.Path]::GetFullPath($artifact)) {
                if (Test-Path -LiteralPath $artifact) { throw "Invalid existing artifact: $artifact. Move it aside before retrying." }
                Copy-Item -LiteralPath $plan.reuse -Destination $artifact -Recurse
            }
            [IO.File]::WriteAllText((Join-Path $artifact 'source-commit.txt'), $commit, [Text.UTF8Encoding]::new($false))
            Invoke-Checked python @('deploy/artifacts.py','seal',$Component,$artifact,'--built-commit',$plan.builtCommit,'--validation',$plan.validation)
            $testMode = 'reused validated artifact'
            $testFiles = @()
        } else {
            if (-not (Test-Path -LiteralPath 'node_modules')) { throw 'Run npm ci at the repository root first.' }
            if ($FullTests -and ($Test -or $TestPattern -or $TestBase)) { throw 'Use -FullTests alone, or choose a focused test selection.' }
            if ($TestPattern -and $TestBase) { throw 'Use either -TestPattern or -TestBase, not both.' }
            $runTests = $true # Focused dependency-aware tests are the default.
            # Focused mode follows source dependencies since the last validated component.
            # Establish a full unit baseline when no previous test marker exists.
            $testState = Join-Path $root "private/last-tested-$Component.txt"
            $testContext = Join-Path $root "private/last-tested-$Component-context.txt"
            if (-not (Test-Path -LiteralPath $testContext) -or (Get-Content -LiteralPath $testContext -Raw).Trim() -ne $plan.buildContext) { $FullTests = -not [bool]$TestPattern }
            $testMode = 'focused related tests'
            $testFiles = @()
            if ($runTests -and -not $FullTests -and -not $TestPattern) {
                $testMode = 'focused related tests'
                $baseRef = $TestBase
                if (-not $baseRef -and (Test-Path -LiteralPath $testState)) {
                    $baseRef = (Get-Content -LiteralPath $testState -Raw).Trim()
                }
                if (-not $baseRef) { $baseRef = 'HEAD^'; $FullTests = $true; $testMode = 'first build: full unit baseline' }
                & git merge-base --is-ancestor $baseRef $commit
                if ($LASTEXITCODE -ne 0) { throw "Test base '$baseRef' is not an ancestor of HEAD. Supply -TestBase with a valid earlier commit or use -FullTests." }
                $changed = @( & git diff --name-only --diff-filter=ACMRD "$baseRef" "$commit" )
                if ($LASTEXITCODE -ne 0) { throw 'Could not determine changed tests.' }
                $changed = @($changed | Where-Object { $_ -like "packages/$Component/*" -or $_ -like 'packages/shared/*' -or $_ -in @('package.json','package-lock.json','tsconfig.json') })
                if (@($changed | Where-Object { $_ -notmatch '/src/' -and $_ -notmatch '\.md$' }).Count -gt 0) { $FullTests = $true; $testMode = 'dependency/configuration change: full unit suite' }
                $testFiles = @($changed | Where-Object { $_ -match '\.[cm]?[jt]sx?$|\.vue$' } | ForEach-Object { $_ -replace "^packages/$Component/", '' -replace '^packages/shared/', '../shared/' })
                if (($testFiles -join ' ').Length -gt 5000) { $FullTests = $true; $testMode = 'large dependency selection: full unit suite' }
                Write-Host "Test comparison: $baseRef -> $commit; changed source/test files: $($testFiles.Count)"
            } elseif ($FullTests) { $testMode = 'full unit suite' }
            elseif ($TestPattern) { $testMode = "explicit pattern: $TestPattern" }
            Write-Host "Test mode: $testMode" -ForegroundColor Cyan
            if ($Component -eq 'backend') {
                # Vite transpiles TypeScript without checking it; preserve this gate in every mode.
                Invoke-Checked npm.cmd @('run','typecheck','-w','packages/backend','--','--incremental','--tsBuildInfoFile','../../private/backend.tsbuildinfo')
                if ($FullTests) { Invoke-Checked npm.cmd @('run','test:lint-rules','-w','packages/backend') }
                $argsForTests = @('run','test:unit','-w','packages/backend','--','--testMatch','**/*.unit.ts','--passWithNoTests=false','--runInBand')
                if ($FullTests) { Invoke-Checked npm.cmd $argsForTests }
                elseif ($TestPattern) { Invoke-Checked npm.cmd ($argsForTests + @("--testPathPattern=$TestPattern")) }
                elseif ($testFiles.Count -gt 0) {
                    # npm.cmd runs through cmd.exe on Windows. Regex alternation pipes
                    # can be interpreted as shell operators instead of Jest arguments.
                    # Exact workspace-relative paths also avoid basename collisions.
                    Invoke-Checked npm.cmd ($argsForTests + @('--findRelatedTests') + $testFiles)
                } elseif ($runTests) { Write-Host 'No changed testable sources; backend typecheck still ran.' -ForegroundColor Yellow }
                else { Write-Host 'Fast mode: unit and lint-rule tests skipped.' -ForegroundColor Yellow }
            } else {
                $argsForTests = @('run','test:unit','-w','packages/frontend','--','--run')
                if ($FullTests) { Invoke-Checked npm.cmd $argsForTests }
                elseif ($TestPattern) { Invoke-Checked npm.cmd ($argsForTests + @($TestPattern)) }
                elseif ($testFiles.Count -gt 0) { Invoke-Checked npm.cmd (@('run','test:unit','-w','packages/frontend','--','related','--run') + $testFiles) }
                elseif ($runTests) { Write-Host 'No changed testable sources; production build includes Vue type checking.' -ForegroundColor Yellow }
                else { Write-Host 'Fast mode: unit tests skipped; production build includes Vue type checking.' -ForegroundColor Yellow }
            }
            Invoke-Checked npm.cmd @('run','build','-w',"packages/$Component")
            $after = & git status --porcelain --untracked-files=no
            if ($LASTEXITCODE -ne 0 -or $after) { throw 'Tracked files changed during build; review before packaging.' }
            $afterCommit = & git rev-parse HEAD
            if ($LASTEXITCODE -ne 0 -or $afterCommit -ne $commit) { throw 'HEAD changed during build.' }
            $packageTimer = [Diagnostics.Stopwatch]::StartNew()
            $name = "$Component-$commit"
            $artifact = Join-Path $root "private/$name"
            if ([IO.Path]::GetFullPath($artifact) -ne [IO.Path]::GetFullPath((Join-Path $root "private/$Component-$commit"))) { throw 'Unsafe artifact path.' }
            if (Test-Path -LiteralPath $artifact) { Remove-Item -LiteralPath $artifact -Recurse -Force }
            $dist = Join-Path $artifact "$Component-dist"
            New-Item -ItemType Directory -Path $dist -Force | Out-Null
            $required = if ($Component -eq 'backend') { @('app.js', 'investment-worker.js') } else { @('index.html') }
            foreach ($file in $required) {
                if (-not (Test-Path -LiteralPath "packages/$Component/dist/$file" -PathType Leaf)) { throw "Build output missing $file." }
            }
            Copy-Item "packages/$Component/dist/*" $dist -Recurse -Force
            if ($Component -eq 'backend') {
                $migrations = Join-Path $artifact 'migrations'
                New-Item -ItemType Directory -Path $migrations -Force | Out-Null
                Copy-Item 'packages/backend/src/migrations/*' $migrations -Recurse -Force
                Copy-Item 'package-lock.json' (Join-Path $artifact 'package-lock.json') -Force
            } else {
                Copy-Item 'packages/frontend/nginx.conf' (Join-Path $artifact 'nginx.conf') -Force
                $entry = Get-Content 'self-hosting/frontend/docker-entrypoint.sh' -Raw
                [IO.File]::WriteAllText((Join-Path $artifact 'docker-entrypoint.sh'), $entry.Replace("`r`n", "`n"), [Text.UTF8Encoding]::new($false))
            }
            [IO.File]::WriteAllText((Join-Path $artifact 'source-commit.txt'), $commit, [Text.UTF8Encoding]::new($false))
            Write-Host ("Packaging elapsed: {0:N1}s" -f $packageTimer.Elapsed.TotalSeconds)
            Invoke-Checked python @('deploy/artifacts.py','seal',$Component,$artifact,'--validation',$(if ($FullTests) { 'full' } else { 'focused' }))
            if (-not $TestPattern) {
                [IO.File]::WriteAllText($testState, $commit, [Text.UTF8Encoding]::new($false))
                [IO.File]::WriteAllText($testContext, $plan.buildContext, [Text.UTF8Encoding]::new($false))
            }
        } # Build or reuse, independently of upload success.
        $finalCommit = & git rev-parse HEAD
        $finalChanges = & git status --porcelain --untracked-files=no
        if ($LASTEXITCODE -ne 0 -or $finalCommit -ne $commit -or $finalChanges) { throw 'Source changed during artifact preparation.' }
        Invoke-Checked python @('deploy/artifacts.py','check',$Component)
        Invoke-Checked python @('deploy/artifacts.py','verify',$Component,$artifact,'--local')

        if (-not $NoUpload) {
            # Uploads are unattended: do not allow ssh to consume console stdin,
            # request a terminal or prompt for credentials. Bound connection and
            # unresponsive-peer waits while retaining normal live command output.
            $connectionOptions = @('-o','StrictHostKeyChecking=yes','-o','BatchMode=yes','-o','ConnectTimeout=10','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3')
            $sshOptions = @('-n','-T') + $connectionOptions
            $scpOptions = @('-B') + $connectionOptions
            $stage = "$name-upload-$([Guid]::NewGuid().ToString('N'))"
            $archive = Join-Path $root "private/$stage.tar.gz"
            try {
                Invoke-Checked tar.exe @('-czf', $archive, '--options', 'gzip:compression-level=1', '-C', (Join-Path $root 'private'), $name)
                $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
                Write-Host ("Compressed artifact: {0:N2} MiB" -f ((Get-Item -LiteralPath $archive).Length / 1MB))
                Invoke-Checked ssh.exe ($sshOptions + @($SshHost, "umask 077 && mkdir -p ~/personal-finance-dashboard/private/$stage"))
                Invoke-Checked scp.exe ($scpOptions + @($archive, "${SshHost}:personal-finance-dashboard/private/$stage/artifact.tar.gz"))
                Invoke-Checked ssh.exe ($sshOptions + @($SshHost, "set -e; cd ~/personal-finance-dashboard/private; echo '$hash  $stage/artifact.tar.gz' | sha256sum -c -; tar -xzf $stage/artifact.tar.gz -C $stage; test -f $stage/$name/source-commit.txt; grep -qx $commit $stage/$name/source-commit.txt; if test -e $name; then cmp $stage/$name/artifact-manifest.json $name/artifact-manifest.json; diff -qr $stage/$name $name >/dev/null; rm -r -- $stage/$name; else mv -T --no-clobber $stage/$name $name; test ! -e $stage/$name; fi; rm $stage/artifact.tar.gz; rmdir $stage"))
            } finally {
                if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
            }
            Write-Host "Uploaded private/$name"
        }
        Write-Host "Built $Component at $commit (test mode: $testMode)"
        Set-PSDebug -Off
        if ($NoUpload) {
            Write-Host "PASS: $Component selected checks and build succeeded. Local package only; upload before deploying." -ForegroundColor Green
        } else {
            Write-Host "PASS: $Component selected checks, build and upload succeeded. Ready to deploy on the Pi." -ForegroundColor Green
            Write-Host "On the Pi: git pull --ff-only origin dev"
            Write-Host "Then: sh deploy/deploy-$Component.sh"
        }
    } catch {
        Set-PSDebug -Off
        Write-Host "FAIL: $Component build/upload failed. DO NOT PROCEED." -ForegroundColor Red
        Write-Host $_.Exception.Message -ForegroundColor Red
        throw
    } finally {
        Set-PSDebug -Off
        Write-Host ("Total elapsed: {0:N1}s" -f $totalTimer.Elapsed.TotalSeconds)
        if ($log) { Write-Host "Log: $log" }
        if ($transcriptStarted) { Stop-Transcript | Out-Null }
        Pop-Location
    }
}
