// spec uis-helper TASK-4(REQ-18116 · 18117): 저절로 새 판 · 이름 · 설치.
// C#: helper/tests/ErpAuto.Windows.Tests/Update(트레이가 알아보기 · 일꾼이 다시 보고 바꾸기)와 Precheck.Core.Tests의 이름표 시험을 돌린다.
// 가짜 의사랑 · 진짜 설치 폴더 · 예약 작업 · 네트워크는 쓰지 않는다. 진짜 자리를 잇는 글과 설치 · 판 내기 파일은 글자로 본다
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LATEST_UIS_HELPER, MIN_UIS_HELPER, PHONE_UIS_HELPER, UIS_HELPER_ZIP } from '@/lib/bridge/uisVersions'
import { runDotnet } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ON_WINDOWS = process.platform === 'win32'
/** 스스로 바뀌는 첫 판. 이 판까지는 사이트에 알림 파일이 없어도 된다(1.0.x에는 새 판 코드가 없다) */
const FIRST_AUTO = '1.1.0'
const runs = { windows: { code: -1, output: '' }, core: { code: -1, output: '' } }

const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
/** 주석 줄(#)을 뺀 PowerShell · yml */
const code = (rel: string) => read(rel).split('\n').filter((line) => !/^\s*#/.test(line)).join('\n')

beforeAll(() => {
  if (ON_WINDOWS) {
    const home = path.join(os.homedir(), '.dotnet', 'dotnet.exe')
    const result = spawnSync(
      existsSync(home) ? home : 'dotnet',
      // 일꾼 · 운전기는 x86이라 시험 호스트도 x86으로 띄운다
      ['test', path.join('helper', 'tests', 'ErpAuto.Windows.Tests'), '--filter', 'FullyQualifiedName~ErpAuto.Windows.Tests.Update', '--logger', 'console;verbosity=normal', '--', 'RunConfiguration.TargetPlatform=x86'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 400_000,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
      },
    )
    runs.windows = { code: result.status ?? -1, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
  }
  runs.core = runDotnet('UpdateProductTests', { timeoutMs: 400_000 })
}, 820_000)

function expectAc(where: keyof typeof runs, ac: string) {
  const { code: exit, output } = runs[where]
  const tail = output.split('\n').slice(-60).join('\n')
  const count = (prefix: string) => (output.match(new RegExp(`^\\s*${prefix} ${ac.replace('.', '\\.')}(?![0-9])`, 'gm')) ?? []).length
  expect(exit, tail).toBe(0)
  expect(count('Failed'), tail).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail}`).toBeGreaterThan(0)
}

describe('REQ-18116 저절로 새 판 — C#', () => {
  it('AC-18116.1 의사랑 이름표(알림 파일 · 태그 · zip · 주 exe)와 섞이지 않는 검사', () => expectAc('core', 'AC-18116.1'))
  it('AC-18116.2 비트 도우미의 주소 · 이름은 그대로', () => expectAc('core', 'AC-18116.2'))
  it.runIf(ON_WINDOWS).each([
    ['AC-18116.1', '트레이가 받아 확인 → 일꾼이 다시 확인해 바꿈, 릴리스가 없으면 아무 일도 없음'],
    ['AC-18116.3', '회차 · 불러오기가 끝난 뒤에'],
    ['AC-18116.4', '준비 신호가 없으면 앞 판으로, 그 판은 다시 받지 않음'],
    ['AC-18116.5', '설정 · 이 PC 자료는 그대로'],
    ['AC-18116.6', '웹앱이 붙어 있기만 하면 5분 뒤에 바꿈'],
  ])('%s %s', (ac) => expectAc('windows', ac))
})

describe('REQ-18116 잇기 — 소스 글자', () => {
  it('AC-18116.1 트레이 네트워크는 Run/Update에만 있고, 일꾼은 확인 파일을 소스로만 잇는다(네트워크 DLL 없음)', () => {
    const windows = read('helper/src/ErpAuto.Tray/Run/Windows.cs')
    expect(windows).toMatch(/new TrayUpdate\(/)
    expect(windows).not.toMatch(/UpdateHttpTransport|HttpWebRequest/)
    expect(read('helper/src/ErpAuto.Tray/Run/Update/TrayUpdate.cs')).toMatch(/UpdateProduct\.Uis/)
    const agent = read('helper/src/ErpAuto.Agent/ErpAuto.Agent.csproj')
    for (const file of ['PackageCheck', 'SemVer', 'UpdateHosts', 'UpdateKey', 'UpdateManifest', 'UpdateProduct']) {
      expect(agent).toContain(`<Compile Include="../Precheck.Core/Update/${file}.cs"`)
    }
    expect(agent).not.toMatch(/Reference Include="[^"]*Precheck\./)
  })

  it('AC-18116.4 새 트레이는 창구를 연 뒤 준비 신호를 쓰고, 일꾼은 30초를 기다린다', () => {
    const windows = read('helper/src/ErpAuto.Tray/Run/Windows.cs')
    expect(windows.indexOf('door.Start();')).toBeGreaterThan(0)
    expect(windows.indexOf('TrayUpdate.SayReady(')).toBeGreaterThan(windows.indexOf('door.Start();'))
    expect(read('helper/src/ErpAuto.Agent/UpdateSwap.cs')).toMatch(/ReadyWait \{ get; set; \} = TimeSpan\.FromSeconds\(30\);/)
    // 높은 권한 일꾼은 사용자 자료 폴더에 쓰거나 지우지 않는다(신호가 있나만 봄)
    const main = read('helper/src/ErpAuto.Agent/Program.cs')
    expect(main).toMatch(/LocalApplicationData/)
    expect(main).not.toMatch(/File\.(Write|Delete|Create|Append)/)
  })
})

describe('REQ-18116 반쯤 바뀐 채 켜짐 — 소스 글자', () => {
  /** 메서드 하나의 글(다음 메서드 앞까지) */
  const body = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to))

  it('AC-18116.4 일꾼의 Main은 되돌리기(CleanUp)까지 제 코드와 윈도 것만 쓰고, 다른 DLL을 쓰는 일은 그 뒤 따로 읽힌다', () => {
    const main = read('helper/src/ErpAuto.Agent/Program.cs')
    expect(main).toMatch(/\[MethodImpl\(MethodImplOptions\.NoInlining\)\]\n\s+private static int Serve\(/)
    const entry = body(main, 'private static int Main()', '[MethodImpl(MethodImplOptions.NoInlining)]')
    expect(entry.indexOf('UpdateSwap.CleanUp(app);')).toBeGreaterThan(entry.indexOf('AgentPipe.Create('))
    expect(entry.indexOf('return Serve(')).toBeGreaterThan(entry.indexOf('UpdateSwap.CleanUp(app);'))
    expect(entry).not.toMatch(/FstatDriver|AgentSession|AgentOptions|PeerRule|TrayState/)
  })

  it('AC-18116.4 트레이의 Main은 화면 · 돌리기를 읽기 앞에 반쯤 바뀐 것부터 고친다', () => {
    const main = read('helper/src/ErpAuto.Tray/Program.cs')
    expect(main).toMatch(/\[MethodImpl\(MethodImplOptions\.NoInlining\)\]\n\s+private static int Open\(/)
    const entry = body(main, 'private static int Main(', '[MethodImpl(MethodImplOptions.NoInlining)]')
    expect(entry.indexOf('HalfSwap.Mend(')).toBeGreaterThan(0)
    expect(entry.indexOf('return Open(args);')).toBeGreaterThan(entry.indexOf('HalfSwap.Mend('))
    expect(entry).not.toMatch(/TrayWiring|ITrayView|ITrayRun/)
    // 다른 DLL의 것을 쓰면 섞인 판을 읽게 된다
    expect(read('helper/src/ErpAuto.Tray/Run/Update/HalfSwap.cs').match(/^using .*;$/gm)).toEqual(['using System;', 'using System.IO;', 'using System.Linq;', 'using System.Threading;'])
  })

  it('AC-18116.3 새 트레이는 준비 신호를 쓴 뒤에 열려 있던 ERP 창을 다시 연다', () => {
    const windows = read('helper/src/ErpAuto.Tray/Run/Windows.cs')
    expect(windows).toContain('ErpOpen = () => erp.IsOpen,')
    expect(windows.indexOf('TrayUpdate.TakeErpMark(')).toBeGreaterThan(windows.indexOf('TrayUpdate.SayReady('))
    expect(windows).toMatch(/if \(TrayUpdate\.TakeErpMark\([^\n]*\) run\.Post\(e => e\.ReopenErp\(/)
  })
})

describe('REQ-18116 판 내기 — 판 번호 · 알림 파일 · 일감', () => {
  const YML = '.github/workflows/uis-helper.yml'

  it('AC-18116.1 도우미 판(ErpAuto.props) · 웹이 권하는 판 · 받는 주소가 같은 판이다', () => {
    expect(read('helper/ErpAuto.props')).toContain(`<Version>${LATEST_UIS_HELPER}</Version>`)
    const product = read('helper/src/Precheck.Core/Update/UpdateProduct.cs')
    const release = /"(https:\/\/github\.com\/[^"]+\/uis-helper-v)"/.exec(product)?.[1]
    expect(UIS_HELPER_ZIP).toBe(`${release}${LATEST_UIS_HELPER}/uis-helper-${LATEST_UIS_HELPER}.zip`)
  })

  it('AC-20007.1: 폰으로 채우기(phone-erp-uis)는 1.2.0부터이고 1.1.0 도우미도 다른 일은 그대로 한다', () => {
    expect([MIN_UIS_HELPER, PHONE_UIS_HELPER, LATEST_UIS_HELPER]).toEqual(['1.1.0', '1.2.0', '1.2.0'])
    // 카드가 견주는 판은 여기 한 곳뿐이다
    expect(read('src/components/erp/uis/UisPhoneCard.tsx')).toContain("import { PHONE_UIS_HELPER } from '@/lib/bridge/uisVersions'")
  })

  it('AC-18116.1 사이트 알림 파일: 첫 판을 내기 전에는 없어도 되고(도우미는 404를 새 판 없음으로), 있으면 지금 판의 바른 모양이다', () => {
    const file = path.join(ROOT, 'public/uis-helper-update/latest.json')
    if (!existsSync(file)) {
      expect(LATEST_UIS_HELPER, '1.1.0 다음 판부터는 릴리스의 uis-helper-latest.json을 public/uis-helper-update/latest.json으로 옮긴다').toBe(FIRST_AUTO)
      return
    }
    const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>
    expect(Object.keys(json).sort()).toEqual(['sha256', 'signature', 'url', 'version'])
    expect(json.version).toBe(LATEST_UIS_HELPER)
    expect(json.url).toBe(UIS_HELPER_ZIP)
    expect(json.sha256).toMatch(/^[0-9a-f]{64}$/)
    // RSA 3072 서명 = 384바이트 = base64 512글자
    expect(json.signature).toMatch(/^[A-Za-z0-9+/]{512}$/)
  })

  it('AC-18116.1 uis-helper.yml: 태그 uis-helper-v*, 판이 다르면 멈춤, 서명을 도우미 안 열쇠로 다시 확인, 알림 파일은 의사랑 주소', () => {
    const yml = code(YML)
    expect(yml).toMatch(/tags:\n\s+- 'uis-helper-v\*'/)
    expect(yml).toContain("startsWith(github.ref, 'refs/tags/uis-helper-v')")
    expect(yml).toContain('$env:GITHUB_REF_NAME -ne "uis-helper-v$version"')
    expect(yml).toContain('releases/download/uis-helper-v$version/uis-helper-$version.zip')
    expect(yml).toContain('uis-helper-latest.json')
    expect(yml).toContain('helper/src/Precheck.Core/Update/UpdateKey.cs')
    expect(yml).toMatch(/VerifyData\(/)
    expect(yml).toMatch(/if \(\$env:GITHUB_REF_TYPE -eq 'tag'\) \{ throw/)
    // 비트 도우미의 zip · 알림 파일 이름을 쓰지 않는다
    expect(yml).not.toMatch(/precheck-helper|helper-update\/latest\.json/)
    // 비트 도우미 일감도 이 태그에 돌지 않는다
    expect(code('.github/workflows/helper.yml')).toMatch(/tags:\n\s+- 'helper-v\*'/)
    expect(code('.github/workflows/helper.yml')).not.toContain('uis-helper')
  })

  it('AC-18116.1 uis-helper.yml은 가짜 의사랑 시험을 돌리지 않고, 비밀값은 서명 열쇠 하나 · 서명 단계에만 있다', () => {
    const yml = code(YML)
    expect(yml).toContain('helper/tests/ErpAuto.Core.Tests')
    expect(yml).toContain('helper/tests/ErpAuto.Windows.Tests')
    // ERP 숫자 셈도 판을 내기 앞에 지난다
    expect(yml).toMatch(/^\s+run: dotnet test helper\/tests\/ErpAuto\.Uis\.Tests -c Release$/m)
    for (const at of ['helper/tests/ErpAuto.Uis.Tests/**', 'helper/tests/erp-auto/**']) expect(yml).toContain(`- '${at}'`)
    expect(yml).not.toMatch(/Fstat\.Tests|FakeFStat|ErpAuto\.sln/i)
    expect([...yml.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])).toEqual(['HELPER_SIGN_KEY'])
    expect(yml).toMatch(/Remove-Item -LiteralPath \$keyFile -Force/)
  })

  it('AC-18116.7 zip 속 글 검사는 zip을 묶은 뒤 서명보다 먼저 돈다', () => {
    const yml = code(YML)
    const at = ['make-zip.ps1', 'check-zip.ps1', 'HELPER_SIGN_KEY', 'gh release create'].map((text) => yml.indexOf(text))
    expect(Math.min(...at)).toBeGreaterThan(0)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})

describe.runIf(ON_WINDOWS)('REQ-18116 zip 속 글 검사(check-zip.ps1)', () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'uis-zip-'))
  afterAll(() => rmSync(temp, { recursive: true, force: true }))
  const shell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

  const GOOD: Record<string, Buffer | string> = {
    '설치.cmd': '@echo off',
    'install.ps1': '# 설치',
    'uninstall.ps1': '# 지우기',
    'README.md': '# 의사랑 도우미\n그 병원 원장님이 눌러요. 다른 병원과는 섞이지 않아요.',
    'tasks/agent.xml': '<Task />',
    'tasks/tray.xml': '<Task />',
    'app/ErpAuto.exe': Buffer.from('MZ 의사랑 도우미', 'utf16le'),
    'app/ErpAutoAgent.exe': 'MZ',
    'app/ErpAuto.exe.config': '<configuration />',
    'app/ErpAuto.Core.dll': 'MZ core',
  }
  let made = 0

  /** 이름에 / 를 그대로 적는 zip(GitHub 판 내기와 같은 모양)을 만들어 검사한다 */
  function check(extra: Record<string, Buffer | string> = {}, env: Record<string, string> = {}) {
    const dir = path.join(temp, String(++made))
    const files = { ...GOOD, ...extra }
    const list = Object.entries(files).map(([name, body], i) => {
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, `${i}.bin`), body)
      return { name, file: path.join(dir, `${i}.bin`) }
    })
    writeFileSync(path.join(dir, 'list.json'), JSON.stringify(list))
    const zip = path.join(dir, 'uis-helper-9.9.9.zip')
    const pack = path.join(dir, 'pack.ps1')
    writeFileSync(
      pack,
      '\uFEFF' +
        [
          'param([string]$List, [string]$Zip)',
          "$ErrorActionPreference = 'Stop'",
          'Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem',
          "$to = [System.IO.Compression.ZipFile]::Open($Zip, 'Create')",
          'foreach ($f in ([System.IO.File]::ReadAllText($List) | ConvertFrom-Json)) { [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($to, $f.file, $f.name) }',
          '$to.Dispose()',
        ].join('\r\n'),
    )
    const ps = (args: string[]) =>
      spawnSync(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ...args], { encoding: 'utf8', cwd: ROOT, env: { ...process.env, ...env } })
    const packed = ps([pack, '-List', path.join(dir, 'list.json'), '-Zip', zip])
    expect(packed.status, packed.stderr).toBe(0)
    const result = ps([path.join(ROOT, 'helper/install-erp-auto/check-zip.ps1'), '-Zip', zip])
    return { ok: result.status === 0, text: `${result.stdout}${result.stderr}` }
  }

  it('AC-18116.7 정해 둔 파일만 있고 걸리는 글이 없으면 지나간다', () => {
    const good = check()
    expect(good.text).not.toMatch(/Exception/)
    expect(good.ok, good.text).toBe(true)
  }, 60_000)

  // 값은 모두 지어낸 것이고, 이 시험 파일이 비밀값 훑기에 걸리지 않게 나눠 적는다
  const bad: [string, Record<string, Buffer | string>, string][] = [
    ['병원 이름(README)', { 'README.md': `# 의사랑 도우미\n${'가나다'}${'정형외과'}에서 써요` }, '가나다'],
    ['병원 이름(exe 안 글자)', { 'app/ErpAuto.exe': Buffer.from(`MZ\0${'가나다'}${'정형외과의원'}`, 'utf16le') }, '가나다'],
    ['홀수 자리에 놓인 exe 글자', { 'app/ErpAuto.exe': Buffer.concat([Buffer.from([1]), Buffer.from(`${'가나다'}${'의원'}`, 'utf16le')]) }, '가나다'],
    ['전화번호', { 'app/ErpAuto.Core.dll': `MZ ${'010'}-${'0000'}-${'1234'}` }, '0000-1234'],
    ['주민번호 모양', { 'README.md': `${'000101'}-${'3000000'}` }, '3000000'],
    ['메일 주소', { 'app/ErpAuto.Core.dll': `MZ ${'someone'}@${'example.com'}` }, 'someone'],
    ['비밀 열쇠 파일', { 'app/ErpAuto.Core.dll': `-----BEGIN ${'PRIVATE'} KEY-----` }, 'BEGIN'],
    ['토큰', { 'app/Other.dll': Buffer.from(`${'eyJ'}hbGciOiJIUzI1NiJ9.${'eyJ'}yb2xlIjoieCJ9.sig`, 'utf16le') }, 'hbGci'],
    ['정해 두지 않은 파일', { 'app/people.xlsx': 'PK' }, ''],
    ['역슬래시 이름', { 'app\\Extra.dll': 'MZ' }, ''],
  ]
  it.each(bad)('AC-18116.7 %s가 들어 있으면 멈추고, 찾은 값은 찍지 않는다', (_, extra, secret) => {
    const result = check(extra)
    expect(result.ok, result.text).toBe(false)
    if (secret) expect(result.text).not.toContain(secret)
  }, 60_000)

  it('AC-18116.7 따로 준 낱말(UIS_ZIP_WORDS)도 찾고 그 낱말을 찍지 않는다. 빠진 주 파일도 멈춘다', () => {
    const word = '하늘빛마을'
    const result = check({ 'README.md': `# 의사랑 도우미\n${word}` }, { UIS_ZIP_WORDS: `다른말\n${word}` })
    expect(result.ok).toBe(false)
    expect(result.text).not.toContain(word)
    expect(check({ 'README.md': `# 의사랑 도우미\n${word}` }).ok).toBe(true)
  }, 60_000)
})

describe('REQ-18117 이름과 첫 설치', () => {
  const INSTALL = 'helper/install-erp-auto/install.ps1'
  const UNINSTALL = 'helper/install-erp-auto/uninstall.ps1'
  const README = 'helper/install-erp-auto/README.md'

  it("AC-18117.1 창 · 트레이 · 설치 글의 이름이 '의사랑 도우미'다", () => {
    const texts = read('helper/src/ErpAuto.Tray/Ui/Texts.cs')
    expect(texts).toContain('public const string Title = "의사랑 도우미";')
    expect(texts).not.toContain('ERP 자동 마감')
    // 윈도 알림 · 작업 관리자에 보이는 이름
    expect(read('helper/src/ErpAuto.Tray/ErpAuto.Tray.csproj')).toContain('<AssemblyTitle>의사랑 도우미</AssemblyTitle>')
    expect(read(README)).toMatch(/^# 의사랑 도우미/)
    expect(code(INSTALL)).toContain('의사랑 도우미를 설치했습니다.')
    expect(code(UNINSTALL)).toContain('의사랑 도우미')
  })

  it('AC-18117.1 설치 폴더 · 예약 작업 · 설정 자리 · 잠금 이름은 1.0.x 그대로다', () => {
    const install = code(INSTALL)
    expect(install).toContain("'Seoseungkwan\\ErpAuto\\app'")
    expect(install).toMatch(/Register-ErpTask -Name 'ErpAuto Agent' -Xml 'agent\.xml'/)
    expect(install).toMatch(/Register-ErpTask -Name 'ErpAuto Tray' -Xml 'tray\.xml'/)
    // 설정 자리는 설치가 건드리지 않는다
    expect(install).not.toMatch(/LOCALAPPDATA/i)
    expect(read('helper/src/ErpAuto.Tray/Run/Ports.cs')).toContain('Path.Combine(localAppData, "Seoseungkwan", "ErpAuto")')
    expect(read('helper/src/ErpAuto.Tray/Run/Rules.cs')).toContain('@"Local\\Seoseungkwan.ErpAuto.Tray"')
  })

  it('AC-18117.2 옛 바로가기는 지우고 새 이름으로 만들며, 돌던 1.0.x를 끈 뒤에 깐다', () => {
    const install = code(INSTALL)
    expect(install).toContain("'의사랑 도우미.lnk'")
    const make = install.slice(install.indexOf('function Set-DesktopShortcut'), install.indexOf('function Open-SettingsWindow'))
    expect(make).toMatch(/\$old = Join-Path \$desktop 'ERP 자동 마감\.lnk'/)
    // 새 것을 만든 뒤에 옛 것을 지운다(못 만들면 옛 것이 남아 열 수 있다)
    expect(make.indexOf('Remove-Item -LiteralPath $old')).toBeGreaterThan(make.indexOf("'의사랑 도우미.lnk'"))
    expect(install.search(/^ {4}Stop-ErpAuto$/m)).toBeGreaterThan(0)
    expect(install.search(/^ {4}Stop-ErpAuto$/m)).toBeLessThan(install.search(/^ {4}Clear-AppFolder$/m))
    const uninstall = code(UNINSTALL)
    expect(uninstall).toContain("'의사랑 도우미.lnk'")
    expect(uninstall).toContain("'ERP 자동 마감.lnk'")
  })

  it('AC-18117.2 옛 바로 가기가 안 지워졌으면 노란 글로 알리고 설치는 그대로 끝낸다', () => {
    const install = code('helper/install-erp-auto/install.ps1')
    expect(install).toMatch(/\$script:oldShortcut = Test-Path -LiteralPath \$old/)
    expect(install).toMatch(/if \(\$oldShortcut\) \{ Write-Host '바탕화면의 옛 아이콘 \[ERP 자동 마감\]은 못 지웠습니다\. 직접 지워 주세요\.' -ForegroundColor Yellow \}/)
    // 알리기만 한다: 멈추거나 실패 번호를 내지 않는다
    expect(install).not.toMatch(/oldShortcut[^\n]*(throw|exitCode|exit )/)
  })

  it('AC-18117.1 zip 이름은 웹이 주는 것과 같고 판은 ErpAuto.props에서 읽는다', () => {
    const zip = code('helper/install-erp-auto/make-zip.ps1')
    expect(zip).toContain('"uis-helper-$Version.zip"')
    expect(zip).toContain("'helper/ErpAuto.props'")
    expect(read(README)).toContain(`uis-helper-${LATEST_UIS_HELPER}.zip`)
    expect(zip).not.toContain('erp-auto-$Version')
  })
})
