# CoFly MSFS 2020 & MSFS 2024 Community Klasoru Otomatik Kurulum Araci
param(
    [string]$CommunityPath = ""
)

$ErrorActionPreference = "Stop"
$TargetName = "cofly-wasm-bridge"

# Hem Masaustu dagitim paketinde (.\Community\cofly-wasm-bridge) hem repo icinde (..\wasm\cofly-wasm-bridge) calisir
$PossibleSources = @(
    (Join-Path $PSScriptRoot "Community\cofly-wasm-bridge"),
    (Join-Path $PSScriptRoot "..\wasm\cofly-wasm-bridge")
)
$SourceDir = $null
foreach ($s in $PossibleSources) {
    if (Test-Path (Join-Path $s "manifest.json")) {
        $SourceDir = $s
        break
    }
}

Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  CoFly WASM Bridge - MSFS Community Kurulumu    " -ForegroundColor Cyan
Write-Host "=================================================" -ForegroundColor Cyan

$CandidateEntries = @(
    @{ Name = "MSFS 2024 (MS Store)"; Cfg = "$env:LOCALAPPDATA\Packages\Microsoft.Limitless_8wekyb3d8bbwe\LocalCache\UserCfg.opt"; Fallback = "$env:LOCALAPPDATA\Packages\Microsoft.Limitless_8wekyb3d8bbwe\LocalCache\Packages\Community" },
    @{ Name = "MSFS 2024 (Steam)";    Cfg = "$env:APPDATA\Microsoft Flight Simulator 2024\UserCfg.opt"; Fallback = "$env:APPDATA\Microsoft Flight Simulator 2024\Packages\Community" },
    @{ Name = "MSFS 2020 (MS Store)"; Cfg = "$env:LOCALAPPDATA\Packages\Microsoft.FlightSimulator_8wekyb3d8bbwe\LocalCache\UserCfg.opt"; Fallback = "$env:LOCALAPPDATA\Packages\Microsoft.FlightSimulator_8wekyb3d8bbwe\LocalCache\Packages\Community" },
    @{ Name = "MSFS 2020 (Steam)";    Cfg = "$env:APPDATA\Microsoft Flight Simulator\UserCfg.opt"; Fallback = "$env:APPDATA\Microsoft Flight Simulator\Packages\Community" }
)

$DetectedPaths = New-Object System.Collections.Generic.List[string]

if ($CommunityPath -and (Test-Path $CommunityPath)) {
    $DetectedPaths.Add($CommunityPath)
} else {
    foreach ($entry in $CandidateEntries) {
        if (Test-Path $entry.Cfg) {
            $lines = Get-Content -Path $entry.Cfg -Encoding UTF8
            foreach ($line in $lines) {
                if ($line -match 'InstalledPackagesPath\s+"([^"]+)"') {
                    $pkgBase = $Matches[1].Trim()
                    $comm = Join-Path $pkgBase "Community"
                    if ((Test-Path $pkgBase) -and -not (Test-Path $comm)) {
                        New-Item -ItemType Directory -Path $comm -Force | Out-Null
                    }
                    if ((Test-Path $comm) -and -not $DetectedPaths.Contains($comm)) {
                        Write-Host "[BULUNDU - $($entry.Name)] $comm" -ForegroundColor Green
                        $DetectedPaths.Add($comm)
                    }
                }
            }
        }
        if ((Test-Path $entry.Fallback) -and -not $DetectedPaths.Contains($entry.Fallback)) {
            Write-Host "[BULUNDU - $($entry.Name)] $($entry.Fallback)" -ForegroundColor Green
            $DetectedPaths.Add($entry.Fallback)
        }
    }
}

if ($DetectedPaths.Count -eq 0) {
    Write-Host "[UYARI] Standart konumlarda MSFS Community klasoru bulunamadi." -ForegroundColor Yellow
    $Manual = Read-Host "Lutfen MSFS Community klasor yolunu yapistirin (orn: D:\MSFS2024\Community)"
    if (-not $Manual -or -not (Test-Path $Manual)) {
        throw "Gecerli bir Community klasoru girilmedi: $Manual"
    }
    $DetectedPaths.Add($Manual)
}

foreach ($CommDir in $DetectedPaths) {
    $DestDir = Join-Path $CommDir $TargetName
    New-Item -ItemType Directory -Path (Join-Path $DestDir "modules") -Force | Out-Null

    if ($SourceDir) {
        Copy-Item -Path (Join-Path $SourceDir "manifest.json") -Destination (Join-Path $DestDir "manifest.json") -Force
        Copy-Item -Path (Join-Path $SourceDir "layout.json") -Destination (Join-Path $DestDir "layout.json") -Force
        $WasmBin = Join-Path $SourceDir "modules\cofly-wasm-bridge.wasm"
        if (Test-Path $WasmBin) {
            Copy-Item -Path $WasmBin -Destination (Join-Path $DestDir "modules\cofly-wasm-bridge.wasm") -Force
        }
    } else {
        '{"dependencies":[],"content_type":"MISC","title":"CoFly WASM Bridge","manufacturer":"CoFly","creator":"CoFly Team","package_version":"0.2.0","minimum_game_version":"1.30.0"}' | Set-Content -Path (Join-Path $DestDir "manifest.json") -Encoding UTF8
        '{"content":[]}' | Set-Content -Path (Join-Path $DestDir "layout.json") -Encoding UTF8
    }

    Write-Host "[KURULDU] $DestDir" -ForegroundColor Cyan
}

Write-Host ""
Write-Host "Tum MSFS Community kurulumlari basariyla tamamlandi!" -ForegroundColor Green
