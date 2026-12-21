# ERP 자동 마감 zip 만들기 (spec erp-auto AC-17019.1) — 1판은 이 PC에서 만들고 서명하지 않는다(2판 erp-auto.yml이 서명)
# - 저장소 맨 위에서: powershell -NoProfile -ExecutionPolicy Bypass -File helper/install-erp-auto/make-zip.ps1
# - 트레이(ErpAuto.exe) · 일꾼(ErpAutoAgent.exe) 빌드 결과를 app\ 하나로 합치고, 설치 파일과 tasks\ XML을 맨 위에 둔다
# - -NoBuild면 이미 있는 bin/Release/net48을 그대로 쓴다
param(
    [string]$Version = '1.0.3',
    [switch]$NoBuild
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location -LiteralPath $repo

$trayBin = 'helper/src/ErpAuto.Tray/bin/Release/net48'
$agentBin = 'helper/src/ErpAuto.Agent/bin/Release/net48'

if (-not $NoBuild) {
    dotnet build helper/ErpAuto.sln -c Release
    if ($LASTEXITCODE -ne 0) { throw "dotnet build 실패 (exit $LASTEXITCODE)" }
}
if (-not (Test-Path -LiteralPath (Join-Path $trayBin 'ErpAuto.exe'))) { throw "$trayBin 에 ErpAuto.exe 가 없다" }
if (-not (Test-Path -LiteralPath (Join-Path $agentBin 'ErpAutoAgent.exe'))) { throw "$agentBin 에 ErpAutoAgent.exe 가 없다" }

$dist = Join-Path $repo 'dist'
$stage = Join-Path $dist "erp-auto-$Version"
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
$app = Join-Path $stage 'app'
New-Item -ItemType Directory -Force -Path $app | Out-Null

# app\: 트레이 먼저, 일꾼 다음(같은 이름 DLL은 같은 빌드라 같다). 디버그 기호 · 시험 파일은 넣지 않는다
foreach ($bin in @($trayBin, $agentBin)) {
    Get-ChildItem -LiteralPath $bin -File |
        Where-Object { $_.Extension -notin @('.pdb', '.xml') } |
        Copy-Item -Destination $app -Force
}

# 맨 위: 설치.cmd · install.ps1 · uninstall.ps1 · README.md · tasks\
foreach ($name in @('설치.cmd', 'install.ps1', 'uninstall.ps1', 'README.md')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $stage -Force
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'tasks') -Destination (Join-Path $stage 'tasks') -Recurse -Force

$zip = Join-Path $dist "erp-auto-$Version.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Compress-Archive -Path "$stage\*" -DestinationPath $zip
Write-Output "만든 zip: $zip (서명 없음)"
