// ERP 자동 마감 설치 · 지우기 · zip 스크립트(spec erp-auto TASK-8: AC-17019.1 · .2 · .4)를 글자로 읽어 본다.
// - 윈도에서 실제로 도는지는 의원 PC에서 본다. 이 시험은 스크립트 · 예약 작업 XML · 권한 글(SDDL) · 레지스트리 줄의 약속만 본다
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = 'helper/install-erp-auto'
const CMD = `${DIR}/설치.cmd`
const INSTALL = `${DIR}/install.ps1`
const UNINSTALL = `${DIR}/uninstall.ps1`
const MAKE_ZIP = `${DIR}/make-zip.ps1`
const README = `${DIR}/README.md`
const AGENT_XML = `${DIR}/tasks/agent.xml`
const TRAY_XML = `${DIR}/tasks/tray.xml`

/** 예약 작업 보안 글(AC-17019.2). 그 사용자 SID 자리는 설치가 채운다 */
const TASK_SDDL = 'D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;__USER_SID__)'
/** 받는 폴더 줄 권한 글(AC-17012.1): 맨 위만 Users 읽기 */
const TOP_SDDL = 'O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;0x1200a9;;;BU)'
const INNER_SDDL = 'O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)'
const WER_EXCLUDED = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\ExcludedApplications'
const WER_DUMPS = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\LocalDumps\\ErpAutoAgent.exe'
/** 트레이도 자료 불러오기 동안 엑셀 바이트를 메모리에 든다(spec uis-helper AC-18105.5) */
const WER_TRAY_DUMPS = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\LocalDumps\\ErpAuto.exe'

function raw(rel: string): Buffer {
  const file = path.join(ROOT, rel)
  if (!existsSync(file)) throw new Error(`${rel} 파일이 없다`)
  return readFileSync(file)
}
function read(rel: string): string {
  return raw(rel).toString('utf8').replace(/^\uFEFF/, '')
}
/** 주석(<# … #>, # 로 시작하는 줄)을 뺀 PowerShell 코드 */
function psCode(text: string): string {
  return text
    .replace(/<#[\s\S]*?#>/g, '')
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
}
function count(text: string, re: RegExp): number {
  return [...text.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))].length
}
function inOrder(code: string, list: RegExp[]): void {
  const at = list.map((re) => {
    const i = code.search(re)
    expect(i, `${re} 이 없다`).toBeGreaterThanOrEqual(0)
    return i
  })
  expect([...at].sort((a, b) => a - b)).toEqual(at)
}
/** XML 한 칸의 글 */
function tag(xml: string, name: string): string[] {
  return [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((m) => m[1].trim())
}

describe('REQ-17019 설치 — 설치.cmd · install.ps1', () => {
  it('AC-17019.1 설치.cmd는 설치를 켜는 줄까지 ASCII라 코드 페이지와 상관없이 읽히고, install.ps1을 PowerShell로 부르기만 한다', () => {
    const text = read(CMD)
    const run = text.slice(0, text.indexOf('chcp.com'))
    expect([...run].every((c) => c.charCodeAt(0) < 0x80), '설치를 켜는 줄에 ASCII 밖 글자가 있다').toBe(true)
    expect(run).toMatch(/^"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0install\.ps1"\r?$/m)
    // 배치 파일은 CRLF라야 goto가 자리를 찾는다. BOM이 있으면 첫 줄이 깨진다
    expect(raw(CMD).toString('latin1')).not.toMatch(/[^\r]\n/)
    expect(raw(CMD)[0]).toBe('@'.charCodeAt(0))
  })

  it('AC-17019.7 zip 안에서 바로 누르면 창이 사라지지 않고 압축을 먼저 풀라고 알린다', () => {
    const text = read(CMD)
    inOrder(text, [
      /if not exist "%~dp0install\.ps1" goto nofiles/,
      /if not exist "%~dp0app\\ErpAuto\.exe" goto nofiles/,
      /^"%PS%" /m,
      /^:nofiles\r?$/m,
      /모두 압축 풀기/,
    ])
    expect(text.slice(text.search(/^:nofiles/m))).toMatch(/^pause >nul\r?$/m)
  })

  it('AC-17019.7 까닭을 못 보이고 끝나면 창을 붙잡고, 이미 보인 실패(40)는 다시 묻지 않는다', () => {
    const text = read(CMD)
    expect(text).toMatch(/set "CODE=%ERRORLEVEL%"\r?\nif "%CODE%"=="0" exit \/b 0\r?\nif "%CODE%"=="40" exit \/b 40\r?\n/)
    expect(count(text, /^pause >nul\r?$/m)).toBe(2)
    const code = psCode(read(INSTALL))
    expect(code).toMatch(/\$exitCode = 40/)
    expect(code).not.toMatch(/exit 1\b|\$exitCode = 1\b/)
    // cmd가 스스로 내는 번호(3 = 길 없음 · 9009 = 못 찾음)와 겹치면 창이 말없이 사라진다
    expect(text).not.toMatch(/exit \/b 3\b/)
    // 높은 권한 창이 까닭 없이 꺼지면(0 · 40 아님) 보통 권한 쪽이 알린다. 사람이 창을 X로 닫은 것(-1073741510)은 실패가 아니다
    expect(code).toMatch(/-Verb RunAs -Wait -PassThru/)
    expect(code).toMatch(/\$child\.ExitCode -notin @\(0, 40, -1073741510\)/)
  })

  it('AC-17019.8 PATH가 망가진 PC에서도 깔리게 윈도 기본 프로그램은 온 경로로만 부른다', () => {
    const cmd = read(CMD).split(/\r?\n/).filter((l) => !/^rem /i.test(l)).join('\n')
    expect(cmd).toContain('if not defined SystemRoot set "SystemRoot=C:\\Windows"')
    expect(cmd).toContain('set "PS=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"')
    expect(cmd).not.toMatch(/^\s*(powershell|chcp)\b/im)
    expect(count(cmd, /^"%SystemRoot%\\System32\\chcp\.com" 65001 >nul$/m)).toBe(2)
    for (const file of [INSTALL, UNINSTALL]) {
      const code = psCode(read(file))
      expect(code).toMatch(/Start-Process -FilePath \(Join-Path \$PSHOME 'powershell\.exe'\)/)
      expect(code).not.toMatch(/-FilePath 'powershell/)
      expect(code).not.toMatch(/^\s*cmd(\.exe)? \/c/im)
    }
  })

  it('AC-17019.10 앱 폴더 자체는 지우지 않고 안의 것만 바꾼다(누가 폴더를 열어 두어도 설치가 끝남)', () => {
    const code = psCode(read(INSTALL))
    expect(code).not.toMatch(/Remove-Item -LiteralPath \$appDir/)
    inOrder(code, [
      /^ {4}Stop-ErpAuto$/m,
      /^ {4}Clear-AppFolder$/m,
      /^ {4}Get-ChildItem -LiteralPath \$appSource -Force \| Copy-Item -Destination \$appDir -Recurse -Force$/m,
    ])
    const clear = code.slice(code.indexOf('function Clear-AppFolder'), code.indexOf('$exitCode = 0'))
    expect(clear).toMatch(/Assert-NotReparse \$appDir/)
    expect(clear).toMatch(/Get-ChildItem -LiteralPath \$appDir -Force \| Remove-Item -Recurse -Force/)
    expect(clear).toMatch(/\$i -ge 5/)
    expect(clear).toContain('컴퓨터를 껐다 켠 뒤 설치.cmd를 다시 눌러 주세요.')
  })

  it('AC-17019.9 바탕화면 바로 가기를 만들고(못 만들어도 설치는 끝남), 끝나면 설정 창을 한 번 연다', () => {
    const code = psCode(read(INSTALL))
    expect(code).toMatch(/GetFolderPath\('CommonDesktopDirectory'\)/)
    expect(code).toMatch(/\$link\.Arguments = '\/open'/)
    expect(code).toContain("'의사랑 도우미.lnk'")
    inOrder(code, [
      /\.GetTask\('ErpAuto Tray'\)\.Run\(\$null\)/,
      /^\s+\$shortcut = Set-DesktopShortcut\s*$/m,
      /^\s+Open-SettingsWindow\s*$/m,
      /Write-Host '의사랑 도우미를 설치했습니다\.'/,
    ])
    expect(code).toContain("'Local\\Seoseungkwan.ErpAuto.Tray.Show'")
    // 로그인 때 저절로 켜는 작업에는 창 열기를 넣지 않는다
    expect(read(TRAY_XML)).not.toContain('/open')
    expect(psCode(read(UNINSTALL))).toContain("'의사랑 도우미.lnk'")
    // 바로 가기를 못 지워도 뒤의 받는 폴더 · 설정 묻기까지 간다
    expect(psCode(read(UNINSTALL))).toMatch(/try \{ Remove-Item -LiteralPath \$shortcut -Force \}\s*catch/)
  })

  it('AC-17019.9 트레이는 /open 하나만 받아 설정 창을 열고, 둘째 신호도 설정 창을 연다', () => {
    const main = read('helper/src/ErpAuto.Tray/Program.cs')
    expect(main).toMatch(/if \(args\.Length == 1 && args\[0\] == "\/open"\) view\.Open\(\);/)
    expect(count(main, /\bargs\[/)).toBe(1)
    const run = read('helper/src/ErpAuto.Tray/Run/Windows.cs')
    expect(run).toMatch(/while \(show\.WaitOne\(\)\) OpenAsked\?\.Invoke\(\);/)
    expect(run).toMatch(/Native\.AllowSetForegroundWindow\([^)]*\);\s*first\.Set\(\)|AllowSetForegroundWindow/)
  })

  it('AC-17019.1 UAC는 꼭 한 번 — 설치.cmd · install.ps1을 통틀어 -Verb RunAs가 한 번이고, 높은 권한 쪽은 다시 묻지 않는다', () => {
    const all = `${read(CMD)}\n${psCode(read(INSTALL))}`
    expect(count(all, /-Verb\s+RunAs/i)).toBe(1)
    const code = psCode(read(INSTALL))
    // 높은 권한인지 보고, 아니면 그 사용자 SID를 들고 한 번만 올라간다
    expect(code).toMatch(/IsInRole\(\[System\.Security\.Principal\.WindowsBuiltInRole\]::Administrator\)/)
    expect(code).toMatch(/WindowsIdentity\]::GetCurrent\(\)\.User\.Value/)
    expect(code).toMatch(/Start-Process[^\n]*-Verb RunAs[^\n]*-Wait/)
    expect(code).toMatch(/'-UserSid'/)
    // SID는 S-1-5-21-… · S-1-12-1-… 꼴만 받는다(예약 작업 XML · 권한 글에 그대로 들어가므로)
    expect(code).toMatch(/\$UserSid -notmatch '\^S-1-\(5-21\|12-1\)-\[0-9-\]\+\$'/)
  })

  it('AC-17019.6 처음부터 관리자로 켜져 SID를 못 받으면 이 화면을 쓰는 사용자를 찾아 그대로 깐다(바꾸기 전에)', () => {
    const code = psCode(read(INSTALL))
    expect(code).toMatch(/Name='explorer\.exe' AND SessionId=\$session/)
    expect(code).toMatch(/-MethodName GetOwnerSid/)
    inOrder(code, [
      /if \(-not \$UserSid\) \{ \$UserSid = Get-DesktopUserSid \}/,
      /if \(\$UserSid -notmatch /,
      /^\s+Stop-ErpAuto\s*$/m,
    ])
  })

  it('AC-17019.1 install.ps1 차례: 돌던 것 끄기 → 앱 폴더 복사 → 받는 폴더 줄 → 오류 보고 빼기 → 예약 작업 둘 → 트레이 켜기', () => {
    const code = psCode(read(INSTALL))
    expect(code).toMatch(/Join-Path \$\{env:ProgramFiles\(x86\)\} 'Seoseungkwan\\ErpAuto\\app'/)
    // 함수 정의(function …)가 아니라 부르는 줄의 차례를 본다
    inOrder(code, [
      /^\s+Stop-ErpAuto\s*$/m,
      /Get-ChildItem -LiteralPath \$appSource -Force \| Copy-Item/,
      /^\s+\[void\]\(Set-OutChain\)\s*$/m,
      /^\s+Set-WerExclusion\s*$/m,
      /Register-ErpTask -Name 'ErpAuto Agent'/,
      /Register-ErpTask -Name 'ErpAuto Tray'/,
      /\.GetTask\('ErpAuto Tray'\)\.Run\(\$null\)/,
      /Write-Host '의사랑 도우미를 설치했습니다\.'/,
    ])
    // 앱은 zip의 app\ 안 exe 둘이 있어야 깐다
    expect(code).toContain("'ErpAuto.exe'")
    expect(code).toContain("'ErpAutoAgent.exe'")
  })

  it('AC-17019.1 받는 폴더 줄(AC-17012.1): ProgramData부터 칸마다 다시 지점이면 멈추고, 세 칸 모두 주인 BA · 물려받기 끊음 · SY/BA 모두, Users 읽기는 맨 위만', () => {
    const code = psCode(read(INSTALL))
    expect(code).toContain(`$topSddl = '${TOP_SDDL}'`)
    expect(code).toContain(`$innerSddl = '${INNER_SDDL}'`)
    // 칸: ProgramData → Seoseungkwan(맨 위) → ErpAuto → out
    expect(code).toMatch(/\$env:ProgramData/)
    expect(code).toMatch(/Set-ErpFolder[^\n]*'Seoseungkwan'[^\n]*\$topSddl/)
    expect(code).toMatch(/Set-ErpFolder[^\n]*'ErpAuto'[^\n]*\$innerSddl/)
    expect(code).toMatch(/Set-ErpFolder[^\n]*'out'[^\n]*\$innerSddl/)
    // 다시 지점 검사: ProgramData 자체와 각 칸(만들기 · 권한 바꾸기 전)
    expect(count(code, /Assert-NotReparse\b/)).toBeGreaterThanOrEqual(3)
    expect(code).toMatch(/\[System\.IO\.FileAttributes\]::ReparsePoint/)
    // 권한은 SDDL 그대로 넣는다(이미 있던 폴더도 다시 맞춤)
    expect(code).toMatch(/SetSecurityDescriptorSddlForm\(\$sddl\)/)
    expect(code).toMatch(/\.SetAccessControl\(\$security\)/)
  })

  it('AC-17019.1 오류 보고 빼기(AC-17012.5): 일꾼 · 트레이 두 exe마다 ExcludedApplications = 1, LocalDumps의 DumpCount = 0 — 레지스트리 자리는 이 셋뿐', () => {
    const code = psCode(read(INSTALL))
    expect(code).toContain(`$werExcluded = '${WER_EXCLUDED}'`)
    expect(code).toContain(`$werDumps = @('${WER_DUMPS}', '${WER_TRAY_DUMPS}')`)
    expect(code).toContain(`$werNames = @('ErpAutoAgent.exe', 'ErpAuto.exe')`)
    expect(code).toMatch(/foreach \(\$name in \$werNames\) \{\s*New-ItemProperty -LiteralPath \$werExcluded -Name \$name -Value 1 -PropertyType DWord -Force/)
    expect(code).toMatch(/foreach \(\$dumps in \$werDumps\) \{[\s\S]*?New-ItemProperty -LiteralPath \$dumps -Name 'DumpCount' -Value 0 -PropertyType DWord -Force/)
    // 다른 레지스트리 자리(시작 프로그램 Run 등)는 없다
    const hives = [...code.matchAll(/'(HK(?:LM|CU|CR|U)[^']*|Registry::[^']*)'/g)].map((m) => m[1])
    expect(hives.sort()).toEqual([WER_DUMPS, WER_TRAY_DUMPS, WER_EXCLUDED].sort())
    expect(code).not.toMatch(/\breg(\.exe)?\s+add\b/i)
  })
})

describe('REQ-17019 예약 작업 XML', () => {
  for (const [name, file] of [
    ['ErpAuto Agent', AGENT_XML],
    ['ErpAuto Tray', TRAY_XML],
  ] as const) {
    it(`AC-17019.2 ${name}: 보안 글 · IgnoreNew · 배터리 깃발 거짓 · 그 사용자 SID · 로그인했을 때만`, () => {
      const xml = read(file)
      expect(tag(xml, 'SecurityDescriptor')).toEqual([TASK_SDDL])
      expect(tag(xml, 'MultipleInstancesPolicy')).toEqual(['IgnoreNew'])
      expect(tag(xml, 'DisallowStartIfOnBatteries')).toEqual(['false'])
      expect(tag(xml, 'StopIfGoingOnBatteries')).toEqual(['false'])
      expect(tag(xml, 'UserId')).toContain('__USER_SID__')
      expect(tag(xml, 'LogonType')).toEqual(['InteractiveToken'])
      expect(xml).toContain('xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"')
    })
  }

  it('AC-17019.2 ErpAuto Agent: 가장 높은 권한 · 트리거 없음 · PT2H · ErpAutoAgent.exe', () => {
    const xml = read(AGENT_XML)
    expect(tag(xml, 'RunLevel')).toEqual(['HighestAvailable'])
    expect(xml).toMatch(/<Triggers\s*\/>/)
    expect(xml).not.toMatch(/Trigger>/)
    expect(tag(xml, 'ExecutionTimeLimit')).toEqual(['PT2H'])
    expect(tag(xml, 'Command')).toEqual(['"__APP_DIR__\\ErpAutoAgent.exe"'])
    expect(tag(xml, 'Arguments')).toEqual([])
  })

  it('AC-17019.2 ErpAuto Tray: 로그인 때 · 보통 권한 · PT0S(끝없음) · ErpAuto.exe', () => {
    const xml = read(TRAY_XML)
    expect(tag(xml, 'RunLevel')).toEqual(['LeastPrivilege'])
    expect(xml).toMatch(/<LogonTrigger>[\s\S]*<UserId>__USER_SID__<\/UserId>[\s\S]*<\/LogonTrigger>/)
    expect(tag(xml, 'ExecutionTimeLimit')).toEqual(['PT0S'])
    expect(tag(xml, 'Command')).toEqual(['"__APP_DIR__\\ErpAuto.exe"'])
    expect(tag(xml, 'Arguments')).toEqual([])
  })

  it('AC-17019.2 install.ps1은 두 XML을 작업 폴더 \\Seoseungkwan\\에 같은 보안 글로 적는다', () => {
    const code = psCode(read(INSTALL))
    expect(code).toContain("$taskFolder = '\\Seoseungkwan'")
    expect(code).toContain(`$taskSddl = '${TASK_SDDL}'`)
    expect(code).toMatch(/Register-ErpTask -Name 'ErpAuto Agent' -Xml 'agent\.xml'/)
    expect(code).toMatch(/Register-ErpTask -Name 'ErpAuto Tray' -Xml 'tray\.xml'/)
    // 자리 채우기는 SID · 앱 폴더 둘뿐
    expect(code).toMatch(/\.Replace\('__USER_SID__', \$UserSid\)/)
    expect(code).toMatch(/\.Replace\('__APP_DIR__', \$appDir\)/)
    // 작업 스케줄러 COM: 만들거나 바꾸기(6) · 로그인한 사용자 토큰(3) · 보안 글
    expect(code).toMatch(/\.RegisterTask\(\$Name, \$xml, 6, \$null, \$null, 3, \$sddl\)/)
  })
})

describe('REQ-17019 지우기 — uninstall.ps1', () => {
  it('AC-17019.4 작업 둘 · 앱 폴더 · 받는 폴더 · 오류 보고 빼기 줄을 지우고, 설정 · 기록 · 브라우저 프로필은 물은 뒤에만 지운다', () => {
    const code = psCode(read(UNINSTALL))
    expect(code).toMatch(/DeleteTask\('ErpAuto Agent', 0\)/)
    expect(code).toMatch(/DeleteTask\('ErpAuto Tray', 0\)/)
    expect(code).toMatch(/Join-Path \$\{env:ProgramFiles\(x86\)\} 'Seoseungkwan\\ErpAuto'/)
    expect(code).toMatch(/Join-Path \$env:ProgramData 'Seoseungkwan\\ErpAuto'/)
    expect(code).toContain(`$werExcluded = '${WER_EXCLUDED}'`)
    expect(code).toContain(`$werDumps = @('${WER_DUMPS}', '${WER_TRAY_DUMPS}')`)
    expect(code).toContain(`$werNames = @('ErpAutoAgent.exe', 'ErpAuto.exe')`)
    expect(code).toMatch(/foreach \(\$name in \$werNames\) \{[\s\S]*?Remove-ItemProperty -LiteralPath \$werExcluded -Name \$name -Force/)
    expect(code).toMatch(/foreach \(\$dumps in \$werDumps\) \{[\s\S]*?Remove-Item -LiteralPath \$dumps -Recurse -Force/)
    // 지울 때 다시 지점을 따라가지 않는다(rd는 이음점을 따라가지 않음)
    expect(code).toMatch(/\[System\.IO\.FileAttributes\]::ReparsePoint/)
    expect(code).toMatch(/cmd\.exe'\) \/c rd \/s \/q/)
    // 설정 · 기록 · 브라우저 프로필(%LOCALAPPDATA%\Seoseungkwan\ErpAuto)은 묻고 지운다
    const ask = code.search(/Read-Host '설정 · 기록 · 불러온 의사랑 자료 · ERP 창 로그인도 지울까요\? \(y\/n\)'/)
    const userData = code.search(/Join-Path \$UserLocalAppData 'Seoseungkwan\\ErpAuto'/)
    expect(ask).toBeGreaterThan(0)
    expect(userData).toBeGreaterThan(0)
    const removeUser = code.search(/cmd\.exe'\) \/c rd \/s \/q "\$userData"/)
    expect(removeUser).toBeGreaterThan(ask)
  })

  it('AC-17019.4 지우기의 레지스트리 줄도 오류 보고 빼기 셋뿐이다', () => {
    const code = psCode(read(UNINSTALL))
    const hives = [...code.matchAll(/'(HK(?:LM|CU|CR|U)[^']*|Registry::[^']*)'/g)].map((m) => m[1])
    expect(hives.sort()).toEqual([WER_DUMPS, WER_TRAY_DUMPS, WER_EXCLUDED].sort())
  })
})

describe('REQ-17019 zip — make-zip.ps1', () => {
  it('AC-17019.1 make-zip.ps1은 트레이 · 일꾼 빌드 결과로 서명 없는 uis-helper-<판>.zip을 만든다(서명은 uis-helper.yml)', () => {
    const code = psCode(read(MAKE_ZIP))
    expect(code).toContain("'helper/src/ErpAuto.Tray/bin/Release/net48'")
    expect(code).toContain("'helper/src/ErpAuto.Agent/bin/Release/net48'")
    expect(code).toMatch(/foreach \(\$project in @\('helper\/src\/ErpAuto\.Tray', 'helper\/src\/ErpAuto\.Agent'\)\)/)
    expect(code).toMatch(/"uis-helper-\$Version\.zip"/)
    // 이름은 app/ErpAuto.exe 모양(역슬래시면 도우미가 새 판으로 받지 않음)
    expect(code).toContain(".Replace('\\', '/')")
    expect(code).not.toContain('Compress-Archive')
    // zip 맨 위: 설치.cmd · install.ps1 · uninstall.ps1 · README.md · tasks\ · app\
    for (const name of ['설치.cmd', 'install.ps1', 'uninstall.ps1', 'README.md']) expect(code).toContain(`'${name}'`)
    expect(code).toMatch(/'tasks'/)
    expect(code).toMatch(/'app'/)
    // exe 둘이 없으면 만들지 않는다
    expect(code).toContain("'ErpAuto.exe'")
    expect(code).toContain("'ErpAutoAgent.exe'")
    expect(code).not.toMatch(/openssl|\.sig\b|SignData|HELPER_SIGN_KEY/i)
  })

  it('AC-17019.1 README는 설치.cmd를 두 번 누르고 [예]를 한 번 누른다고 쉬운 말로 적는다', () => {
    const md = read(README)
    expect(md).toContain('설치.cmd')
    expect(md).toContain('[예]')
    expect(md).toContain('uninstall.ps1')
  })
})

// 의원 PC 12-21(TASK-15): 확인과 누르기 사이에 기다리는 틈이 없는지 소스 차례로 본다(가짜 FStat을 띄우지 않음)
describe('REQ-17011 누르기 바로 앞 확인 — 소스 차례', () => {
  const driver = () => read('helper/src/ErpAuto.Fstat/FstatDriver.cs').replace(/\r\n/g, '\n')

  it('AC-17011.7 [검색]은 기다림이 다 끝난 뒤 두 칸이 그날인지 보고 바로 누른다', () => {
    // 사이에는 '검색 중' 깃발 한 줄만 있을 수 있다(기다리지 않음)
    expect(driver()).toMatch(/\n {8}OnDay\(pickers, from, to\);[^\n]*\n(?: {8}_searching = true;\n)? {8}PressPosted\(button\);/)
  })

  it("AC-17011.6 '아니요'는 제목이 저장 확인인 창에서만, 저장을 누른 뒤 멈추면 딴 데 저장됐는지 본다(AC-17011.16)", () => {
    expect(driver()).toMatch(/OverwriteNo\(IntPtr hwnd\)\s*\{[^}]*!FstatNames\.IsOverwriteTitle\(Native\.TextOf\(hwnd\)\)\) return null;/)
    expect(driver()).toMatch(/e\.Code == FstatCodes\.Cancelled && SaveCheck\.Elsewhere\(/)
  })

  it('AC-17015.9 기간 검색은 앞 검색이 끝나기를 기다린 뒤 두 칸만 넣고(날짜 단추 없음) 누르기 바로 앞에 다시 본다', () => {
    const span = driver().match(/public string ExportSpan\([\s\S]*?\n {4}\}/)?.[0] ?? ''
    expect(span).toMatch(/WaitSearchEnd\([\s\S]*Receive\(/)
    expect(driver()).toMatch(/string Receive\([\s\S]*?Conditions\(s, main, form, from, to\);[\s\S]*?Search\(s, main, pickers, from, to\);[\s\S]*?SaveAs\(/)
    expect(driver()).toMatch(/if \(from == to && !pickers\.All\([^\n]*DateButtons\(/)
    expect(driver()).toMatch(/EndFirst\(/)
  })

  it('AC-17011.10 [저장]은 기다림이 다 끝난 뒤 이름 칸과 사람 입력을 보고 바로 누른다', () => {
    expect(driver()).toMatch(/PressSave\(AutomationElement\? button, Action check\)\s*\{\s*Clear\(\);\s*_beforeSave = [^\n]+\n\s*check\(\);\s*PressPosted\(button\);/)
  })
})
