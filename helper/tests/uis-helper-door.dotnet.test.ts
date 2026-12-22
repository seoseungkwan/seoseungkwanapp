// spec uis-helper TASK-3(REQ-18101 · 18102 · 18105 · 18106 · 18114 도우미 쪽): 트레이 창구.
// helper/tests/ErpAuto.Windows.Tests/Door(C#)를 한 번 돌린다 — 진짜 창구(127.0.0.1 빈 번호) · 진짜 관 · 시험용 운전기.
// 진짜 47614 · 예약 작업 · 의사랑 · %LOCALAPPDATA%는 쓰지 않는다. 진짜 자리를 잇는 글(Windows.cs)은 소스 글자로 본다
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const TRAY = path.join(ROOT, 'helper', 'src', 'ErpAuto.Tray')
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
      'FullyQualifiedName~ErpAuto.Windows.Tests.Door',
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

describe.skipIf(!ON_WINDOWS)('uis-helper TASK-3 C# 시험 (ErpAuto.Windows.Tests/Door)', () => {
  for (const [ac, title] of [
    ['AC-18101.1', '127.0.0.1에서만 · 웹앱 origin · 같은 사용자만'],
    ['AC-18101.2', '둘째 연결은 E-BRIDGE-BUSY'],
    ['AC-18101.3', 'hello는 의사랑 도우미 판'],
    ['AC-18101.4', '비트 도우미와 번호 · 이름이 겹치지 않음'],
    ['AC-18102.1', '처음 온 병원을 기억'],
    ['AC-18102.2', '다른 병원이면 모두 거절'],
    ['AC-18102.3', '짝 없는 연결은 거절'],
    ['AC-18102.4', '[병원 연결 지우기]'],
    ['AC-18105.1', '다른 회차 중이면 E-AUTO-BUSY'],
    ['AC-18105.2', '부탁은 바로 답하고 결과는 next로'],
    ['AC-18105.3', '끊기거나 조용하면 멈추고 닫음'],
    ['AC-18105.4', '저절로 채우기는 끝난 뒤에'],
    ['AC-18105.5', '엑셀 바이트가 남지 않음'],
    ['AC-18106.1', '잠가서 바꿔치기'],
    ['AC-18106.2', '정한 이름만'],
    ['AC-18106.3', '없으면 빈 답, 못 풀면 E-UIS-STORE'],
    ['AC-18106.4', '목록에 환자 값 없음'],
    ['AC-18114.2', '기간 채우기 · 다섯 단계 · 멈추기'],
    ['AC-18114.3', '시간표'],
    ['AC-18114.4', '채운 기록'],
    ['AC-18114.5', '코드 설정'],
    ['AC-18114.6', 'ERP 창 열기'],
    ['AC-18118.3', '저절로 불러오기는 사람이 쓰면 멈춤'],
  ]) {
    it(`${ac} ${title}`, () => {
      expect(count('Failed', ac), tail()).toBe(0)
      expect(count('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail()}`).toBeGreaterThan(0)
    })
  }

  it('AC-18101.1 Door 시험 전체가 지난다', () => {
    expect(run.code, tail()).toBe(0)
  })
})

describe('uis-helper TASK-3 트레이가 창구를 잇는 글', () => {
  const read = (...parts: string[]) => readFileSync(path.join(TRAY, ...parts), 'utf8').replace(/\r\n/g, '\n')

  it('AC-18101.1 트레이가 켜질 때 창구를 열고 끝날 때 닫는다. 표 번호 말고 다른 번호를 주지 않는다', () => {
    const wiring = read('Run', 'Windows.cs')
    expect(wiring).toMatch(/new DoorServer\(/)
    expect(wiring).not.toMatch(/new DoorServer\([^;]*port:/)
    expect(wiring).toMatch(/door\?\.Dispose\(\)/)
    expect(wiring).toMatch(/new DpapiProtector\(/)
  })

  it('AC-18101.5 트레이의 네트워크 코드는 Run/Door(와 Run/Update)에만 있다', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.name === 'bin' || e.name === 'obj' ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.cs') ? [path.join(dir, e.name)] : [],
      )
    const net = files(TRAY)
      .filter((file) => /System\.Net|DirectServer/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(TRAY, file).split(path.sep).join('/'))
    expect(net.length).toBeGreaterThan(0)
    for (const file of net) expect(file).toMatch(/^Run\/(Door|Update)\//)
  })

  it('AC-18105.5 창구 코드는 엑셀 · 예외 글을 기록하거나 임시 파일로 두지 않는다', () => {
    for (const name of readdirSync(path.join(TRAY, 'Run', 'Door'))) {
      const code = read('Run', 'Door', name).replace(/(^|[^:])\/\/.*$/gm, '$1')
      expect(code, name).not.toMatch(/Console\.|Trace\.|Debug\.|EventLog|GetTempPath|GetTempFileName|\.Message\b/)
      if (name !== 'PullStore.cs') expect(code, name).not.toMatch(/\bFile\.|FileStream|StreamWriter/)
    }
  })
})
