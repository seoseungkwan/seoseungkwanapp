# 의사랑 도우미 zip 만들기 (spec uis-helper REQ-18116 · 18117, spec erp-auto AC-17019.1). 판은 helper/ErpAuto.props 한 곳에서 읽는다
# - 판 내기는 .github/workflows/uis-helper.yml이 이 스크립트 → check-zip.ps1 → 서명 차례로 한다. 여기서는 서명하지 않는다
# - 저장소 맨 위에서: powershell -NoProfile -ExecutionPolicy Bypass -File helper/install-erp-auto/make-zip.ps1
# - 트레이(ErpAuto.exe) · 일꾼(ErpAutoAgent.exe) 빌드 결과를 app\ 하나로 합치고, 설치 파일과 tasks\ XML을 맨 위에 둔다
# - -NoBuild면 이미 있는 bin/Release/net48을 그대로 쓴다
param(
    [switch]$NoBuild
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location -LiteralPath $repo

$Version = ([xml](Get-Content -Raw -LiteralPath 'helper/ErpAuto.props')).SelectSingleNode('/Project/PropertyGroup/Version').InnerText.Trim()
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "ErpAuto.props의 Version이 틀렸다: $Version" }

$trayBin = 'helper/src/ErpAuto.Tray/bin/Release/net48'
$agentBin = 'helper/src/ErpAuto.Agent/bin/Release/net48'

if (-not $NoBuild) {
    foreach ($project in @('helper/src/ErpAuto.Tray', 'helper/src/ErpAuto.Agent')) {
        dotnet build $project -c Release
        if ($LASTEXITCODE -ne 0) { throw "dotnet build 실패 (exit $LASTEXITCODE)" }
    }
}
if (-not (Test-Path -LiteralPath (Join-Path $trayBin 'ErpAuto.exe'))) { throw "$trayBin 에 ErpAuto.exe 가 없다" }
if (-not (Test-Path -LiteralPath (Join-Path $agentBin 'ErpAutoAgent.exe'))) { throw "$agentBin 에 ErpAutoAgent.exe 가 없다" }

$dist = Join-Path $repo 'dist'
$stage = Join-Path $dist "uis-helper-$Version"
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

$zip = Join-Path $dist "uis-helper-$Version.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
# Compress-Archive는 윈도우 PowerShell 5.1에서 이름을 app\ErpAuto.exe처럼 적는데, 도우미는 app/ErpAuto.exe 모양만 새 판으로 받는다 → 직접 적는다
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$to = [System.IO.Compression.ZipFile]::Open($zip, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in Get-ChildItem -LiteralPath $stage -Recurse -File | Sort-Object FullName) {
        $name = $file.FullName.Substring($stage.Length + 1).Replace('\', '/')
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($to, $file.FullName, $name)
    }
}
finally { $to.Dispose() }
Write-Output "만든 zip: $zip (서명 없음)"
