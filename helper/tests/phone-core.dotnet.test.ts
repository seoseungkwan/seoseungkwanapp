// 폰으로 청구메모 넣기의 도우미 쪽(spec phone-memo TASK-3 · TASK-12, 판 0.34.0)의 C# 시험(helper/tests/Precheck.Core.Tests/Phone/*.test.cs)을 감싼다.
// dotnet test를 한 번 돌리고, AC마다 그 AC ID가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
// 윈도우 창(PhonePairWindow · ProgressWindow 폰 글)과 도우미 이음(Program · InputParts · ServeInputCommands)은 이 서버에서 띄울 수 없어 글자로 본다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Phone'
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet(FILTER, { timeoutMs: 280_000 })
}, 300_000)

function lines(prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
}

function tail(text: string): string {
  return text.split('\n').slice(-40).join('\n')
}

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(lines('Failed', ac), tail(run.output)).toBe(0)
  expect(lines('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

const code = (...parts: string[]) => readFileSync(path.join(SRC, ...parts), 'utf8')

describe('REQ-19102 짝 숫자 · 내용 해시 · 승인 서명이 웹과 같다 (C# Precheck.Core.Tests.Phone)', () => {
  it('AC-19102.1 짝 숫자 888517(888 517, PC 한 번 값까지 넣음), 열쇠 · 한 번 값이 하나라도 다르면 다른 숫자', () => expectAc('AC-19102.1'))
  it('AC-19102.3 내용 해시가 design.md 2-4 시험 값과 같다', () => expectAc('AC-19102.3'))
  it('AC-19102.4 서명이 맞고, 글 · 기관기호 · 짝 id가 다르면 틀리다', () => expectAc('AC-19102.4'))
})

describe('REQ-19105 도우미 짝 명령 · 비트 기간 읽기 (C# Precheck.Core.Tests.Phone)', () => {
  it('AC-19105.1 phone.pair는 숫자를 스스로 셈해 창을 띄우고 [연결]이면 DPAPI 파일에 짝을 둔다, 모양이 틀리면 창 없이 E-HELPER-BAD-MESSAGE', () => expectAc('AC-19105.1'))
  it('AC-19105.2 phone.off는 지우고 {ok:true}, phone.links는 짝 id · 이름 · 짝지은 때만', () => expectAc('AC-19105.2'))
  it('AC-19105.3 bit.listPeriod는 내원내역 기간과 PC를 쓰지 않은 초만, 창이 없으면 from · to가 null(bit-open AC-19603.1)', () => expectAc('AC-19105.3'))
  it('AC-19105.4 20개까지(오래된 것을 뺌), 깨진 파일은 빈 목록', () => expectAc('AC-19105.4'))
  it('AC-19105.5 등록이 없으면 phone.pair는 창 없이 E-PHONE-NOT-PAIRED, 다른 병원 · 기관기호 없는 짝은 phone.links에 없고 원격 승인은 E-PHONE-NOT-PAIRED로 거절하며 지운다', () => expectAc('AC-19105.5'))
})

describe('REQ-19110 폰 묶음 검사 (C# Precheck.Core.Tests.Phone)', () => {
  it('AC-19110.1 서명이 틀리면 아무도 열지 않고 E-PHONE-SIGN, 짝이 없으면 E-PHONE-NOT-PAIRED', () => expectAc('AC-19110.1'))
  it('AC-19110.2 10분 넘은 · 앞선 승인보다 이른 승인은 E-PHONE-SIGN, 같은 승인의 다음 묶음은 받되 다시 쓰기는 막는다', () => expectAc('AC-19110.2'))
  it('AC-19110.3 승인 목록에 없는 사람 · 승인과 다른 replaces · appends는 E-PHONE-SIGN, checkedByHand는 E-HELPER-BAD-MESSAGE', () => expectAc('AC-19110.3'))
  it('AC-19110.4 PC 확인 창 없음, 묻지 않기를 쓰지도 켜지도 않는다. 승인한 비트 글과 같을 때만 바꾸거나 붙인다', () => expectAc('AC-19110.4'))
  it('AC-19110.5 MustAsk면 아무도 열지 않고 stopped · E-PHONE-NEED-PC', () => expectAc('AC-19110.5'))
  it('AC-19110.6 진행 창 글 · 숫자는 폰 묶음 전체로', () => expectAc('AC-19110.6'))
  it('AC-19111.3 진행 창 [멈추기]는 지금 사람까지 하고 그 묶음을 멈춘다', () => expectAc('AC-19111.3'))
  it('AC-19115.1 판 0.34.0, 명령 표에 phone.* 셋 · bit.listPeriod · bit.input remote', () => expectAc('AC-19115.1'))
})

describe('REQ-19105 · REQ-19110 도우미 창과 이음 (윈도우 코드 글자)', () => {
  it('AC-19105.1 짝 창(PhonePairWindow)은 PhonePrompt 글을 쓰고 [연결]이 기본 단추, 맨 위 · 시간 지남 · 닫으라는 신호에 닫힌다', () => {
    const window = code('Precheck.Windows', 'PhonePairWindow.cs')
    expect(window).toContain('class PhonePairWindow : IPhonePairWindow')
    for (const text of ['PhonePrompt.PairTitle', 'PhonePrompt.PairAsk', 'PhonePrompt.PairNote', 'PhonePrompt.Connect', 'PhonePrompt.Cancel']) expect(window).toContain(text)
    expect(window).toContain('AcceptButton = connect')
    expect(window).toContain('TopMost = true')
    expect(window).toContain('closeRequested()')
    expect(window).toContain('Sta.Run(')
    expect(window).not.toMatch(/Console\.|File\.(Write|Append)/)
  })

  it('AC-19105.3 도우미는 GetLastInputInfo로 PC를 쓰지 않은 초를 재어 창구 · 네이티브 두 길 모두에 준다(못 재면 null)', () => {
    const idle = code('Precheck.Windows', 'UserIdle.cs')
    expect(idle).toContain('GetLastInputInfo')
    expect(idle).toContain('return null;')
    for (const file of ['InputCommands.cs', 'InputParts.cs']) expect(code('Precheck.Helper', 'Commands', file)).toContain('idleSeconds: UserIdle.Seconds')
  })

  it('AC-19110.6 진행 창(ProgressWindow)은 폰 글 모드가 따로 있고 보통 모드 글은 그대로다', () => {
    const window = code('Precheck.Windows', 'ProgressWindow.cs')
    expect(window).toContain('PhonePrompt.Progress(')
    expect(window).toContain('PhonePrompt.ProgressNote')
    expect(window).toContain('public static ProgressWindow ForPhone()')
    expect(window).toContain('"입력 " + done + "/" + total + "명"')
    expect(window).toContain('"입력 중 이 PC를 만지지 마세요"')
    expect(window).toContain('"지금 환자까지 하고 멈춥니다"')
  })

  it('AC-19105.1 AC-19110.1 도우미 입구(Program.NewDispatcher)가 짝 명령을 한 번 붙이고, 두 모드의 bit.input이 같은 승인 검사와 폰 진행 창을 쓴다', () => {
    const program = code('Precheck.Helper', 'Program.cs')
    const shared = program.slice(program.indexOf('static Dispatcher NewDispatcher('), program.indexOf('static int Main('))
    expect(shared).toContain('PhoneCommands.Register(dispatcher, PhoneHelperServices.Create(signal));')
    expect(program.split('PhoneCommands.Register(').length - 1).toBe(1)
    const parts = code('Precheck.Helper', 'Commands', 'InputParts.cs')
    expect(parts).toContain('phone: PhoneHelperServices.Approvals')
    expect(parts).toContain('openPhoneProgress: _ => ProgressWindow.ForPhone()')
    const serve = code('Precheck.Helper', 'Commands', 'InputCommands.cs')
    expect(serve).toContain('phone: PhoneHelperServices.Approvals')
    expect(serve).toContain('openPhoneProgress: browser.LowerBefore(_ => ProgressWindow.ForPhone())')
    const services = code('Precheck.Helper', 'Commands', 'PhoneHelperServices.cs')
    expect(services).toContain('new DpapiProtector(PhoneLinkStore.EntropyBytes)')
    expect(services).toContain('HelperServices.DataDirectory()')
    expect(services).toContain('new PhonePairWindow()')
  })

  it('AC-19105.5 짝 명령은 이 PC 등록(registration.dat)의 기관기호를 읽는 함수를 받는다(bit.check · 등록 확인과 같은 저장소)', () => {
    const services = code('Precheck.Helper', 'Commands', 'PhoneHelperServices.cs')
    expect(services).toContain('HelperServices.RegisteredInstitution')
    const helper = code('Precheck.Helper', 'Commands', 'HelperServices.cs')
    const reader = helper.slice(helper.indexOf('public static string? RegisteredInstitution()'))
    expect(reader).toMatch(/^public static string\? RegisteredInstitution\(\) =>[^;]*Registered\(NewStore\(\)\)/)
  })
})
