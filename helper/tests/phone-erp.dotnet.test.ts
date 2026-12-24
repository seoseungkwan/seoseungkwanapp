// 폰으로 ERP 마감일지 채우기의 도우미 쪽(spec phone-erp TASK-2, 판 0.33.0)의 C# 시험을 감싼다.
// - Core(Phone/PhoneErp · Erp/PhoneErpFill): 폰 승인 다시 보기, 명령 셋, 걸음 · 상태, 창 하나의 신호 · 멈추기 · 빼기(가짜 크롬)
// - Windows(Erp/PhoneErpHost): 부르는 쪽 ↔ 진짜 이름 있는 관 ↔ 창 맡은 도우미(시험용 이름 · 가짜 브라우저). 윈도우에서만 돈다. 진짜 ERP · 깔려 있는 도우미는 건드리지 않는다
// - 도우미 이음(Program · ErpHelperServices)과 넣는 값이 새 나갈 길은 글자로 본다
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet, runWindowsDotnet } from './runDotnet'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
const ON_WINDOWS = process.platform === 'win32'
type Run = { code: number; output: string }
let core: Run = { code: -1, output: '' }
let windows: Run = { code: -1, output: '' }

beforeAll(() => {
  core = runDotnet('PhoneErp', { timeoutMs: 280_000 })
  if (ON_WINDOWS) windows = runWindowsDotnet('PhoneErp', { timeoutMs: 280_000 })
}, 600_000)

const tail = (text: string) => text.split('\n').slice(-50).join('\n')

function count(run: Run, prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${escaped}(?![0-9])`, 'gm')) ?? []).length
}

function expectAc(run: Run, ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(count(run, 'Failed', ac), tail(run.output)).toBe(0)
  expect(count(run, 'Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

/** 주석을 뺀 C# 글 */
const code = (...parts: string[]) =>
  readFileSync(path.join(SRC, ...parts), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('REQ-19403 폰 승인 · 쪽지 (C# Precheck.Core.Tests)', () => {
  it('AC-19403.4 짝 · 병원 · 서명 · 때가 맞을 때만 열고 받은 때를 창보다 먼저 파일에 남긴다. 웹 시험 서명이 맞고 청구메모 승인과 섞이지 않는다', () => expectAc(core, 'AC-19403.4'))
  it('AC-19403.5 쪽지 · 비트 · 31일이 아니면 E-ERP-JOB이고 창을 열지 않는다', () => expectAc(core, 'AC-19403.5'))
})

describe('REQ-19404 저절로 채우기 · 진행 · 멈추기 (C# Precheck.Core.Tests · Precheck.Windows.Tests)', () => {
  it('AC-19404.2 걸음과 결과 셈을 상태로 주고, 창이 없으면 none이다', () => expectAc(core, 'AC-19404.2'))
  it('AC-19404.3 멈추기는 그 자리에서 한 줄을 돌려 부탁한다(부르는 관 이름은 그대로)', () => expectAc(core, 'AC-19404.3'))
  it('AC-19404.4 이미 채우는 중이면 E-ERP-BUSY이고 승인 때를 쓰지 않는다', () => expectAc(core, 'AC-19404.4'))
  it('AC-19404.5 login이면 앞으로 가져온다', () => expectAc(core, 'AC-19404.5'))
  it('AC-19404.6 2분 · 10분 신호가 없으면 넘은 것이고, 빼면 늦은 신호를 버린다', () => expectAc(core, 'AC-19404.6'))
  it('AC-19404.7 앞 판이 맡은 창이면 E-ERP-WINDOW이고 승인 때를 쓰지 않는다', () => expectAc(core, 'AC-19404.7'))
  it('AC-19404.8 사람이 여는 글 · ERP 자동 마감의 글 · 부르기는 한 글자도 다르지 않다', () => expectAc(core, 'AC-19404.8'))
  it('AC-19404.9 답 · 기록 · 상태에 칸 값 · 병원 이름이 없다', () => expectAc(core, 'AC-19404.9'))
  it('AC-19405.3 폰에 주는 건너뛴 날에서 진료 0건 날을 뺀다', () => expectAc(core, 'AC-19405.3'))
  it('AC-19405.5 채우던 중 끊기거나 다른 화면으로 바뀌면 결과 모름이다', () => expectAc(core, 'AC-19405.5'))

  it.runIf(ON_WINDOWS).each(['AC-19404.1', 'AC-19404.2', 'AC-19404.3', 'AC-19404.4', 'AC-19404.5', 'AC-19404.6', 'AC-19404.7', 'AC-19404.8', 'AC-19404.9', 'AC-19405.5'])(
    '%s 창 맡은 도우미와 부르는 쪽(진짜 이름 있는 관 · 가짜 브라우저)',
    (ac) => expectAc(windows, ac),
  )
})

describe('REQ-19406 판 · 울타리', () => {
  it('AC-19406.2 도우미 판 0.34.1, 명령 표 맨 끝에 erp.fill · erp.fillState · erp.fillStop', () => expectAc(core, 'AC-19406.2'))
  it('AC-19406.3 부를 수 있는 관 이름은 그대로 11개다', () => expectAc(core, 'AC-19406.3'))

  it('AC-19404.1 AC-19403.4 도우미 입구(Program.NewDispatcher)가 명령 셋을 한 번 붙이고, 청구메모와 같은 승인 검사 · 같은 등록을 쓰며, 창은 [ERP 열기]와 같은 부르는 쪽 하나다', () => {
    const program = code('Precheck.Helper', 'Program.cs')
    const shared = program.slice(program.indexOf('static Dispatcher NewDispatcher('), program.indexOf('static int Main('))
    expect(shared).toContain('ErpFillCommands.Register(dispatcher, ErpHelperServices.CreateFiller(), PhoneHelperServices.Approvals, HelperServices.RegisteredInstitution);')
    expect(program.split('ErpFillCommands.Register(').length - 1).toBe(1)
    const services = code('Precheck.Helper', 'Commands', 'ErpHelperServices.cs')
    expect(services.split('new ErpWindowLauncher(').length - 1).toBe(1)
    expect(services).toMatch(/public static IErpFiller CreateFiller\(\)/)
    // 살아 있는데 닿지 못한 것을 '없음'으로 말하지 않는다(진짜 도우미만 잠금을 본다)
    expect(code('Precheck.Windows', 'Erp', 'ErpWindowLauncher.cs')).toMatch(/IsHostAlive = \(\) => ErpWindowHost\.IsOpen\(\)/)
  })

  it('AC-19404.9 폰 채우기 C#은 쪽지를 파일 · 기록 · 명령 줄에 두지 않는다(기록은 정해 둔 이름과 번호뿐)', () => {
    for (const name of ['FillRun.cs', 'FillStep.cs', 'ErpFillCommands.cs', 'ErpWindow.cs']) {
      expect(code('Precheck.Core', 'Erp', name), name).not.toMatch(/\bFile\.|StreamWriter|FileStream|Console\.|Trace\.|Debug\.|\blog\b|Process/i)
    }
    const run = code('Precheck.Core', 'Erp', 'FillRun.cs')
    expect(run).not.toMatch(/hospital/i)
    const host = code('Precheck.Windows', 'Erp', 'ErpWindowHost.cs')
    const logs = [...host.matchAll(/Log\??(?:\.Invoke)?\(([^)]*)\)/g)].map((m) => m[1])
    expect(logs).toContain('ErpFillCommands.FillName, code')
    for (const args of logs) expect(args).toMatch(/^(?:ErpCommands\.OpenName|ErpFillCommands\.FillName), (?:code|ErpErrors\.\w+|null)$/)
  })

  it('AC-19404.8 AC-19406.2 의사랑 도우미의 저절로 · [지금 채우기]는 steps를 켜지 않고(폰이 시킨 채우기만, specs/phone-erp-uis) 판도 따로다', () => {
    for (const dir of ['ErpAuto.Tray', 'ErpAuto.Agent']) {
      const files = readdirSync(path.join(SRC, dir), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.cs') && !/(^|[\\/])(obj|bin)[\\/]/.test(f))
      expect(files.length, dir).toBeGreaterThan(0)
      const on = files.filter((file) => /\bSteps\s*=\s*true/.test(code(dir, file))).map((file) => file.replace(/\\/g, '/'))
      expect(on, dir).toEqual(dir === 'ErpAuto.Tray' ? ['Run/RunEngine.cs'] : [])
    }
    const engine = code('ErpAuto.Tray', 'Run/RunEngine.cs')
    const phone = engine.slice(engine.indexOf('public void RunPhoneFill('), engine.indexOf('private void ShowErp('))
    expect(engine.match(/\bSteps\s*=\s*true/g)).toHaveLength(1)
    expect(phone).toMatch(/Steps = true/)
    const props = readFileSync(path.resolve(SRC, '..', 'Directory.Build.props'), 'utf8')
    expect(props).toContain('<Version>0.34.1</Version>')
  })
})
