// spec phone-erp-uis TASK-2(REQ-20001 · 20002 · 20004 · 20005 · 20006 도우미 쪽): 의사랑 병원의 폰 ERP.
// helper/tests/ErpAuto.Windows.Tests의 폰 시험(C#)을 한 번 돌린다 — 진짜 창구(127.0.0.1 빈 번호) · 가짜 일꾼 · 가짜 ERP 창 · 가짜 브라우저 · 임시 폴더.
// 진짜 47614 · 의사랑 · 크롬 · %LOCALAPPDATA%는 쓰지 않는다. 진짜 자리를 잇는 글(Windows.cs)은 소스 글자로 본다
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ON_WINDOWS = process.platform === 'win32'
let run = { code: -1, output: '' }

beforeAll(() => {
  if (!ON_WINDOWS) return
  const home = path.join(os.homedir(), '.dotnet', 'dotnet.exe')
  const result = spawnSync(
    existsSync(home) ? home : 'dotnet',
    // 일꾼 · 운전기는 x86이라 시험 호스트도 x86으로 띄운다
    [
      'test',
      path.join('helper', 'tests', 'ErpAuto.Windows.Tests'),
      '--filter',
      ['Door.PhoneErpTests', 'Door.PhoneSeatTests', 'TrayRun.PhoneFillTests'].map((name) => `FullyQualifiedName~ErpAuto.Windows.Tests.${name}`).join('|'),
      '--logger',
      'console;verbosity=normal',
      '--',
      'RunConfiguration.TargetPlatform=x86',
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 560_000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
    },
  )
  run = { code: result.status ?? -1, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
}, 580_000)

const tail = () => run.output.split('\n').slice(-60).join('\n')
const count = (prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} ${ac.replace('.', '\\.')}(?![0-9])`, 'gm')) ?? []).length

describe.skipIf(!ON_WINDOWS)('phone-erp-uis TASK-2 C# 시험 (ErpAuto.Windows.Tests)', () => {
  for (const [ac, title] of [
    ['AC-20001.2', '도우미가 로그인할 창을 띄우고, 끝나면 화면 없는 쪽을 켠다'],
    ['AC-20001.3', '짝 숫자는 도우미 창에서 확인한다'],
    ['AC-20001.5', '짝은 의사랑 도우미 자리에 잠가 두고, 병원 연결을 지우면 못 쓴다'],
    ['AC-20002.1', '폰 자리와 사람 자리'],
    ['AC-20002.6', '새 판은 하던 일 뒤로'],
    ['AC-20004.1', '2분 쉴 때만 · 30분 · 잠김'],
    ['AC-20004.2', '받는 걸음'],
    ['AC-20004.3', '사람이 만지면 멈췄다 이어 받기'],
    ['AC-20004.4', '그만두기 · 멈추기'],
    ['AC-20004.5', '3시간 동안 이어 보기'],
    ['AC-20004.6', '다른 일이 도는 중'],
    ['AC-20004.7', '의사랑 통계 로그인'],
    ['AC-20004.8', '메모리에만'],
    ['AC-20004.9', '기다리는 동안 시간표를 막지 않음'],
    ['AC-20005.2', '같은 셈 · 같은 칸'],
    ['AC-20005.3', '코드 설정이 없으면 받지 않음'],
    ['AC-20005.5', '쥔 쪽지 · 서명 · 한 번'],
    ['AC-20006.1', '본 그 숫자를 채움'],
    ['AC-20006.3', 'ERP 로그인'],
    ['AC-20006.4', '멈추기'],
    ['AC-20006.5', '채운 날 기록'],
  ]) {
    it(`${ac} ${title}`, () => {
      expect(count('Failed', ac), tail()).toBe(0)
      expect(count('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail()}`).toBeGreaterThan(0)
    })
  }

  it('AC-20004.1 폰 시험 전체가 지난다', () => {
    expect(run.code, tail()).toBe(0)
  })
})

describe('phone-erp-uis TASK-2 트레이가 잇는 글', () => {
  const read = (...parts: string[]) => readFileSync(path.join(ROOT, 'helper', 'src', ...parts), 'utf8').replace(/\r\n/g, '\n')

  it('AC-20002.1 의사랑 도우미의 브라우저는 제 자료 폴더 · 의사랑 명령 표 · /uis-phone으로 켠다', () => {
    const wiring = read('ErpAuto.Tray', 'Run', 'Windows.cs')
    expect(wiring).toContain('PhoneHostBrowser.Start(BrowserFinder.ForThisPc().Find(), kind, dir, DoorServer.Table, window, PhoneHostBrowser.UisPagePath)')
    expect(wiring).toContain('door.Host.Start()')
    expect(read('Precheck.Windows', 'PhoneHost', 'PhoneHostBrowser.cs')).toContain('UisPagePath = "/uis-phone"')
  })

  it('AC-20002.6 새 판을 넘기기 앞에 폰을 잇는 브라우저를 닫고, 못 넘기면 다시 켠다', () => {
    const wiring = read('ErpAuto.Tray', 'Run', 'Windows.cs')
    expect(wiring).toContain('Pause = door.Host.TryPause')
    expect(wiring).toContain('Resume = door.Host.Resume')
  })

  it('AC-20004.8 폰이 볼 숫자 · 쪽지를 파일이나 기록에 쓰는 코드가 없다', () => {
    for (const file of [['Run', 'Door', 'PhoneErp.cs'], ['Run', 'Door', 'PhoneSeat.cs'], ['Run', 'PhoneRuns.cs']]) {
      const code = read('ErpAuto.Tray', ...file).replace(/(^|[^:])\/\/.*$/gm, '$1')
      expect(code, file.join('/')).not.toMatch(/\bFile\.|FileStream|StreamWriter|WriteText|Console\.|Trace\.|Debug\.|EventLog|\.Message\b/)
    }
  })
})
