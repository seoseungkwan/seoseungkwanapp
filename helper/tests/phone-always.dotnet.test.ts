// 폰 · 태블릿 늘 연결의 도우미 부분(spec phone-always TASK-2)을 감싼다.
// - C# Precheck.Core.Tests.PhoneAlways: 진료마다 저장(store.save visits), phone.host · phone.hostSay의 자리 · say 검사 · 답 모양, 켬 표시 파일
// - C# Precheck.Windows.Tests.PhoneAlways: 켜고 끄는 차례(가짜 시계 · 가짜 브라우저), 창구의 폰 자리(127.0.0.1 실제 소켓), 비트 DLL 차례, 새 판 바꾸기 앞뒤,
//   자리 지우기(임시 폴더 · junction). 윈도우에서만 돈다(이 PC). 진짜 크롬 · 진짜 도우미 자리 · 진짜 비트는 쓰지 않는다.
// - Precheck.Helper는 net48 exe라 글자로 보고 Release 빌드한다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkResult } from '../../src/lib/bridge/protocol'
import { LATEST_HELPER, PHONE_ALWAYS_HELPER } from '../../src/lib/bridge/versions'
import { buildDotnet, runDotnet, runWindowsDotnet } from './runDotnet'

const HELPER_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
const ON_WINDOWS = process.platform === 'win32'

type Run = { code: number; output: string }
let core: Run = { code: -1, output: '' }
let windows: Run = { code: -1, output: '' }

beforeAll(() => {
  core = runDotnet('Precheck.Core.Tests.PhoneAlways', { timeoutMs: 380_000 })
  if (ON_WINDOWS) windows = runWindowsDotnet('Precheck.Windows.Tests.PhoneAlways', { timeoutMs: 380_000 })
}, 800_000)

const tail = (text: string) => text.split('\n').slice(-60).join('\n')
/** 이름 앞머리의 AC 번호들 가운데 그 번호가 있는 시험 수 */
const count = (run: Run, prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} (?:AC-[\\d.]+ )*${ac.replace(/\./g, '\\.')}\\b`, 'gm')) ?? []).length

function expectAc(run: Run, ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(count(run, 'Failed', ac), tail(run.output)).toBe(0)
  expect(count(run, 'Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

/** C# 글에서 주석을 뺀 것(주석에 적힌 낱말로 지나지 않게) */
const code = (...parts: string[]) =>
  readFileSync(path.join(HELPER_SRC, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('REQ-19706 판', () => {
  it('AC-19706.3 도우미 판은 0.34.1이고 웹의 LATEST_HELPER와 같으며 PHONE_ALWAYS_HELPER는 0.34.0 그대로다', () => {
    const props = readFileSync(path.join(HELPER_SRC, '..', 'Directory.Build.props'), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe('0.34.1')
    expect([LATEST_HELPER, PHONE_ALWAYS_HELPER]).toEqual(['0.34.1', '0.34.0'])
  })
})

describe('REQ-19705 · REQ-19704 저장과 명령 모양 (C# Precheck.Core.Tests.PhoneAlways)', () => {
  it('AC-19705.1 두 곳에서 같은 달의 다른 환자를 고쳐도 둘 다 남는다', () => expectAc(core, 'AC-19705.1'))
  it('AC-19705.3 visits가 없으면 지금처럼 칸 전체를 바꾼다', () => expectAc(core, 'AC-19705.3'))
  it('AC-19704.2 시키는 일 · 답 모양', () => expectAc(core, 'AC-19704.2'))
  it('AC-19704.3 알리는 것은 정해 둔 칸뿐이고 자리마다 받는 명령이 다르다', () => expectAc(core, 'AC-19704.3'))
  it('AC-19701.6 켬 표시는 도우미 data 폴더에 있다', () => expectAc(core, 'AC-19701.6'))
  it('AC-19702.1 비트에 로그인해 두었으면 폰 자리가 다시 묻지 않는다', () => expectAc(core, 'AC-19702.1'))
})

describe('도우미의 답은 웹의 답 검사(src/lib/bridge/protocol.ts)를 지난다', () => {
  // C# 시험이 글자까지 맞춰 보는 답(Assert.Equal의 앞 글)을 그대로 꺼내 웹 검사에 넣는다: 어느 한쪽만 바뀌면 실패한다
  const source = readFileSync(path.resolve(HELPER_SRC, '..', 'tests', 'Precheck.Core.Tests', 'Store', 'WorkStoreVisits.test.cs'), 'utf8')
  const LITERAL = /"(?:[^"\\]|\\.)*"/g
  const text = (expr: string, names: Record<string, string>) =>
    (expr.match(new RegExp(`${LITERAL.source}|[A-Za-z]+`, 'g')) ?? []).map((part) => (part.startsWith('"') ? (JSON.parse(part) as string) : names[part])).join('')
  const Link = text(source.match(/const string Link = ([^;]+);/)?.[1] ?? '', {})
  const GoodSay = text(source.match(/const string GoodSay =([^;]+);/)?.[1] ?? '', { Link })
  const replies = [...source.matchAll(/Assert\.Equal\((("\{\\"(on|window)\\":)(?:[^;]*?)),\s*Data\(/g)].map((m) => ({ field: m[3], data: JSON.parse(text(m[1], { Link, GoodSay })) as unknown }))

  it('AC-19704.3 phone.host · phone.hostSay의 답 모양이 웹과 같다', () => {
    expect(replies.filter((r) => r.field === 'on').length).toBeGreaterThanOrEqual(2)
    expect(replies.filter((r) => r.field === 'window').length).toBeGreaterThanOrEqual(1)
    for (const reply of replies) expect(checkResult(reply.field === 'on' ? 'phone.host' : 'phone.hostSay', reply.data), JSON.stringify(reply.data)).toBe(true)
    // 다른 명령의 답으로는 지나지 않는다(검사가 살아 있다)
    expect(checkResult('phone.host', replies.find((r) => r.field === 'window')?.data)).toBe(false)
  })
})

describe.runIf(ON_WINDOWS)('REQ-19701 켜고 끄기 (C# Precheck.Windows.Tests.PhoneAlways, 이 PC)', () => {
  it('AC-19701.2 창으로 열고, 이미 로그인이 있으면 창 없이 켠다', () => expectAc(windows, 'AC-19701.2'))
  it('AC-19701.3 로그인이 끝나면 창이 닫힌 뒤 화면 없이 다시 켠다', () => expectAc(windows, 'AC-19701.3'))
  it('AC-19701.4 로그인하지 않으면 처음은 꺼짐, 다시 로그인이면 멈춤', () => expectAc(windows, 'AC-19701.4'))
  it('AC-19701.5 끄면 로그아웃 · 닫기 · 짝 지우기 · 자리 지우기, junction은 지우지 않는다', () => expectAc(windows, 'AC-19701.5'))
  it('AC-19702.8 등록한 병원이 바뀌면 전용 브라우저를 다시 켠다', () => expectAc(windows, 'AC-19702.8'))
  it('AC-19701.6 다시 켜도 그대로다', () => expectAc(windows, 'AC-19701.6'))
})

describe.runIf(ON_WINDOWS)('REQ-19703 폰 자리 (C# Precheck.Windows.Tests.PhoneAlways, 이 PC)', () => {
  it('AC-19703.1 전용 브라우저의 연결만 폰 자리에 앉는다', () => expectAc(windows, 'AC-19703.1'))
  it('AC-19703.2 사람 자리와 서로 막지 않는다', () => expectAc(windows, 'AC-19703.2'))
  it('AC-19703.3 폰 자리는 웹 연결로 세지 않고, 일하는 중에만 새 판을 미룬다', () => expectAc(windows, 'AC-19703.3'))
  it('AC-19703.4 비트 DLL은 한 번에 하나만', () => expectAc(windows, 'AC-19703.4'))
  it('AC-19703.5 죽거나 소식이 없으면 다시 켜고, 도우미가 끝나면 함께 끝난다', () => expectAc(windows, 'AC-19703.5'))
  it('AC-19703.6 새벽에 하루 한 번 새로 켠다', () => expectAc(windows, 'AC-19703.6'))
  it('AC-19703.7 닫을 때는 먼저 알리고 10초까지 기다린다', () => expectAc(windows, 'AC-19703.7'))
  it('AC-19703.8 켜지 못하면 E-PHONE-HOST', () => expectAc(windows, 'AC-19703.8'))
})

describe.runIf(ON_WINDOWS)('REQ-19704 카드와 이어 주는 쪽 사이 (C# Precheck.Windows.Tests.PhoneAlways, 이 PC)', () => {
  it('AC-19704.1 카드에 마지막 알림을 준다', () => expectAc(windows, 'AC-19704.1'))
  it('AC-19704.2 카드가 누른 일을 한 번만 건넨다', () => expectAc(windows, 'AC-19704.2'))
  it('AC-19704.3 옛 브라우저의 알림은 카드에 가지 않는다', () => expectAc(windows, 'AC-19704.3'))
  it('AC-19704.4 창은 [다시 로그인]을 누를 때만 뜬다', () => expectAc(windows, 'AC-19704.4'))
})

describe('늘 연결 배선 (글자 · 빌드)', () => {
  it('AC-19703.1 AC-19703.5 ServeHost는 창구를 열기 앞에 폰 자리를 붙이고, 연 뒤에 켜며, 끝날 때 닫는다', () => {
    const host = code('Precheck.Helper', 'Serve', 'ServeHost.cs')
    expect(host).toMatch(/PhoneHostLoop\.Attach\(server, table, log\);\s*server\.Start\(\);\s*QuietLoop\.Start\(server, table, log\);\s*PhoneHostLoop\.Start\(\);/)
    expect(host).toContain('Stopping = PhoneHostLoop.Stop')
    expect(host).toContain('PhoneHostCommands.Register(dispatcher, PhoneHostLoop.Host, signal.PhoneSeat);')
    const loop = code('Precheck.Helper', 'Serve', 'PhoneHostLoop.cs')
    expect(loop).toContain('server.PhonePeer = created.SeatOf')
    expect(loop).toContain('IsWorking = () => server.PhoneIsWorking')
    expect(loop).toContain('PhoneHostBrowser.Start(BrowserFinder.ForThisPc().Find(), kind, HelperServices.DataDirectory(), table, window)')
    expect(loop).toContain('PhoneHostBrowser.ClearFolder(HelperServices.DataDirectory())')
    expect(loop).not.toMatch(/https?:|Process\.Start\(|Cookies|Local State/)
  })

  it('AC-19703.3 AC-19703.5 새 판 바꾸기는 폰 자리가 일하면 미루고, 앞에서 닫고 되돌아오면 다시 켠다', () => {
    const update = code('Precheck.Helper', 'Serve', 'UpdateLoop.cs')
    expect(update).toContain('HelperServices.QuietGate.IsOpen || PhoneHostLoop.IsBusy()')
    expect(update).toContain('PauseHost = PhoneHostLoop.TryPause')
    expect(update).toContain('ResumeHost = PhoneHostLoop.Resume')
    // 조용한 올리기는 폰 자리를 보지 않는다
    expect(code('Precheck.Helper', 'Serve', 'QuietLoop.cs')).not.toContain('Phone')
  })

  it('AC-19704.3 확장으로 이은 도우미는 두 명령을 거절하고, 2 · 3초마다 오는 두 명령은 잘된 줄을 기록하지 않는다', () => {
    expect(code('Precheck.Helper', 'Program.cs')).toContain('PhoneHostCommands.Register(dispatcher, null, null);')
    expect(code('Precheck.Helper', 'DiagnosticLog.cs')).toMatch(/if \(code == null && \(cmd == PhoneHostCommands\.HostName \|\| cmd == PhoneHostCommands\.SayName\)\) return;/)
  })

  it('AC-19704.2 AC-19702.1 짝 숫자 창은 카드의 [취소] · 끄기에 바로 닫히고, 비트 로그인 기억은 폰 자리에 이어진다', () => {
    expect(code('Precheck.Helper', 'Commands', 'PhoneHelperServices.cs')).toMatch(/signal\.PhoneSeat is object seat && PhoneHostLoop\.Host\?\.MayPair\(seat\) == false/)
    expect(code('Precheck.Helper', 'Commands', 'HelperServices.cs')).toContain('signal.PhoneSeat != null ? PhoneStatsLogin : new StatsLogin(PhoneStatsLogin)')
  })

  it('AC-19704.2 AC-19702.8 카드의 [멈추기]는 도는 bit.input에, 등록한 병원은 돌보는 쪽에 이어진다', () => {
    expect(code('Precheck.Helper', 'Commands', 'PhoneHelperServices.cs')).toMatch(/signal\.PhoneSeat is object seat && PhoneHostLoop\.Host\?\.MustStop\(seat\) == true/)
    expect(code('Precheck.Helper', 'Commands', 'InputCommands.cs')).toContain('stopAsked: () => PhoneHelperServices.MustStop(signal)')
    expect(code('Precheck.Helper', 'Commands', 'InputCommands.cs')).toContain('WorkLock.TryAcquire(WorkLock.InputWaitOf(signal))')
    expect(code('Precheck.Helper', 'Serve', 'PhoneHostLoop.cs')).toContain('Hospital = HelperServices.RegisteredProfile')
  })

  it('AC-19703.4 비트 통계 화면 · 로그인 창은 한 차례(VendorTurn.Shared)로 줄 세운다', () => {
    expect(code('Precheck.Windows', 'VendorGridExport.cs')).toContain('VendorTurn.Shared.Read(')
    expect(code('Precheck.Windows', 'VendorLogin.cs')).toContain('VendorTurn.Shared.Hold(')
    expect(code('Precheck.Windows', 'ReadOnlyConnection.cs')).toContain('new VendorKept(VendorTurn.Shared,')
    expect(code('Precheck.Windows', 'ReadOnlyConnection.cs')).toContain('Harden(Kept.Read(installRoot, () => VendorConnectionString(installRoot))')
  })

  it('AC-19701.5 도우미는 로그인 자리의 파일을 읽지 않는다: 열고 지우기만 한다', () => {
    const all = ['PhoneHostAgent.cs', 'PhoneHostBrowser.cs'].map((file) => code('Precheck.Windows', 'PhoneHost', file)).join('\n')
    expect(all).not.toMatch(/ReadAll|OpenRead|FileStream|StreamReader|Cookies|remote-debugging|enable-automation/)
  })

  it('AC-19703.5 도우미 exe(net48)가 Release로 지어진다', () => {
    const build = buildDotnet('helper/src/Precheck.Helper/Precheck.Helper.csproj', { timeoutMs: 380_000 })
    expect(build.code, tail(build.output)).toBe(0)
  }, 400_000)
})
