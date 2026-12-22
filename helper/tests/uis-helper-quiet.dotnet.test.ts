// spec uis-helper TASK-15(REQ-18118): 웹앱을 안 열어도 올라가기의 도우미 쪽.
// C#: helper/tests/ErpAuto.Windows.Tests/Quiet — 때 셈(가짜 시계) · 진짜 창구(빈 번호) + 가짜 조용한 브라우저 · 올리기 열쇠.
// 진짜 크롬 · 사이트 · 의사랑 · %LOCALAPPDATA%는 쓰지 않는다. 진짜 부품을 잇는 글은 글자로 본다
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ON_WINDOWS = process.platform === 'win32'
const run = { code: -1, output: '' }

/** C# 글에서 주석을 뺀 것(주석에 적힌 낱말로 지나지 않게) */
const code = (rel: string) =>
  readFileSync(path.join(ROOT, 'helper', 'src', rel), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

beforeAll(() => {
  if (!ON_WINDOWS) return
  const home = path.join(os.homedir(), '.dotnet', 'dotnet.exe')
  const result = spawnSync(
    existsSync(home) ? home : 'dotnet',
    // 일꾼 · 운전기는 x86이라 시험 호스트도 x86으로 띄운다
    ['test', path.join('helper', 'tests', 'ErpAuto.Windows.Tests'), '--filter', 'FullyQualifiedName~ErpAuto.Windows.Tests.Quiet', '--logger', 'console;verbosity=normal', '--', 'RunConfiguration.TargetPlatform=x86'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 400_000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
    },
  )
  run.code = result.status ?? -1
  run.output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
}, 420_000)

function expectAc(ac: string) {
  const tail = run.output.split('\n').slice(-60).join('\n')
  const count = (prefix: string) => (run.output.match(new RegExp(`^\\s*${prefix} ${ac.replace('.', '\\.')}(?![0-9])`, 'gm')) ?? []).length
  expect(run.code, tail).toBe(0)
  expect(count('Failed'), tail).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail}`).toBeGreaterThan(0)
}

describe.runIf(ON_WINDOWS)('REQ-18118 웹앱을 안 열어도 올라가기 — C#', () => {
  it.each([
    ['AC-18118.1', '점심 한 번 · 저녁 3번까지, 2분 넘게 안 쓰는 때만, 도는 동안 새 판으로 바꾸지 않음'],
    ['AC-18118.3', '사람이 쓰는 중이면 저절로 불러오기를 시작하지 않음'],
    ['AC-18118.4', '붙은 웹앱에 맡기고, 사람이 웹앱을 열면 자리를 내줌'],
    ['AC-18118.5', '버튼으로 끝낸 적 없는 PC는 하지 않음'],
    ['AC-18118.7', '열쇠 원문은 도우미가 연 브라우저에만, 병원 연결을 지우면 열쇠도 지움'],
  ])('%s %s', (ac) => expectAc(ac))
})

describe('REQ-18118 잇기 — 소스 글자', () => {
  it('AC-18118.1 진짜 트레이는 크롬 → 엣지 차례로 /uis-pull 하나를 제 자료 폴더의 프로필로 열고, 창구를 연 뒤 시계를 켠다', () => {
    const windows = code('ErpAuto.Tray/Run/Windows.cs')
    expect(windows).toContain('OpenQuiet = () => QuietBrowser.Start(BrowserFinder.ForThisPc().Find(), dir, DoorServer.Table, page: QuietBrowser.UisPagePath)')
    expect(windows.indexOf('door.Quiet.Start();')).toBeGreaterThan(windows.indexOf('door.Start();'))
    expect(code('Precheck.Windows/Quiet/QuietBrowser.cs')).toContain('UisPagePath = "/uis-pull"')
  })

  it('AC-18118.7 열쇠는 따로 둔 구분자의 DPAPI로 잠그고, 기록하는 자리가 없다', () => {
    expect(code('ErpAuto.Tray/Run/Windows.cs')).toContain('QuietLock = new DpapiProtector(UploadKeyStore.EntropyBytes)')
    for (const file of ['DoorQuiet', 'DoorCommands', 'DoorServer']) expect(code(`ErpAuto.Tray/Run/Door/${file}.cs`)).not.toMatch(/\bLog\s*=|\.Append\(|File\.Write|Console\.|Trace\./)
  })

  it('AC-18118.3 운전기는 누르기 · 넣기 바로 앞마다 사람이 쓰는지 보고, 이미 누른 저장은 끝까지 기다린다(화면 시험은 진짜 의사랑 PC에서)', () => {
    const driver = code('ErpAuto.Fstat/FstatDriver.cs')
    const body = (from: string, to: string) => driver.slice(driver.indexOf(from), driver.indexOf(to, driver.indexOf(from)))
    // 메뉴 · 날짜 · 검색 · 엑셀 · 저장 · 줄 누르기는 모두 Clear를 지난다
    expect(body('public void Clear()', 'public void Press(')).toMatch(/_unknown\.Count == 0\)\s*\{\s*CheckPerson\(\);\s*return;/)
    expect(body('public AutomationElement Attach()', '_pid = f.Process.Id;')).toMatch(/CheckPerson\(\);[\s\S]*RestoreMinimized\(f\)/)
    expect(body('public AutomationElement WaitSaveDialog(', 'privacyDone = true;')).toMatch(/CheckPerson\(\);\s*AnswerPrivacy\(/)
    expect(body('void Ready()', 'Ready();\n')).toContain('s.CheckPerson();')
    expect(body('private string WaitSaved(', 'throw new FstatException(FstatCodes.Save);')).not.toContain('CheckPerson')
    // ERP 회차 · 버튼 불러오기는 보지 않는다: 저절로 부탁에만 넣고 끝나면 뺀다
    const pull = code('ErpAuto.Agent/PullRun.cs')
    expect(pull).toMatch(/if \(_ask\.Since is long since\) _driver\.Interrupted = /)
    expect(pull).toMatch(/finally\s*\{[^}]*_driver\.Interrupted = null;/)
    expect(code('ErpAuto.Agent/ExportRun.cs')).not.toContain('Interrupted')
  })

  it('AC-18118.1 비트 도우미의 때 · 한도는 그대로다: 의사랑 것은 부품으로만 넣는다', () => {
    const agent = code('Precheck.Windows/Quiet/QuietAgent.cs')
    expect(agent).toMatch(/Due \{ get; set; \} = QuietPlan\.Due;/)
    expect(agent).toMatch(/ReadLimit = TimeSpan\.FromMinutes\(2\);/)
    expect(agent).toMatch(/RunLimit = TimeSpan\.FromMinutes\(25\);/)
    expect(code('Precheck.Helper/Serve/QuietLoop.cs')).not.toMatch(/\bDue\b|\bReadLimit\b|\bRunLimit\b/)
  })
})
