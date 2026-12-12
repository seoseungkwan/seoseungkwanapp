// 도우미 설치·지우기 스크립트와 zip 안 파일(spec helper-direct TASK-8: AC-10802.1·.4, AC-10811.4)을 글자로 읽어 검사한다.
// - 윈도우에서 실제로 도는지는 의원 PC(Phase 5)에서 본다. 이 시험은 스크립트끼리의 약속(이름·값·순서)만 본다
// - 지금 설치 일(돌던 도우미 끄기·복사·Unblock·크롬 등록)은 build.test.ts(REQ-002)가 그대로 본다
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const INSTALL_DIR = 'helper/install'
const INSTALL_PS1 = 'helper/install/install.ps1'
const UNINSTALL_PS1 = 'helper/install/uninstall.ps1'
const README = 'helper/install/README.md'
const WORKFLOW = '.github/workflows/helper.yml'

/** 윈도 시작 프로그램(이 윈도 사용자만) 자리와 값 이름. 도우미 AutoStart.cs(design.md 4.2)와 같은 이름이다 */
const RUN_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const RUN_NAME = 'SeoseungkwanPrecheckHelper'

/** zip 맨 위에 지금처럼 들어가는 설치 파일(AC-10811.4). helper/install/* 이 그대로 zip 맨 위로 간다 */
const ZIP_TOP_FILES = ['README.md', 'host-manifest.json', 'install.cmd', 'install.ps1', 'uninstall.ps1']

function read(rel: string): string {
  const file = path.join(ROOT, rel)
  if (!existsSync(file)) throw new Error(`${rel} 파일이 없다`)
  return readFileSync(file).toString('utf8').replace(/^﻿/, '')
}

/** 주석(<# … #>, # 로 시작하는 줄)을 뺀 코드 */
function psCode(text: string): string {
  return text
    .replace(/<#[\s\S]*?#>/g, '')
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
}

/** 꼭 한 번 나오는 자리. 없거나 여러 번이면 실패 */
function onlyAt(code: string, re: RegExp, what: string): number {
  const all = [...code.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))]
  expect(all.length, `${what}: ${re} 이 꼭 한 번이어야 한다`).toBe(1)
  return all[0].index ?? -1
}

describe('REQ-10802 도우미가 늘 켜져 있기 — 설치·지우기 스크립트', () => {
  it('AC-10802.1 install.ps1은 HKCU Run 값 SeoseungkwanPrecheckHelper에 "<설치 폴더>\\PrecheckHelper.exe" --serve를 적는다(관리자 권한 없음)', () => {
    const code = psCode(read(INSTALL_PS1))
    expect(code).toContain(`$runKey = '${RUN_KEY}'`)
    expect(code).toContain(`$runName = '${RUN_NAME}'`)
    // 값은 따옴표로 감싼 exe 경로 + 빈칸 + --serve (설치 폴더 경로에 빈칸이 있어도 윈도가 바로 읽는다)
    expect(code).toContain(`$runValue = '"' + $exePath + '" --serve'`)
    expect(code).toMatch(/\$exePath = Join-Path \$installDir "\$helperName\.exe"/)
    onlyAt(code, /New-ItemProperty -LiteralPath \$runKey -Name \$runName -Value \$runValue -PropertyType String -Force/, 'Run 값 쓰기')
    // HKLM(모든 사용자)·관리자 권한은 쓰지 않는다
    expect(code).not.toMatch(/HKLM|HKEY_LOCAL_MACHINE|RunAsAdministrator|-Verb\s+RunAs/i)
  })

  it('AC-10802.1 install.ps1은 Run 값을 적은 뒤 창구 모드 도우미(--serve)를 창 없이 바로 켠다', () => {
    const code = psCode(read(INSTALL_PS1))
    const start = onlyAt(
      code,
      /Start-Process -FilePath \$exePath -ArgumentList '--serve' -WorkingDirectory \$installDir -WindowStyle Hidden/,
      '창구 모드 켜기',
    )
    const runValue = code.search(/New-ItemProperty -LiteralPath \$runKey\b/)
    expect(runValue).toBeGreaterThan(0)
    expect(start).toBeGreaterThan(runValue)
    // 켜기는 설치가 다 된 뒤(성공 글 앞)이고, try 안이라 실패하면 '설치하지 못했습니다'로 간다
    const done = code.indexOf("Write-Host '도우미를 설치했습니다.'")
    const fail = code.indexOf("Write-Host '설치하지 못했습니다.'")
    expect(done).toBeGreaterThan(start)
    expect(fail).toBeGreaterThan(done)
  })

  it('AC-10802.1 install.ps1의 지금 일(돌던 도우미 끄기 → 복사 → Unblock → 크롬 등록)은 그대로이고 그 뒤에 Run 값·켜기가 온다', () => {
    const code = psCode(read(INSTALL_PS1))
    const order = [
      /Get-Process -Name \$helperName\b/,
      /\bStop-Process\b/,
      /Get-ChildItem -LiteralPath \$appSource -File \| Copy-Item -Destination \$installDir -Force/,
      /\| Unblock-File/,
      /Set-ItemProperty -LiteralPath \$regKey -Name '\(default\)' -Value \$manifestPath/,
      /New-ItemProperty -LiteralPath \$runKey\b/,
      /Start-Process -FilePath \$exePath\b/,
    ].map((re) => {
      const at = code.search(re)
      expect(at, `${re} 이 없다`).toBeGreaterThanOrEqual(0)
      return at
    })
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // 돌던 도우미는 이 윈도 로그인(세션)의 것만 끈다 — 창구 모드 도우미도 같은 이름(PrecheckHelper)이라 함께 꺼진다
    expect(code).toMatch(/Where-Object \{ \$_\.SessionId -eq \$session \}/)
  })

  it('AC-10802.4 uninstall.ps1은 돌던 도우미(창구 모드 포함)를 끈 뒤 Run 값 SeoseungkwanPrecheckHelper를 지운다', () => {
    const code = psCode(read(UNINSTALL_PS1))
    expect(code).toContain(`$runKey = '${RUN_KEY}'`)
    expect(code).toContain(`$runName = '${RUN_NAME}'`)
    const remove = onlyAt(code, /Remove-ItemProperty -LiteralPath \$runKey -Name \$runName -Force/, 'Run 값 지우기')
    // 값이 없으면(이미 지움·옛 설치) 지우기를 건너뛴다(ErrorActionPreference Stop이라 없는 값을 지우면 멈춘다)
    expect(code).toMatch(/if \(Get-ItemProperty -LiteralPath \$runKey -Name \$runName -ErrorAction SilentlyContinue\) \{\s*Remove-ItemProperty/)
    // 창구 모드가 켜질 때 Run 값을 다시 적으므로(AC-10802.3) 도우미를 먼저 끈 뒤 지운다
    const stop = code.search(/\bStop-Process\b/)
    expect(stop).toBeGreaterThan(0)
    expect(remove).toBeGreaterThan(stop)
    // 크롬 등록 지우기·프로그램 파일 지우기는 그대로
    expect(code).toMatch(/Remove-Item -LiteralPath \$regKey -Recurse -Force/)
    expect(code).toMatch(/Where-Object \{ \$_\.Name -ne 'data' \} \| Remove-Item -Recurse -Force/)
    // Run 키 전체를 지우는 줄은 없다(다른 프로그램의 시작 값까지 지우면 안 된다)
    expect(code).not.toMatch(/Remove-Item\s+(-\w+\s+)*\$runKey\b/)
  })

  it('AC-10802.4 uninstall.ps1은 지운 뒤 시작 프로그램도 지웠다고 알린다', () => {
    const code = psCode(read(UNINSTALL_PS1))
    expect(code).toContain("Write-Host '도우미 프로그램과 크롬 등록·시작 프로그램 등록을 지웠습니다.'")
  })

  it('AC-10802.1 README는 저절로 켜짐·저절로 새 판·크롬 [허용]을 쉬운 말로 적는다', () => {
    const md = read(README)
    expect(md).toContain('설치하면 도우미가 저절로 켜지고, 컴퓨터를 켤 때마다 켜져요.')
    expect(md).toContain('새 판은 도우미가 저절로 받아요.')
    expect(md).toContain('크롬이 처음 한 번 묻는 창에서 [허용]을 눌러 주세요.')
    // 지우기 안내도 시작 프로그램 등록을 함께 지운다고 적는다
    expect(md).toContain('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')
  })
})

// spec erp-tab TASK-11(design.md 6-2): ERP 창(크롬 · 엣지) 자리는 data\erp-browser라 지우기가 '예'일 때 로그인까지 함께 지운다
describe('REQ-11416 ERP 창 자리 — 지우기 스크립트 · 안내', () => {
  const QUESTION = '고치던 메모·완료 표시·ERP 창 로그인이 지워집니다. 지울까요?'

  it('AC-11416.2 uninstall.ps1은 data\\를 지우기 전에 ERP 창 로그인도 지워진다고 묻고, 지운 뒤 · 남긴 뒤 글도 같은 이름을 쓴다', () => {
    const code = psCode(read(UNINSTALL_PS1))
    onlyAt(code, new RegExp(QUESTION.replace(/[.?]/g, '\\$&')), '묻는 글')
    expect(code).toContain("Write-Host '고치던 메모·완료 표시·ERP 창 로그인도 지웠습니다.'")
    expect(code).toContain('Write-Host "고치던 메모·완료 표시·ERP 창 로그인은 남겨 두었습니다: $dataDir"')
    expect(code).not.toContain('완료 표시가 지워집니다')
  })

  it('AC-11416.2 uninstall.ps1은 도우미를 끈 뒤 ERP 창이 스스로 닫히기를(자리 잠금 파일이 없어지기를) 10초까지 기다렸다가 data\\를 지운다', () => {
    const code = psCode(read(UNINSTALL_PS1))
    const wait = onlyAt(code, /Test-Path -Path \(Join-Path \$dataDir 'erp-browser\\\*\\lockfile'\)/, '닫힘 기다리기')
    expect(wait).toBeGreaterThan(code.search(/\bStop-Process\b/))
    expect(wait).toBeLessThan(code.search(/Remove-Item -LiteralPath \$dataDir\b/))
    // 사용자의 크롬 · 엣지를 이름으로 끄지 않는다
    expect(code.match(/Get-Process[^\n]*/g)).toEqual([expect.stringContaining('Get-Process -Name $helperName')])
    expect(code).not.toMatch(/taskkill|msedge|chrome\.exe/i)
  })

  it('AC-11416.2 README의 지우기 안내와 자리 안내도 ERP 창 로그인을 적는다', () => {
    const md = read(README)
    expect(md).toContain(`"${QUESTION}"`)
    expect(md).toContain('`data\\erp-browser\\`')
  })
})

describe('REQ-10811 판 내기 — zip 안 파일', () => {
  it('AC-10811.4 helper/install에는 지금처럼 install.cmd·install.ps1·uninstall.ps1·host-manifest.json·README.md 다섯만 있다(그대로 zip 맨 위로 간다)', () => {
    const files = readdirSync(path.join(ROOT, INSTALL_DIR)).sort()
    expect(files).toEqual([...ZIP_TOP_FILES].sort())
    // 열쇠 같은 파일이 설치 묶음에 섞이지 않는다
    for (const name of files) expect(read(`${INSTALL_DIR}/${name}`), name).not.toMatch(/PRIVATE KEY/)
  })

  it('AC-10811.4 zip 단계는 helper/install/*을 zip 맨 위에, exe·exe.config·dll을 app\\에 넣는다(지금처럼)', () => {
    const text = read(WORKFLOW)
    expect(text).toContain(`Copy-Item -Path "$bin/*.exe", "$bin/*.exe.config", "$bin/*.dll" -Destination $app`)
    expect(text).toContain(`Copy-Item -Path 'helper/install/*' -Destination $stage`)
    expect(text).toContain(`$app = Join-Path $stage 'app'`)
    expect(text).toContain(`Compress-Archive -Path "$stage/*" -DestinationPath "dist/$zip"`)
  })
})
