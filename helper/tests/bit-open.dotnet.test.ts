// 비트와 내원내역 저절로 열기(specs/bit-open TASK-1)의 C# 시험을 감싼다. 비트 화면은 모두 가짜다.
// 창 찾기 · 누르기 · [기간] · [검색]은 윈도우에서만 가짜 비트(임시 폴더의 exe)로 돌고, 실제 비트는 의원 PC에서만 안다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { BIT_OPEN_HELPER, LATEST_HELPER } from '../../src/lib/bridge/versions'
import { runDotnet, runWindowsDotnet } from './runDotnet'

const HELPER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ON_WINDOWS = process.platform === 'win32'

/** 주석을 뺀 코드 */
const code = (file: string) =>
  readFileSync(path.join(HELPER, file), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')

type Run = { code: number; output: string }
let core: Run = { code: -1, output: '' }
let windows: Run = { code: -1, output: '' }

beforeAll(() => {
  core = runDotnet('BitOpen', { timeoutMs: 280_000 })
  if (ON_WINDOWS) windows = runWindowsDotnet('BitOpen', { timeoutMs: 500_000 })
}, 800_000)

const tail = (text: string) => text.split('\n').slice(-60).join('\n')

function expectAc(run: Run, ac: string) {
  const escaped = ac.replace(/\./g, '\\.')
  const count = (prefix: string) => (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed'), tail(run.output)).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

describe('REQ-19601 외래진료실과 내원내역을 연다 (C# BitOpen, 가짜 창)', () => {
  it('AC-19601.1 꺼져 있으면 지문보다 먼저 한 번 켜고 [외래환자]가 보일 때까지 2분까지 기다린다', () => expectAc(core, 'AC-19601.1'))
  it('AC-19601.2 본 화면만 있으면 [외래환자]를 한 번 누르고 내원내역을 20초까지 기다린다', () => expectAc(core, 'AC-19601.2'))
  it('AC-19601.3 다 떠 있으면 아무것도 하지 않고 최소화된 창은 되돌린다', () => expectAc(core, 'AC-19601.3'))
  it('AC-19601.4 못 열면 아무도 넣지 않고 E-BIT-OPEN과 까닭, 기록 · 결과 줄 없음', () => expectAc(core, 'AC-19601.4'))
  it('AC-19601.5 멈추면 그 뒤로 켜거나 누르지 않고 지금의 취소로 끝낸다', () => expectAc(core, 'AC-19601.5'))
  it('AC-19601.6 여럿이면 열지 않고 지금 지문 검사에 맡긴다', () => expectAc(core, 'AC-19601.6'))
  it('AC-19601.7 PC 확인이 꼭 필요한 폰 묶음이나 넣을 사람이 없는 묶음은 비트를 켜지 않는다', () => expectAc(core, 'AC-19601.7'))

  it('AC-19601.1 여는 곳은 한 곳, 폰 거절 다음 · 지문 앞이다', () => {
    const runner = code('src/Precheck.Core/Input/InputRunner.cs')
    expect(runner.match(/\.OpenVisits\(/g)).toHaveLength(1)
    expect(runner.indexOf('InputCommands.NeedPc()')).toBeLessThan(runner.indexOf('.OpenVisits('))
    expect(runner.indexOf('.OpenVisits(')).toBeLessThan(runner.indexOf('.CheckFingerprint()'))
  })

  it('AC-19601.1 AC-19601.2 등록 위치의 exe만 인자 없이 관리자일 때만 켜고, 마우스 · 키보드 · 초점 · 앞으로 가져오기를 쓰지 않는다', () => {
    const file = code('src/Precheck.Windows/BitWindows.cs')
    expect(file.match(/Process\.Start\(/g)).toHaveLength(1)
    expect(file).toContain('WindowsBuiltInRole.Administrator')
    expect(file).not.toMatch(/Arguments|Verb|runas/)
    expect(file).not.toMatch(/Mouse\b|Keyboard\b|SetForegroundWindow|SetFocus|SetActiveWindow|SendInput|keybd_event|mouse_event|SetCursorPos/)
    // 누르기는 접근성 말 하나뿐이다: 단추에 보내는 다른 말이 없다
    expect(file.match(/accDoDefaultAction\(/g)).toHaveLength(1)
    expect(file).not.toMatch(/BM_CLICK|WM_COMMAND|PostMessage|WM_CLOSE|\.Kill\(/)
    const target = code('src/Precheck.Windows/NativeTarget.cs')
    expect(target).toContain('Path.Combine(root, "EXE", "BITDoctorOrder.exe")')
  })
})

describe('REQ-19602 기간을 맞추고 [검색]을 누른다', () => {
  it('AC-19602.2 [검색] 뒤 제목의 기간이 같아질 때까지 20초까지 기다린다', () => expectAc(core, 'AC-19602.2'))
  it('AC-19602.3 PC는 다르면 묶음 기간으로, 폰은 담고 있으면 그대로', () => expectAc(core, 'AC-19602.3'))
  it('AC-19602.4 처방코드 · 상병 칸은 고치지 않고 지금 검사로 멈춘다', () => expectAc(core, 'AC-19602.4'))

  it('AC-19602.1 AC-19602.2 AC-19602.4 [기간] → 날짜 → 검색 종류 → 검색 칸 비우기 → [검색] 차례이고, 단추에는 말(BM_CLICK)만 보낸다', () => {
    const file = code('src/Precheck.Windows/UChartAutomation.cs')
    const start = file.indexOf('public string? SetListPeriod(')
    const body = file.slice(start, file.indexOf('private static bool IsDatePicker('))
    expect(start).toBeGreaterThan(0)
    expect(body).toContain('"chk_period"')
    const order = ['PressOnce(period)', 'PeriodTyper.SetPeriod(', 'lastSearch = null', 'EnsureChartMode(', 'SetSearchText(', 'PressOnce(search)', 'SearchWait.ForPeriod('].map((text) => body.indexOf(text))
    expect(order.every((at) => at > 0), String(order)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(body).not.toMatch(/txtOdrCod|chkOdrExcept|Invoke|ClickButton|Mouse\.|Keyboard\.|SetForegroundWindow/)
  })
})

describe('REQ-19603 · REQ-19604 비트가 꺼져 있을 때의 답과 안내 글', () => {
  it('AC-19604.4 도우미 판은 0.34.1이고 웹의 LATEST_HELPER와 같으며 BIT_OPEN_HELPER는 0.34.0 그대로다', () => {
    expect(readFileSync(path.join(HELPER, 'Directory.Build.props'), 'utf8').match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe('0.34.1')
    expect([LATEST_HELPER, BIT_OPEN_HELPER]).toEqual(['0.34.1', '0.34.0'])
  })
  it('AC-19603.1 bit.listPeriod는 창이 없으면 from · to가 null이고 아무것도 누르지 않는다', () => expectAc(core, 'AC-19603.1'))
  it('AC-19604.1 PC 확인 창 주의 첫 줄은 날짜를 저절로 맞춘다고 한다', () => expectAc(core, 'AC-19604.1'))
})

describe.runIf(ON_WINDOWS)('윈도우 부분을 가짜 비트로 본다 (C# Precheck.Windows.Tests BitOpen)', () => {
  it('AC-19601.1 등록한 exe를 켜고 내원내역까지 연다', () => expectAc(windows, 'AC-19601.1'))
  it('AC-19601.2 도구 줄의 [외래환자] 하나만 접근성으로 누른다', () => expectAc(windows, 'AC-19601.2'))
  it('AC-19601.3 최소화된 창을 되돌린다', () => expectAc(windows, 'AC-19601.3'))
  it('AC-19601.4 다른 창 · 답 없음이면 까닭을 돌려준다', () => expectAc(windows, 'AC-19601.4'))
  it('AC-19601.5 멈춘 뒤에는 누르지 않는다', () => expectAc(windows, 'AC-19601.5'))
  it('AC-19601.6 내원내역이 여럿이면 누르지 않는다', () => expectAc(windows, 'AC-19601.6'))
  it('AC-19602.1 잠긴 날짜 칸을 [기간]으로 푼다', () => expectAc(windows, 'AC-19602.1'))
  it('AC-19602.2 [검색]을 한 번 누르고 제목을 기다린다', () => expectAc(windows, 'AC-19602.2'))
})
