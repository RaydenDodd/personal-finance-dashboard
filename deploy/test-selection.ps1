function Test-PackageValidationChange {
    param([string]$File, [string]$Base, [string]$Commit)
    try {
        $beforeText = & git show "${Base}:$File" 2>$null
        if ($LASTEXITCODE -ne 0) { return $true }
        $afterText = & git show "${Commit}:$File" 2>$null
        if ($LASTEXITCODE -ne 0) { return $true }
        $before = $beforeText -join "`n" | ConvertFrom-Json
        $after = $afterText -join "`n" | ConvertFrom-Json
        foreach ($field in @('dependencies','devDependencies','optionalDependencies','peerDependencies','overrides','engines','volta','workspaces','type')) {
            if (($before.$field | ConvertTo-Json -Depth 100 -Compress) -ne ($after.$field | ConvertTo-Json -Depth 100 -Compress)) { return $true }
        }
        foreach ($script in @('build','prebuild','postbuild','typecheck','test','test:unit','pretest','posttest','test:lint-rules','postinstall')) {
            if ($before.scripts.$script -ne $after.scripts.$script) { return $true }
        }
        return $false
    } catch { return $true }
}

# Pure selection policy plus bounded Git reads; no tests/builds/network are run here.
function Get-ComponentTestSelection {
    param([string]$Component, [string]$Commit, [string]$TestBase, [string]$TestPattern, [switch]$FullTests, [string]$Baseline)
    if ($FullTests -and ($TestBase -or $TestPattern)) { throw 'Use -FullTests alone.' }
    if ($TestBase -and $TestPattern) { throw 'Use either -TestBase or -TestPattern.' }
    if ($FullTests) { return @{ Mode = 'full'; Reason = 'explicit full suite'; Files = @(); Base = $null } }
    if ($TestPattern) { return @{ Mode = 'pattern'; Reason = "explicit pattern: $TestPattern"; Files = @(); Base = $null } }
    $baseRef = $TestBase
    if (-not $baseRef -and $Baseline) {
        $saved = & git rev-parse --verify --quiet "$Baseline^{commit}"
        if ($LASTEXITCODE -eq 0) {
            & git merge-base --is-ancestor $saved $Commit
            if ($LASTEXITCODE -eq 0) { $baseRef = $saved }
        }
    }
    if (-not $baseRef) { $baseRef = "$Commit^" }
    # --quiet prevents an expected missing ref becoming a terminating native-stderr error on Windows.
    $resolved = & git rev-parse --verify --quiet "$baseRef^{commit}"
    if ($LASTEXITCODE -ne 0) { throw "No valid previous commit for '$baseRef'. Supply -TestBase or -FullTests; no suite was started." }
    & git merge-base --is-ancestor $resolved $Commit
    if ($LASTEXITCODE -ne 0) { throw "Test base '$baseRef' is not an ancestor of the current commit." }
    $changed = @(& git diff --name-only --diff-filter=ACMRD $resolved $Commit)
    if ($LASTEXITCODE -ne 0) { throw 'Could not determine affected test inputs.' }
    $changed = @($changed | Where-Object { $_ -like "packages/$Component/*" -or $_ -like 'packages/shared/*' -or $_ -in @('package.json','package-lock.json','tsconfig.json','.npmrc') -or $_ -match '^tsconfig[^/]*\.json$' -or $_ -like 'patches/*' })
    # Public assets and packaging are not compiler/test configuration changes.
    $broad = @($changed | Where-Object {
        ($_ -in @('package.json',"packages/$Component/package.json",'packages/shared/package.json') -and (Test-PackageValidationChange -File $_ -Base $resolved -Commit $Commit)) -or
        $_ -eq 'package-lock.json' -or
        $_ -match '(^|/)(tsconfig[^/]*\.json|(?:jest|vitest|vite)\.config[^/]*|.*test.*setup[^/]*|setup[^/]*[Tt]est[^/]*|\.npmrc)$' -or
        $_ -like 'patches/*'
    })
    $files = @($changed | Where-Object { $_ -match '\.[cm]?[jt]sx?$|\.vue$' } | ForEach-Object { $_ -replace "^packages/$Component/", '' -replace '^packages/shared/', '../shared/' })
    if ($broad.Count) { return @{ Mode = 'full'; Reason = "dependency/compiler/test configuration changed: $($broad -join ', ')"; Files = $files; Base = $resolved } }
    return @{ Mode = 'related'; Reason = 'dependency-aware focused tests'; Files = $files; Base = $resolved }
}

function Split-RelatedTestFiles {
    param([string[]]$Files, [int]$MaximumLength = 3500)
    $chunk = @()
    $length = 0
    foreach ($file in $Files) {
        if ($chunk.Count -and $length + $file.Length + 3 -gt $MaximumLength) {
            [PSCustomObject]@{ Files = $chunk }
            $chunk = @(); $length = 0
        }
        $chunk += $file
        $length += $file.Length + 3
    }
    if ($chunk.Count) { [PSCustomObject]@{ Files = $chunk } }
}
