[CmdletBinding()]
param([switch]$Parallel, [switch]$Plan, [switch]$NoUpload)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
try {
    if ($Plan) {
        foreach ($component in @('frontend','backend')) {
            $json = & python deploy/artifacts.py plan $component
            if ($LASTEXITCODE -ne 0) { throw "Cannot plan $component" }
            $decision = $json | ConvertFrom-Json
            Write-Host "$component : $(if ($decision.reuse) { 'reuse validated artifact' } else { 'build and validate' }) [$($decision.fingerprint)]"
        }
        return
    }
    if ($Parallel) {
        $os = Get-CimInstance Win32_OperatingSystem
        if ([Environment]::ProcessorCount -lt 4 -or $os.FreePhysicalMemory -lt 8MB) {
            Write-Warning 'Parallel builds require four logical CPUs and 8 GiB available RAM; using sequential builds.'
            $Parallel = $false
        }
    }
    if ($Parallel) {
        $jobs = @()
        try {
            foreach ($component in @('frontend','backend')) {
                $jobs += Start-Job -ArgumentList $root,$component,[bool]$NoUpload -ScriptBlock {
                    param($root,$component,$localOnly)
                    & powershell.exe -NoProfile -File "$root/deploy/build-$component.ps1" @($(if ($localOnly) { '-NoUpload' }))
                    if ($LASTEXITCODE -ne 0) { throw "$component failed ($LASTEXITCODE)" }
                }
            }
            while (@($jobs | Where-Object State -in @('Running','NotStarted')).Count) {
                $jobs | Receive-Job -ErrorAction Stop
                $jobs | Where-Object State -in @('Running','NotStarted') | Wait-Job -Any -Timeout 1 | Out-Null
            }
            $jobs | Receive-Job -ErrorAction Stop
            if (@($jobs | Where-Object State -ne Completed).Count) { throw 'Component build failed.' }
        } finally { $jobs | Remove-Job -Force }
    } else {
        foreach ($component in @('frontend','backend')) {
            & "$PSScriptRoot/build-$component.ps1" -NoUpload:$NoUpload
        }
    }
} finally { Pop-Location }
