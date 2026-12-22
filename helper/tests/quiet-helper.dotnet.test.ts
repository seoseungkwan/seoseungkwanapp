// 조용한 올리기의 도우미 윈도 부분(spec quiet-upload TASK-6)을 감싼다.
// - C# Precheck.Windows.Tests.Quiet: 여는 차례 · 조건 · 비킴 · 한도(가짜 시계 · 가짜 브라우저), 인자 글, 딸린 것까지 끄기(진짜 cmd · ping),
//   창구가 조용한 쪽과 사람을 가리기(127.0.0.1 실제 소켓). 윈도우에서만 돈다(이 PC). 진짜 크롬 · 진짜 사이트 · 진짜 비트는 쓰지 않는다.
// - Serve/QuietLoop.cs · ServeHost.cs · UpdateLoop.cs는 net48 exe라 글자로 보고 Release 빌드한다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildDotnet, runWindowsDotnet } from './runDotnet'

const HELPER_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
const ON_WINDOWS = process.platform === 'win32'

let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  if (ON_WINDOWS) run = runWindowsDotnet('Precheck.Windows.Tests.Quiet', { timeoutMs: 380_000 })
}, 400_000)

const tail = (text: string) => text.split('\n').slice(-60).join('\n')
const count = (prefix: 'Passed' | 'Failed', ac: string) => (run.output.match(new RegExp(`^\\s*${prefix} ${ac.replace(/\./g, '\\.')}\\b`, 'gm')) ?? []).length

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed', ac), tail(run.output)).toBe(0)
  expect(count('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

/** C# 글에서 주석을 뺀 것(주석에 적힌 낱말로 지나지 않게) */
const code = (...parts: string[]) =>
  readFileSync(path.join(HELPER_SRC, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe.runIf(ON_WINDOWS)('REQ-18206 도우미가 때맞춰 조용한 쪽을 켠다 (C# Precheck.Windows.Tests.Quiet, 이 PC)', () => {
  it('AC-18206.1 켜진 뒤 10분 전에는 열지 않는다', () => expectAc('AC-18206.1'))
  it('AC-18206.2 끝까지 돈 때는 다시 열지 않고, 연 것을 적지 못하면 열지 않는다', () => expectAc('AC-18206.2'))
  it('AC-18207.7 열쇠가 없어도 등록이 있으면 네 때는 연다', () => expectAc('AC-18207.7'))
  it('AC-18208.1 네 때 사이에는 10분마다 오늘만 올리는 쪽을 열고, 조건 · 비킴은 같다', () => expectAc('AC-18208.1'))
  it('AC-18206.3 웹 연결 · ERP 창 · 다른 도우미 · 비트 입력 중 · 등록 없음이면 열지 않고 다음에 다시 본다', () => expectAc('AC-18206.3'))
  it('AC-18206.4 AC-18208.4 여는 주소는 표 origin + /quiet 또는 /quiet?only=today 둘뿐, 창 없는 전용 프로필, 크롬 → 엣지', () => expectAc('AC-18206.4'))
  it('AC-18206.5 사람이 오면 조용한 연결만 바로 끊고 브라우저를 끈다', () => expectAc('AC-18206.5'))
  it('AC-18206.6 2분 · 25분 한도, 우리가 켠 것과 딸린 것만 끄고 도우미가 꺼져도 남지 않는다', () => expectAc('AC-18206.6'))
  it('AC-18206.7 도는 동안은 하나만 돌고 새 판 바꾸기가 볼 표시가 켜져 있다', () => expectAc('AC-18206.7'))
  it('AC-18206.8 긴 비트 읽기 도중에도 사람이 12초 안에 자리를 받고, 사람의 읽기는 끊기지 않는다', () => expectAc('AC-18206.8'))
})

describe('조용한 올리기 배선 (글자 · 빌드)', () => {
  it('AC-18206.3 AC-18206.4 QuietLoop는 창구 · 일 잠금 · ERP 창 · 다른 도우미 · 등록 · 열쇠 · 명령 표를 잇는다', () => {
    const loop = code('Precheck.Helper', 'Serve', 'QuietLoop.cs')
    expect(loop).toContain('HasActiveSession = () => server.HasActiveSession')
    expect(loop).toContain('IsErpOpen = ErpWindowHost.IsOpen')
    expect(loop).toContain('HasOtherHelper = ')
    expect(loop).toContain('WorkLock.TryAcquire(TimeSpan.Zero)')
    expect(loop).toContain('IsReady = HelperServices.IsRegistered')
    expect(loop).toContain('HasKey = HelperServices.CanUploadQuietly')
    expect(loop).toContain('Open = onlyToday => QuietBrowser.Start(BrowserFinder.ForThisPc().Find(), HelperServices.DataDirectory(), table, onlyToday)')
    expect(loop).toContain('Gate = HelperServices.QuietGate')
    expect(loop).toContain('server.VisitorCame += agent.OnVisitor')
    expect(loop).toContain('Drop = server.DropQuiet')
    expect(loop).not.toMatch(/https?:|Process\.Start\(/)
  })

  it('AC-18206.1 창구 모드에서만 켠다: ServeHost가 창구를 연 뒤 켜고, 네이티브 길은 건드리지 않는다', () => {
    const host = code('Precheck.Helper', 'Serve', 'ServeHost.cs')
    expect(host).toMatch(/server\.Start\(\);\s*QuietLoop\.Start\(server, table, log\);/)
    expect(code('Precheck.Helper', 'Program.cs')).not.toContain('Quiet')
  })

  it('AC-18203.3 AC-18206.8 조용한 연결의 신호가 비트 부품까지 간다: 읽기는 멈출 수 있는 비트로, 열쇠는 그 연결에만', () => {
    expect(code('Precheck.Helper', 'Serve', 'ServeHost.cs')).toContain('Program.NewDispatcher(table, log, HelloMode.Direct, onHello, signal)')
    const program = code('Precheck.Helper', 'Program.cs')
    for (const line of ['BitCommands.Register(dispatcher, HelperServices.Create(signal));', 'StatsCommands.Register(dispatcher, HelperServices.Create(signal));', 'RevenueCommands.Register(dispatcher, HelperServices.Create(signal));']) expect(program).toContain(line)
    const services = code('Precheck.Helper', 'Commands', 'HelperServices.cs')
    expect(services).toContain('new StoppableConnector(bit, stop)')
    expect(services).toContain('uploadKeys: UploadKeys(signal?.QuietStop != null)')
    // 도는 문장은 SQL 서버에 끊어 달라고 한다(진짜 비트가 없어 글자로만 본다)
    const db = code('Precheck.Windows', 'SqlBitDb.cs')
    expect(db).toMatch(/Volatile\.Write<Action\?>\(ref cancelRunning, command\.Cancel\);\s*try\s*\{\s*using var reader = command\.ExecuteReader\(\);/)
    expect(db).toMatch(/public void CancelQuery\(\)\s*\{\s*try\s*\{\s*Volatile\.Read\(ref cancelRunning\)\?\.Invoke\(\);/)
  })

  it('AC-18206.7 새 판 바꾸기는 조용한 올리기가 도는 동안 웹 연결이 있는 것처럼 미룬다', () => {
    expect(code('Precheck.Helper', 'Serve', 'UpdateLoop.cs')).toMatch(/HasActiveSession = \(\) => server\.HasActiveSession \|\| ErpWindowHost\.IsOpen\(\) \|\| HelperServices\.QuietGate\.IsOpen/)
  })

  it('AC-18206.4 조용한 올리기까지 넣은 도우미가 x86 net48 Release로 빌드된다', () => {
    const build = buildDotnet(path.join('helper', 'src', 'Precheck.Helper', 'Precheck.Helper.csproj'), { timeoutMs: 400_000 })
    expect(build.code, tail(build.output)).toBe(0)
  }, 420_000)
})
