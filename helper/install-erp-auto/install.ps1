# 의사랑 도우미 설치 (1.0.x 이름 = ERP 자동 마감. spec uis-helper REQ-18117 · spec erp-auto AC-17019.1 · .2, AC-17012.1 · .5, design.md 15절)
# - 설치.cmd가 부른다. 보통 권한으로 켜지면 그 사용자 SID를 들고 UAC를 꼭 한 번 물어 높은 권한으로 다시 켠다
# - 높은 권한 쪽 차례: 돌던 것 끄기 → 앱 폴더 복사 → 받는 폴더 줄 → 오류 보고 빼기 → 예약 작업 둘 → 트레이 켜기(첫 설정 창)
# - 레지스트리는 오류 보고 빼기 두 자리만 쓴다(AC-17021.2)
# - 윈도우 PowerShell 5.1에서 돈다. 한글 문구가 깨지지 않게 이 파일은 UTF-8 BOM으로 저장한다
param(
    [string]$UserSid = '',
    [string]$UserName = ''
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0

$appSource = Join-Path $PSScriptRoot 'app'
$taskXmlDir = Join-Path $PSScriptRoot 'tasks'
$taskFolder = '\Seoseungkwan'
$taskSddl = 'D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;__USER_SID__)'
# 받는 폴더 줄 권한(AC-17012.1): 세 칸 모두 주인 BA · 물려받기 끊음 · SY/BA 모두. 맨 위(Seoseungkwan)만 Users 읽기(이 폴더만)
$topSddl = 'O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;0x1200a9;;;BU)'
$innerSddl = 'O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)'
# 오류 보고 빼기(AC-17012.5): 일꾼 · 트레이(자료 불러오기 동안 엑셀을 메모리에 듦)가 죽어도 메모리 덤프가 남거나 보내지지 않게
$werExcluded = 'HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\ExcludedApplications'
$werDumps = @('HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps\ErpAutoAgent.exe', 'HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps\ErpAuto.exe')
$werNames = @('ErpAutoAgent.exe', 'ErpAuto.exe')
# 1.0.x의 옛 바로 가기가 안 지워지고 남았나
$oldShortcut = $false

function Test-Admin {
    $principal = New-Object System.Security.Principal.WindowsPrincipal([System.Security.Principal.WindowsIdentity]::GetCurrent())
    return $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
}

# 처음부터 높은 권한으로 켜지는 PC는 SID를 들고 올 보통 권한 쪽이 없다(AC-17019.6) → 이 화면을 쓰는 사용자를 찾는다
function Get-DesktopUserSid {
    $session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
    $sids = @()
    try {
        $shells = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='explorer.exe' AND SessionId=$session")
        $sids = @($shells | ForEach-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid } | Where-Object { $_ } | Sort-Object -Unique)
    }
    catch { Write-Verbose '화면 주인을 못 물어봄' }
    if ($sids.Count -eq 1) { return $sids[0] }
    return [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
}

# 1. 보통 권한이면: 이 사용자 SID를 적어 들고 UAC 한 번으로 높은 권한 PowerShell을 켠 뒤 끝난다
if (-not (Test-Admin)) {
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'), '-UserSid', $sid, '-UserName', ('"' + $identity.Name + '"'))
    try {
        $child = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList $argList -Verb RunAs -Wait -PassThru
    }
    catch {
        Write-Host ''
        Write-Host '설치하지 못했습니다. 관리자 허락 창에서 [예]를 눌러야 설치됩니다.' -ForegroundColor Red
        Write-Host $_.Exception.Message
        Write-Host ''
        [void](Read-Host '엔터를 누르면 이 창이 닫힙니다')
        exit 40
    }
    # 0 = 깔림, 40 = 저쪽 창이 까닭을 이미 보임, -1073741510 = 결과를 본 사람이 엔터 대신 X로 닫음. 그 밖은 관리자 창이 까닭 없이 꺼진 것이라 여기서 알린다(AC-17019.7)
    if ($null -ne $child.ExitCode -and $child.ExitCode -notin @(0, 40, -1073741510)) {
        Write-Host ''
        Write-Host "설치하지 못했습니다. 관리자 창이 바로 닫혔습니다. (번호 $($child.ExitCode))" -ForegroundColor Red
        Write-Host '다른 컴퓨터의 공유 폴더나 USB에서 눌렀다면, 푼 폴더를 바탕화면으로 옮긴 뒤 다시 눌러 주세요.'
        Write-Host '그래도 안 되면 이 창을 사진으로 찍어 보내 주세요.'
        Write-Host ''
        [void](Read-Host '엔터를 누르면 이 창이 닫힙니다')
        exit 40
    }
    exit 0
}

function Assert-NotReparse([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $item = Get-Item -LiteralPath $Path -Force
    if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "폴더 $Path 가 다른 곳을 가리키는 이음점이라 멈췄습니다. 이 창을 사진으로 찍어 보내 주세요."
    }
}

# 한 칸: 다시 지점이 아닌지 보고, 없으면 만들고, 있든 없든 권한을 SDDL 그대로 다시 맞춘다
function Set-ErpFolder([string]$Parent, [string]$Name, [string]$sddl) {
    Assert-NotReparse $Parent
    $path = Join-Path $Parent $Name
    Assert-NotReparse $path
    if (-not (Test-Path -LiteralPath $path)) { New-Item -ItemType Directory -Path $path | Out-Null }
    Assert-NotReparse $path
    $security = New-Object System.Security.AccessControl.DirectorySecurity
    $security.SetSecurityDescriptorSddlForm($sddl)
    (Get-Item -LiteralPath $path -Force).SetAccessControl($security)
    return $path
}

# 받는 폴더 줄: %ProgramData% → Seoseungkwan → ErpAuto → out
function Set-OutChain {
    $programData = $env:ProgramData
    if (-not $programData) { throw 'ProgramData 폴더를 찾지 못했습니다.' }
    Assert-NotReparse $programData
    $top = Set-ErpFolder $programData 'Seoseungkwan' $topSddl
    $mid = Set-ErpFolder $top 'ErpAuto' $innerSddl
    $out = Set-ErpFolder $mid 'out' $innerSddl
    return $out
}

function Set-WerExclusion {
    if (-not (Test-Path -LiteralPath $werExcluded)) { New-Item -Path $werExcluded -Force | Out-Null }
    foreach ($name in $werNames) {
        New-ItemProperty -LiteralPath $werExcluded -Name $name -Value 1 -PropertyType DWord -Force | Out-Null
    }
    foreach ($dumps in $werDumps) {
        if (-not (Test-Path -LiteralPath $dumps)) { New-Item -Path $dumps -Force | Out-Null }
        New-ItemProperty -LiteralPath $dumps -Name 'DumpCount' -Value 0 -PropertyType DWord -Force | Out-Null
    }
}

function Get-ErpTaskFolder($service) {
    $root = $service.GetFolder('\')
    try { return $service.GetFolder($taskFolder) }
    catch { return $root.CreateFolder('Seoseungkwan', $null) }
}

# 예약 작업 하나: XML 틀의 SID · 앱 폴더 자리를 채워 작업 폴더 \Seoseungkwan\에 같은 보안 글로 적는다
function Register-ErpTask([string]$Name, [string]$Xml) {
    $file = Join-Path $taskXmlDir $Xml
    $xml = [System.IO.File]::ReadAllText($file, [System.Text.Encoding]::UTF8)
    $xml = $xml.Replace('__USER_SID__', $UserSid).Replace('__APP_DIR__', $appDir)
    $sddl = $taskSddl.Replace('__USER_SID__', $UserSid)
    $service = New-Object -ComObject 'Schedule.Service'
    $service.Connect()
    $folder = Get-ErpTaskFolder $service
    # 6 = 만들거나 바꾸기, 3 = 로그인한 그 사용자 토큰
    [void]$folder.RegisterTask($Name, $xml, 6, $null, $null, 3, $sddl)
    return $folder
}

# 돌던 트레이 · 일꾼을 끈다(켜져 있으면 파일을 덮어쓸 수 없다)
function Stop-ErpAuto {
    $service = New-Object -ComObject 'Schedule.Service'
    $service.Connect()
    try {
        $folder = $service.GetFolder($taskFolder)
        foreach ($name in @('ErpAuto Tray', 'ErpAuto Agent')) {
            try { $folder.GetTask($name).Stop(0) } catch { Write-Verbose "작업 $name 없음" }
        }
    }
    catch { Write-Verbose '작업 폴더 없음(처음 설치)' }
    $running = @(Get-Process -Name 'ErpAuto', 'ErpAutoAgent' -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0) {
        $running | Stop-Process -Force
        $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    }
}

# 바탕화면 바로 가기(AC-17019.9 · uis-helper AC-18117.2). 1.0.x가 만든 옛 이름은 새 것을 만든 뒤 지운다. 못 만들어도 설치는 끝낸다. 제품 폴더에 만들어 복사한다(복사본이 바탕화면 권한을 물려받게)
function Set-DesktopShortcut {
    try {
        $made = Join-Path $productDir 'ErpAuto.lnk'
        $link = (New-Object -ComObject 'WScript.Shell').CreateShortcut($made)
        $link.TargetPath = Join-Path $appDir 'ErpAuto.exe'
        $link.Arguments = '/open'
        $link.WorkingDirectory = $appDir
        $link.Save()
        $desktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
        Copy-Item -LiteralPath $made -Destination (Join-Path $desktop '의사랑 도우미.lnk') -Force
        $old = Join-Path $desktop 'ERP 자동 마감.lnk'
        if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue }
        $script:oldShortcut = Test-Path -LiteralPath $old
        return $true
    }
    catch { return $false }
}

# 방금 켠 트레이에게 설정 창을 열어 달라고 알린다(켜질 때까지 15초 기다림). 못 해도 바로 가기로 열 수 있다
function Open-SettingsWindow {
    for ($i = 0; $i -lt 30; $i++) {
        try {
            $signal = [System.Threading.EventWaitHandle]::OpenExisting('Local\Seoseungkwan.ErpAuto.Tray.Show')
            [void]$signal.Set()
            $signal.Dispose()
            return
        }
        catch { Start-Sleep -Milliseconds 500 }
    }
}

# 앱 폴더를 비운다(AC-17019.10). 폴더 자체는 지우지 않는다: 누가 그 폴더를 열어 두면 폴더만 못 지워 설치가 멈추고, 안의 파일은 이미 다 지워진 뒤다
function Clear-AppFolder {
    Assert-NotReparse $appDir
    if (-not (Test-Path -LiteralPath $appDir)) {
        New-Item -ItemType Directory -Path $appDir | Out-Null
        return
    }
    for ($i = 1; ; $i++) {
        try {
            Get-ChildItem -LiteralPath $appDir -Force | Remove-Item -Recurse -Force
            return
        }
        catch {
            if ($i -ge 5) { throw "옛 프로그램 파일을 쓰고 있는 프로그램이 있습니다. 컴퓨터를 껐다 켠 뒤 설치.cmd를 다시 눌러 주세요.`r`n$($_.Exception.Message)" }
            Start-Sleep -Seconds 1
        }
    }
}

$exitCode = 0
try {
    if (-not $UserSid) { $UserSid = Get-DesktopUserSid }
    if ($UserSid -notmatch '^S-1-(5-21|12-1)-[0-9-]+$') { throw '설치할 사용자를 알지 못했습니다. 설치.cmd를 두 번 눌러 다시 해 주세요.' }
    foreach ($exe in @('ErpAuto.exe', 'ErpAutoAgent.exe')) {
        if (-not (Test-Path -LiteralPath (Join-Path $appSource $exe))) {
            throw "설치할 파일이 없습니다. 받은 zip을 오른쪽 클릭 → '모두 압축 풀기'를 한 뒤, 푼 폴더에서 설치.cmd를 누르세요."
        }
    }
    $appDir = Join-Path ${env:ProgramFiles(x86)} 'Seoseungkwan\ErpAuto\app'
    $productDir = Split-Path -Parent $appDir

    # 2. 돌던 것 끄기
    Stop-ErpAuto

    # 3. 앱 폴더 복사(Program Files 아래라 관리자만 고칠 수 있다). 옛 파일은 지우고 새로 넣는다
    New-Item -ItemType Directory -Force -Path $productDir | Out-Null
    Clear-AppFolder
    Get-ChildItem -LiteralPath $appSource -Force | Copy-Item -Destination $appDir -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'uninstall.ps1') -Destination $productDir -Force
    Get-ChildItem -LiteralPath $appDir -File -Recurse | Unblock-File

    # 4. 받는 폴더 줄과 권한
    [void](Set-OutChain)

    # 5. 오류 보고 빼기
    Set-WerExclusion

    # 6. 예약 작업 둘
    [void](Register-ErpTask -Name 'ErpAuto Agent' -Xml 'agent.xml')
    $folder = Register-ErpTask -Name 'ErpAuto Tray' -Xml 'tray.xml'

    # 7. 트레이를 그 사용자의 보통 권한으로 켠다
    [void]$folder.GetTask('ErpAuto Tray').Run($null)

    # 8. 바탕화면 바로 가기, 설정 창 한 번 열기
    $shortcut = Set-DesktopShortcut
    Open-SettingsWindow

    Write-Host ''
    Write-Host '의사랑 도우미를 설치했습니다.' -ForegroundColor Green
    Write-Host "설치한 곳: $appDir"
    if ($shortcut) { Write-Host '설정 창은 바탕화면의 [의사랑 도우미]를 두 번 누르면 열립니다.' }
    else { Write-Host '바탕화면 아이콘은 못 만들었습니다. 오른쪽 아래 시계 옆 ^ 안의 의사랑 도우미 아이콘을 두 번 누르면 열립니다.' -ForegroundColor Yellow }
    if ($oldShortcut) { Write-Host '바탕화면의 옛 아이콘 [ERP 자동 마감]은 못 지웠습니다. 직접 지워 주세요.' -ForegroundColor Yellow }
    Write-Host '프로그램은 컴퓨터를 켤 때마다 저절로 켜집니다.'
    Write-Host '다음 새 판부터는 저절로 받습니다.'
    Write-Host '처음 깔았으면 자동 채우기는 꺼져 있습니다. 설정 창에서 [지금 채우기]로 하루를 먼저 해 본 뒤 켜 주세요.'
    Write-Host '앞 판에서 올렸으면 쓰던 설정 그대로입니다.'
}
catch {
    $exitCode = 40
    Write-Host ''
    Write-Host '설치하지 못했습니다.' -ForegroundColor Red
    Write-Host $_.Exception.Message
    Write-Host '이 창을 사진으로 찍어 보내 주세요.'
}

Write-Host ''
[void](Read-Host '엔터를 누르면 이 창이 닫힙니다')
exit $exitCode
