# 의사랑 도우미 지우기 (1.0.x 이름 = ERP 자동 마감. spec uis-helper REQ-18117 · spec erp-auto AC-17019.4)
# - 예약 작업 둘 · 앱 폴더 · 받는 폴더 · 오류 보고 빼기 줄을 지운다. 설정 · 기록 · ERP 창 프로필(%LOCALAPPDATA%\Seoseungkwan\ErpAuto)은 물은 뒤에만 지운다
# - 지울 때 다시 지점(이음점)을 따라가지 않는다: 칸마다 보고, 폴더 지우기는 이음점을 따라가지 않는 rd로 한다
# - 보통 권한으로 켜지면 그 사용자 LOCALAPPDATA를 들고 관리자 허락을 한 번 묻는다
# - 윈도우 PowerShell 5.1에서 돈다. 이 파일은 UTF-8 BOM으로 저장한다
param(
    [string]$UserLocalAppData = ''
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

$taskFolder = '\Seoseungkwan'
$werExcluded = 'HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\ExcludedApplications'
$werDumps = @('HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps\ErpAutoAgent.exe', 'HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps\ErpAuto.exe')
$werNames = @('ErpAutoAgent.exe', 'ErpAuto.exe')

$principal = New-Object System.Security.Principal.WindowsPrincipal([System.Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'), '-UserLocalAppData', ('"' + $env:LOCALAPPDATA + '"'))
    Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $argList -Verb RunAs -Wait
    exit 0
}
if (-not $UserLocalAppData) { $UserLocalAppData = $env:LOCALAPPDATA }

function Test-Reparse([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    return (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)
}

# 폴더 하나를 지운다. 그 폴더나 위 칸이 이음점이면 지우지 않는다
function Remove-ErpFolder([string]$Path, [string[]]$Chain) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    foreach ($segment in $Chain + @($Path)) {
        if ((Test-Path -LiteralPath $segment) -and (Test-Reparse $segment)) {
            Write-Host "폴더 $segment 가 다른 곳을 가리키는 이음점이라 지우지 않았습니다." -ForegroundColor Yellow
            return
        }
    }
    & (Join-Path $env:SystemRoot 'System32\cmd.exe') /c rd /s /q "$Path"
}

$exitCode = 0
try {
    # 1. 작업 끄고 지우기
    $service = New-Object -ComObject 'Schedule.Service'
    $service.Connect()
    try {
        $folder = $service.GetFolder($taskFolder)
        foreach ($name in @('ErpAuto Tray', 'ErpAuto Agent')) {
            try { $folder.GetTask($name).Stop(0) } catch { Write-Verbose "작업 $name 없음" }
        }
        try { $folder.DeleteTask('ErpAuto Agent', 0) } catch { Write-Verbose '일꾼 작업 없음' }
        try { $folder.DeleteTask('ErpAuto Tray', 0) } catch { Write-Verbose '트레이 작업 없음' }
        if (@($folder.GetTasks(1)).Count -eq 0 -and @($folder.GetFolders(0)).Count -eq 0) {
            $service.GetFolder('\').DeleteFolder('Seoseungkwan', 0)
        }
    }
    catch { Write-Verbose '작업 폴더 없음' }
    $running = @(Get-Process -Name 'ErpAuto', 'ErpAutoAgent' -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0) {
        $running | Stop-Process -Force
        $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    }

    # 2. 앱 폴더
    $productDir = Join-Path ${env:ProgramFiles(x86)} 'Seoseungkwan\ErpAuto'
    Remove-ErpFolder $productDir @((Join-Path ${env:ProgramFiles(x86)} 'Seoseungkwan'))

    # 바탕화면 바로 가기(AC-17019.9). 1.0.x가 만든 옛 이름도 지운다
    foreach ($name in @('의사랑 도우미.lnk', 'ERP 자동 마감.lnk')) {
        $shortcut = Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) $name
        if (Test-Path -LiteralPath $shortcut) {
            try { Remove-Item -LiteralPath $shortcut -Force }
            catch { Write-Host '바탕화면의 의사랑 도우미 아이콘은 못 지웠습니다. 직접 지워 주세요.' -ForegroundColor Yellow }
        }
    }

    # 3. 받는 폴더(ErpAuto\out). 맨 위 Seoseungkwan은 비었을 때만 지운다
    $dataTop = Join-Path $env:ProgramData 'Seoseungkwan'
    $dataDir = Join-Path $env:ProgramData 'Seoseungkwan\ErpAuto'
    Remove-ErpFolder $dataDir @($env:ProgramData, $dataTop)
    if ((Test-Path -LiteralPath $dataTop) -and -not (Test-Reparse $dataTop) -and @(Get-ChildItem -LiteralPath $dataTop -Force).Count -eq 0) {
        Remove-Item -LiteralPath $dataTop -Force
    }

    # 4. 오류 보고 빼기 줄
    foreach ($name in $werNames) {
        if (Get-ItemProperty -LiteralPath $werExcluded -Name $name -ErrorAction SilentlyContinue) {
            Remove-ItemProperty -LiteralPath $werExcluded -Name $name -Force
        }
    }
    foreach ($dumps in $werDumps) {
        if (Test-Path -LiteralPath $dumps) { Remove-Item -LiteralPath $dumps -Recurse -Force }
    }

    Write-Host ''
    Write-Host '의사랑 도우미 프로그램과 예약 작업 · 받는 폴더 · 오류 보고 빼기를 지웠습니다.' -ForegroundColor Green

    # 5. 설정 · 기록 · ERP 창 프로필은 묻고 지운다
    $userData = Join-Path $UserLocalAppData 'Seoseungkwan\ErpAuto'
    if (Test-Path -LiteralPath $userData) {
        $answer = Read-Host '설정 · 기록 · 불러온 의사랑 자료 · ERP 창 로그인도 지울까요? (y/n)'
        if ($answer -match '^\s*[yY]') {
            if (Test-Reparse $userData) {
                Write-Host '설정 폴더가 이음점이라 지우지 않았습니다.' -ForegroundColor Yellow
            }
            else {
                & (Join-Path $env:SystemRoot 'System32\cmd.exe') /c rd /s /q "$userData"
                Write-Host '설정 · 기록 · ERP 창 로그인을 지웠습니다.'
            }
        }
        else {
            Write-Host "설정 · 기록은 남겨 두었습니다: $userData"
        }
    }
}
catch {
    $exitCode = 1
    Write-Host ''
    Write-Host '지우지 못했습니다.' -ForegroundColor Red
    Write-Host $_.Exception.Message
}

Write-Host ''
[void](Read-Host '엔터를 누르면 이 창이 닫힙니다')
exit $exitCode
