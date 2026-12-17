# MediAi AI 컴퓨터 켜기 (specs/mediai REQ-13004 AC-13004.6, design.md 9절, ADR-079)
# - 하는 일: Ollama가 우리 사이트의 물음만 더 받고 메모리에 앞 글을 쌓지 않게 정하고, 모델 둘이 없으면 받고, 윈도우를 켤 때 저절로 돌게 바로 가기를 두고, AI 컴퓨터 창(/mediai/computer)을 연다
# - 몇 번을 눌러도 된다. 이미 된 것은 건너뛴다
# - 관리자 권한이 필요 없다. 이 윈도우 사용자의 폴더(%LOCALAPPDATA%\MediAi) · 환경 변수 둘(OLLAMA_ORIGINS · LLAMA_ARG_CACHE_RAM) · 바로 가기 둘만 쓴다
# - 윈도우 PowerShell 5.1(윈도우 10·11 기본)에서 돈다. 한글이 깨지지 않게 이 파일은 UTF-8 BOM으로 저장한다
# - 부르는 법: 처음에는 AI컴퓨터-켜기.cmd, 그다음부터는 바탕화면의 'MediAi 켜기'. 윈도우를 켤 때는 시작 프로그램의 바로 가기가 -AtLogon을 붙여 부른다
param([switch]$AtLogon, [string]$ChatModel, [string]$Profile)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
$ProgressPreference = 'SilentlyContinue'

$SiteOrigin = 'https://n-medi.vercel.app'
$ComputerUrl = "$SiteOrigin/mediai/computer"
$OllamaUrl = 'http://127.0.0.1:11434'
# 처음 켤 때의 답 모델. 찾기 모델은 기존 색인과 같은 bge-m3로 고정한다
$DefaultModel = 'qwen3.5:4b'
# Ollama 안의 llama.cpp가 질문마다 앞 글 기억을 메모리에 쌓는 한도(MiB). 정하지 않으면 8GB까지 쌓아 16GB 컴퓨터가 크게 느려진다. 0이면 쌓지 않고, 답은 그대로다
$CacheRam = '0'
$Place = Join-Path $env:LOCALAPPDATA 'MediAi'
$ShortcutName = 'MediAi 켜기.lnk'
$script:Reason = ''

# 까닭을 아는 멈춤. 글을 그대로 화면에 보인다
function Stop-WithReason([string]$Text) {
    $script:Reason = $Text
    throw $Text
}

# 설정에는 답 모델 이름과 실행 방식만 둔다. 주소, 질문, 답, 로그인 정보는 받지 않는다
function Assert-Settings([object]$Settings) {
    if ($null -eq $Settings -or $Settings -isnot [pscustomobject]) {
        Stop-WithReason 'AI 설정을 읽지 못했어요. README의 설정 복구 방법을 확인해 주세요.'
    }
    $keys = @($Settings.PSObject.Properties.Name)
    if ($keys.Count -ne 2 -or $keys -cnotcontains 'model' -or $keys -cnotcontains 'profile') {
        Stop-WithReason 'AI 설정에는 이름과 실행 방식만 넣을 수 있어요. README의 설정 복구 방법을 확인해 주세요.'
    }
    $name = $Settings.model
    if ($name -isnot [string] -or $name.Length -gt 120 -or $name -cnotmatch '\A[A-Za-z0-9][A-Za-z0-9._:/-]*\z' -or $name.Contains('//') -or $name.Contains('..') -or $name -match '(?:^|[-:])cloud(?:$|[-:])') {
        Stop-WithReason '고른 AI 이름을 사용할 수 없어요. 이 컴퓨터에 설치한 로컬 AI 이름을 확인해 주세요.'
    }
    if ($Settings.profile -isnot [string] -or @('standard', 'quality') -cnotcontains $Settings.profile) {
        Stop-WithReason 'AI 실행 방식은 standard 또는 quality로 적어 주세요.'
    }
    return [pscustomobject][ordered]@{ model = $name; profile = $Settings.profile }
}

# ConvertFrom-Json은 같은 이름이 두 번 나오면 마지막 값만 남기므로, 두 문자열 필드의 JSON 모양도 먼저 확인한다
function Read-Settings([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try {
        $raw = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
        $jsonString = '"(?:[^"\\\x00-\x1f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"'
        $shape = '\A\s*\{\s*"(?<first>model|profile)"\s*:\s*' + $jsonString + '\s*,\s*"(?<second>model|profile)"\s*:\s*' + $jsonString + '\s*\}\s*\z'
        if ($null -eq $raw -or $raw.Length -gt 1024 -or $raw -cnotmatch $shape -or $Matches.first -ceq $Matches.second) { throw 'settings' }
        return Assert-Settings ($raw | ConvertFrom-Json)
    }
    catch {
        Stop-WithReason '저장된 AI 설정을 읽지 못했어요. README의 설정 복구 방법을 확인해 주세요.'
    }
}

# 명시한 값만 저장된 값에 덮어쓴다. 저장 파일이 깨졌으면 인수가 있어도 멈춘다
function Resolve-Settings([string]$Path, [System.Collections.IDictionary]$Overrides) {
    $settings = Read-Settings $Path
    if ($null -eq $settings) { $settings = [pscustomobject]@{ model = $DefaultModel; profile = 'standard' } }
    if ($Overrides.Keys -contains 'ChatModel') { $settings.model = $Overrides['ChatModel'] }
    if ($Overrides.Keys -contains 'Profile') { $settings.profile = $Overrides['Profile'] }
    return Assert-Settings $settings
}

# 설치까지 확인된 설정만 파일 하나로 바꿔 놓는다. 바로 가기와 다음 실행은 이 두 값만 다시 읽는다
function Save-Settings([object]$Settings) {
    $safe = Assert-Settings $Settings
    New-Item -ItemType Directory -Force -Path $Place | Out-Null
    $pending = Join-Path $Place 'settings.json.tmp'
    Set-Content -LiteralPath $pending -Value ($safe | ConvertTo-Json -Compress) -Encoding UTF8
    Move-Item -LiteralPath $pending -Destination (Join-Path $Place 'settings.json') -Force
}

function Get-ComputerUrl([object]$Settings) {
    $safe = Assert-Settings $Settings
    return "$SiteOrigin/mediai/computer#model=$([Uri]::EscapeDataString($safe.model))&profile=$($safe.profile)"
}

# 사용자 선택은 이미 설치된 답 모델과 bge-m3를 함께 요구한다. 큰 파일을 저절로 받지 않는다
function Get-MissingModels([object]$Settings, [string[]]$Have) {
    $safe = Assert-Settings $Settings
    $models = @($safe.model, 'bge-m3')
    $need = @($models | Where-Object { $Have -cnotcontains $_ -and $Have -cnotcontains "${_}:latest" })
    if ($safe.model -cne $DefaultModel -and $need.Count -gt 0) {
        Stop-WithReason '고른 AI나 찾기용 파일이 아직 없어요. README에 따라 둘 다 먼저 설치한 뒤 다시 눌러 주세요.'
    }
    return $need
}

# 'ollama app.exe'와 'ollama.exe'가 함께 있는 폴더. 없으면 $null
function Find-Ollama {
    $folders = @(Join-Path $env:LOCALAPPDATA 'Programs\Ollama')
    $command = Get-Command 'ollama.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { $folders += Split-Path -Parent $command.Source }
    foreach ($folder in $folders) {
        $app = Join-Path $folder 'ollama app.exe'
        $cli = Join-Path $folder 'ollama.exe'
        if ((Test-Path -LiteralPath $app) -and (Test-Path -LiteralPath $cli)) { return $folder }
    }
    return $null
}

# 엣지 실행 파일. 레지스트리 App Paths, 그다음 보통 자리 둘
function Find-Edge {
    $places = @()
    foreach ($root in 'HKCU:', 'HKLM:') {
        $key = Get-Item -LiteralPath "$root\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe" -ErrorAction SilentlyContinue
        if ($key) { $places += [string]$key.GetValue('') }
    }
    foreach ($base in ${env:ProgramFiles(x86)}, $env:ProgramFiles) {
        if ($base) { $places += Join-Path $base 'Microsoft\Edge\Application\msedge.exe' }
    }
    foreach ($item in $places) {
        $path = $item.Trim('"')
        if ($path -and (Test-Path -LiteralPath $path)) { return $path }
    }
    return $null
}

# OLLAMA_ORIGINS의 다음 값: 있던 주소는 차례 그대로 남기고 우리 사이트가 없을 때만 끝에 더한다.
# Ollama는 쉼표로 나눈 조각의 빈칸을 떼지 않으므로 여기서 뗀다
function Get-NextOrigins([string]$Current) {
    $items = @($Current.Trim(' "''') -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if ($items -notcontains $SiteOrigin) { $items += $SiteOrigin }
    return $items -join ','
}

# 우리 사이트를 허락한다. 값을 바꿨으면 $true.
# 사용자 값은 컴퓨터 전체 값을 가리므로, 사용자 값이 없으면 컴퓨터 전체 값을 이어받아 적는다
function Set-Origin {
    $current = [Environment]::GetEnvironmentVariable('OLLAMA_ORIGINS', 'User')
    if (-not $current) { $current = [Environment]::GetEnvironmentVariable('OLLAMA_ORIGINS', 'Machine') }
    $next = Get-NextOrigins $current
    # 이 창에서 켜는 Ollama가 물려받는 값
    $env:OLLAMA_ORIGINS = $next
    if ($next -ceq $current) { return $false }
    [Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', $next, 'User')
    return $true
}

# 메모리에 앞 글을 쌓지 않게 한다. 새로 적었으면 $true. 누가 정해 둔 값이 있으면(사용자 값, 없으면 컴퓨터 전체 값) 그대로 둔다
function Set-CacheLimit {
    $current = [Environment]::GetEnvironmentVariable('LLAMA_ARG_CACHE_RAM', 'User')
    if (-not $current) { $current = [Environment]::GetEnvironmentVariable('LLAMA_ARG_CACHE_RAM', 'Machine') }
    if ($current) {
        $env:LLAMA_ARG_CACHE_RAM = $current
        return $false
    }
    [Environment]::SetEnvironmentVariable('LLAMA_ARG_CACHE_RAM', $CacheRam, 'User')
    $env:LLAMA_ARG_CACHE_RAM = $CacheRam
    return $true
}

# 'ok' 우리 사이트의 물음을 받음 · 'blocked' 켜져 있지만 우리 사이트를 막음(옛 값으로 떠 있음) · 'off' 답이 없음
function Get-OllamaState {
    try {
        Invoke-WebRequest -Uri "$OllamaUrl/api/version" -Headers @{ Origin = $SiteOrigin } -UseBasicParsing -TimeoutSec 3 | Out-Null
        return 'ok'
    }
    catch [System.Net.WebException] {
        $response = $_.Exception.Response
        if ($response -and [int]$response.StatusCode -eq 403) { return 'blocked' }
        return 'off'
    }
}

function Wait-Ollama([int]$Seconds) {
    $limit = (Get-Date).AddSeconds($Seconds)
    do {
        $state = Get-OllamaState
        if ($state -eq 'ok') { return $true }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $limit)
    return $false
}

# 이 윈도우 로그인의 Ollama만 끈다. 'ollama app.exe'가 먼저다(남아 있으면 꺼진 'ollama.exe'를 다시 켠다)
function Stop-Ollama {
    $session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
    foreach ($name in 'ollama app', 'ollama') {
        $running = @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session })
        if ($running.Count -eq 0) { continue }
        $running | Stop-Process -Force -ErrorAction SilentlyContinue
        $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    }
}

# 'hidden'은 Ollama 자기 창을 띄우지 않고 켠다. 이미 떠 있으면 새로 켜지지 않는다
function Start-Ollama([string]$Folder) {
    Start-Process -FilePath (Join-Path $Folder 'ollama app.exe') -ArgumentList 'hidden' -WorkingDirectory $Folder -WindowStyle Hidden
}

# 정한 값 둘이 그대로면 떠 있는 Ollama를 건드리지 않는다. 값이 바뀌었거나 옛 값으로 떠 있을 때만 다시 켠다
function Enable-Ollama([string]$Folder, [bool]$Changed) {
    if (-not $Changed) {
        $state = Get-OllamaState
        if ($state -eq 'ok') { return }
        if ($state -eq 'off') {
            Write-Host 'AI 프로그램을 켜고 있어요. 1분쯤 걸릴 수 있어요.'
            Start-Ollama $Folder
            if (Wait-Ollama 60) { return }
        }
    }
    Write-Host 'AI 프로그램을 다시 켜고 있어요. 1분쯤 걸릴 수 있어요.'
    Stop-Ollama
    Start-Ollama $Folder
    if (-not (Wait-Ollama 60)) {
        Stop-WithReason "AI 프로그램(Ollama)이 켜지지 않았어요. 컴퓨터를 껐다 켠 뒤 다시 눌러 주세요."
    }
}

# 없는 모델만 받는다. 받는 동안의 %는 ollama.exe가 이 창에 그린다
function Install-Models([string]$Folder, [object]$Settings) {
    $list = Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 15
    $have = @($list.models | Where-Object { $_ } | ForEach-Object { $_.name })
    $need = @(Get-MissingModels $Settings $have)
    if ($need.Count -eq 0) { return }
    Write-Host ''
    Write-Host 'AI가 쓸 파일을 받아요. 모두 5GB쯤이라 오래 걸려요(30분을 넘을 수도 있어요).'
    Write-Host '아래 숫자가 100%가 될 때까지 이 창을 닫지 말고 기다려 주세요.'
    foreach ($model in $need) {
        Write-Host ''
        & (Join-Path $Folder 'ollama.exe') pull $model
        if ($LASTEXITCODE -ne 0) {
            Stop-WithReason "파일을 받다가 멈췄어요. 인터넷이 이어져 있는지 보고 다시 눌러 주세요. 받은 데까지는 남아 있어서 이어서 받아요."
        }
    }
    Write-Host ''
}

# 이 파일을 %LOCALAPPDATA%\MediAi에 두고 바로 가기 둘이 그것을 가리키게 한다(압축을 푼 폴더를 지워도 된다)
function Save-Starter([string]$Edge) {
    New-Item -ItemType Directory -Force -Path $Place | Out-Null
    $kept = Join-Path $Place 'start.ps1'
    if ($PSCommandPath -ne $kept) { Copy-Item -LiteralPath $PSCommandPath -Destination $kept -Force }
    $shell = New-Object -ComObject WScript.Shell
    $spots = @(
        @{ Folder = [Environment]::GetFolderPath('Desktop'); Extra = '' }
        @{ Folder = [Environment]::GetFolderPath('Startup'); Extra = ' -AtLogon' }
    )
    foreach ($spot in $spots) {
        $link = $shell.CreateShortcut((Join-Path $spot.Folder $ShortcutName))
        $link.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$kept`"" + $spot.Extra
        $link.WorkingDirectory = $Place
        $link.IconLocation = "$Edge,0"
        $link.Description = 'MediAi AI 컴퓨터 창을 켜요'
        $link.Save()
    }
}

# AI 컴퓨터 창: 평소 쓰는 엣지와 따로 둔 자리 · 작은 앱 창 · 다른 창 뒤에 있어도 느려지지 않게 하는 스위치 셋
function Open-Window([string]$Edge) {
    $browser = Join-Path $Place 'browser'
    $switches = @(
        "--user-data-dir=`"$browser`""
        "--app=$ComputerUrl"
        '--window-size=520,260'
        '--no-first-run'
        '--no-default-browser-check'
        '--disable-background-timer-throttling'
        '--disable-backgrounding-occluded-windows'
        '--disable-renderer-backgrounding'
    )
    Start-Process -FilePath $Edge -ArgumentList $switches
}

try {
    $Host.UI.RawUI.WindowTitle = 'MediAi 켜기'
    Write-Host 'MediAi를 켜고 있어요. 이 창을 닫지 말고 잠시 기다려 주세요.'

    $settings = Resolve-Settings (Join-Path $Place 'settings.json') $PSBoundParameters
    $ComputerUrl = Get-ComputerUrl $settings
    $ollama = Find-Ollama
    if (-not $ollama) {
        Stop-WithReason "이 컴퓨터에 AI 프로그램(Ollama)이 없어요. 인터넷 주소창에 ollama.com/download 를 넣어 윈도우용을 받아 설치한 뒤 다시 눌러 주세요."
    }
    $edge = Find-Edge
    if (-not $edge) {
        Stop-WithReason "이 컴퓨터에 마이크로소프트 엣지가 없어요. 엣지를 설치한 뒤 다시 눌러 주세요."
    }

    # 둘을 따로 받아 둔다. 한 줄에 -or로 부르면 앞이 바뀐 때 뒤를 건너뛴다. 둘 다 바뀌어도 Ollama는 한 번만 다시 켠다
    $originChanged = Set-Origin
    $cacheChanged = Set-CacheLimit
    Enable-Ollama $ollama ($originChanged -or $cacheChanged)
    Install-Models $ollama $settings
    Save-Settings $settings
    if (-not $AtLogon) { Save-Starter $edge }
    Open-Window $edge

    # 윈도우를 켤 때 저절로 돈 것은 잘되면 스스로 닫힌다
    if ($AtLogon) { exit 0 }

    Write-Host ''
    Write-Host 'AI 컴퓨터 창을 열었어요.' -ForegroundColor Green
    Write-Host '그 창을 닫지 말고 작게 내려 두세요. 컴퓨터를 켤 때마다 저절로 열려요.'
    Write-Host ''
    Write-Host '로그인 화면이 보이면 관리자 구글 계정으로 로그인해 주세요.'
    Write-Host "로그인한 뒤 바탕화면의 'MediAi 켜기'를 한 번 더 눌러 주세요."
    Write-Host '이 기기에 연결해도 되는지 물으면 [허용]을 눌러 주세요.'
}
catch {
    Write-Host ''
    Write-Host '아직 켜지 못했어요.' -ForegroundColor Yellow
    if ($script:Reason) {
        Write-Host $script:Reason
    }
    else {
        Write-Host '컴퓨터를 껐다 켠 뒤 다시 눌러 주세요. 그래도 안 되면 이 창을 사진으로 찍어 보내 주세요.'
        Write-Host $_.Exception.Message
    }
}

Write-Host ''
[void](Read-Host '엔터를 누르면 이 창이 닫혀요')
# 글은 이미 보였다. 0이 아니면 AI컴퓨터-켜기.cmd가 '켜지 못했어요'를 한 번 더 보인다
exit 0
