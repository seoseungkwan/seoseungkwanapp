# 의사랑 도우미 zip 속 글 검사 (spec uis-helper AC-18116.6). 누구나 받을 수 있는 zip이라 판을 내기 앞에 본다
# - 정해 둔 파일만 있는지, 비밀값(모든 파일) · 병원 이름 · 전화 · 주민번호 · 메일(우리가 만든 파일)이 없는지. 하나라도 걸리면 exit 1
# - 찾은 값은 찍지 않는다(파일 이름과 무엇인지만). 환경 변수 UIS_ZIP_WORDS에 줄마다 낱말을 주면 그 낱말도 찾는다
# - 저장소 맨 위에서: powershell -NoProfile -ExecutionPolicy Bypass -File helper/install-erp-auto/check-zip.ps1 -Zip dist/uis-helper-<판>.zip
param([Parameter(Mandatory = $true)][string]$Zip)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

# 꼭 있어야 하는 파일. 이 밖에는 app/ 바로 아래 dll과 exe 설정만 있을 수 있다
$needed = @('설치.cmd', 'install.ps1', 'uninstall.ps1', 'README.md', 'tasks/agent.xml', 'tasks/tray.xml', 'app/ErpAuto.exe', 'app/ErpAutoAgent.exe')
$allowed = '^app/([A-Za-z0-9_.-]+\.dll|(ErpAuto|ErpAutoAgent)\.exe\.config)$'
# 다른 회사 dll(마이크로소프트 묶음)에는 메일 · 숫자 글이 있을 수 있어 비밀값만 본다
$others = '^app/(?!ErpAuto|Precheck)[^/]+\.dll$'

$secrets = [ordered]@{
    '비밀 열쇠' = '-----BEGIN [A-Z ]*PRIVATE KEY-----'
    '로그인 토큰' = 'eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{5,}'
    '서비스 열쇠' = '(sk-ant-|sk-proj-|github_pat_)[A-Za-z0-9_-]{6,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abpr]-[0-9A-Za-z-]{10,}'
}
$private = [ordered]@{
    '병원 이름' = '[가-힣]{2,}(정형외과|신경외과|재활의학과|통증의학과|의원)|[가-힣]{3,}병원'
    '전화번호' = '(?<!\d)(01[016789][- .]?\d{3,4}|0(2|[3-6]\d|70)-\d{3,4})[- .]?\d{4}(?!\d)'
    '주민번호 모양' = '(?<!\d)\d{6}-[1-8]\d{6}(?!\d)'
    '메일 주소' = '[A-Za-z0-9._%+-]{2,}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
}
$words = @("$env:UIS_ZIP_WORDS" -split "[\r\n]+" | ForEach-Object { $_.Trim() } | Where-Object { $_.Length -ge 2 })

$found = New-Object System.Collections.Generic.List[string]
$seen = New-Object System.Collections.Generic.List[string]
$archive = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Zip).ProviderPath)
try {
    foreach ($entry in $archive.Entries) {
        $name = $entry.FullName
        if ($seen -contains $name) { $found.Add('같은 이름의 파일이 둘') }
        $seen.Add($name)
        if ($needed -cnotcontains $name -and $name -cnotmatch $allowed) {
            # 이름에 무엇이 적혔을지 모르니 끝 글자만 찍는다
            $found.Add("정해 두지 않은 파일($([System.IO.Path]::GetExtension($name)))")
            continue
        }
        $buffer = New-Object System.IO.MemoryStream
        $from = $entry.Open()
        try { $from.CopyTo($buffer) } finally { $from.Dispose() }
        $bytes = $buffer.ToArray()
        # exe 안의 글자는 UTF-16이고 홀수 자리에서 시작할 수도 있다
        $texts = @([System.Text.Encoding]::UTF8.GetString($bytes), [System.Text.Encoding]::Unicode.GetString($bytes))
        if ($bytes.Length -gt 1) { $texts += [System.Text.Encoding]::Unicode.GetString($bytes, 1, $bytes.Length - 1) }
        $ours = $name -cnotmatch $others
        foreach ($text in $texts) {
            foreach ($rule in $secrets.GetEnumerator()) { if ([regex]::IsMatch($text, $rule.Value)) { $found.Add("$name : $($rule.Key)") } }
            if (-not $ours) { continue }
            foreach ($rule in $private.GetEnumerator()) { if ([regex]::IsMatch($text, $rule.Value)) { $found.Add("$name : $($rule.Key)") } }
            for ($i = 0; $i -lt $words.Count; $i++) {
                if ($text.IndexOf($words[$i], [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $found.Add("$name : UIS_ZIP_WORDS의 $($i + 1)번째 낱말") }
            }
        }
    }
}
finally { $archive.Dispose() }
foreach ($name in $needed) { if ($seen -cnotcontains $name) { $found.Add("$name 이(가) 없음") } }

if ($found.Count -gt 0) {
    Write-Output 'zip 속 글 검사에 걸렸다. 이 zip은 내지 않는다'
    $found | Select-Object -Unique | ForEach-Object { Write-Output "  - $_" }
    exit 1
}
Write-Output "zip 속 글 검사 통과: 파일 $($seen.Count)개"
