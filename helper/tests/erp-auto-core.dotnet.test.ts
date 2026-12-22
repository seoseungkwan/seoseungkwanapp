// spec erp-auto TASK-1(REQ-17001 · 17002 · 17003 · 17007 · 17008 · 17009 · 17017): ERP 자동 마감 뼈대 · 계약 · 시간표 규칙.
// helper/tests/ErpAuto.Core.Tests(C#)를 dotnet test로 한 번 돌리고, AC마다 그 AC 번호(AC_17002_1_…)가 붙은 C# 시험이 실제로 돌았고
// 하나도 실패하지 않았는지 본다. 파일 글자로 보는 것: sln · props · csproj 짜임 · Core가 다른 프로젝트 · 윈도 API를 참조하지 않음 · 트레이 Program 잇기만.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER = path.join(ROOT, 'helper')
let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet('ErpAuto.Core.Tests', { project: 'helper/tests/ErpAuto.Core.Tests', timeoutMs: 560_000 })
}, 580_000)

function tail(text: string): string {
  return text.split('\n').slice(-40).join('\n')
}

function lines(prefix: 'Passed' | 'Failed', ac: string): number {
  const id = ac.replace(/[-.]/g, '_')
  return (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${id}_`, 'gm')) ?? []).length
}

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(lines('Failed', ac), tail(run.output)).toBe(0)
  expect(lines('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

function read(...parts: string[]): string {
  const file = path.join(HELPER, ...parts)
  if (!existsSync(file)) throw new Error(`${path.relative(ROOT, file)} 파일이 없다`)
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
}

/** C# 글에서 // 주석을 지운다(코드 줄만 본다) */
function code(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n')
}

const CORE_FILES = [
  'Contracts/Ymd.cs',
  'Contracts/AutoErrors.cs',
  'Contracts/Settings.cs',
  'Contracts/State.cs',
  'Contracts/LogLine.cs',
  'Contracts/AgentMessages.cs',
  'Contracts/PipeLine.cs',
  'Contracts/Tray.cs',
  'Schedule/ScheduleRules.cs',
]

describe('erp-auto TASK-1 짜임 (파일 글자)', () => {
  it('AC-17001.1 ErpAuto.sln에 ErpAuto 프로젝트 전부 + 참조하는 도우미 둘, Precheck.sln에는 ErpAuto가 없다', () => {
    const sln = read('ErpAuto.sln')
    for (const project of [
      'src\\ErpAuto.Core\\ErpAuto.Core.csproj',
      'src\\ErpAuto.Uis\\ErpAuto.Uis.csproj',
      'src\\ErpAuto.Fstat\\ErpAuto.Fstat.csproj',
      'src\\ErpAuto.Agent\\ErpAuto.Agent.csproj',
      'src\\ErpAuto.Tray\\ErpAuto.Tray.csproj',
      'tests\\ErpAuto.Core.Tests\\ErpAuto.Core.Tests.csproj',
      'tests\\ErpAuto.Windows.Tests\\ErpAuto.Windows.Tests.csproj',
      'tests\\FakeFStat\\FakeFStat.csproj',
      'src\\Precheck.Core\\Precheck.Core.csproj',
      'src\\Precheck.Windows\\Precheck.Windows.csproj',
    ]) {
      expect(sln, project).toContain(`"${project}"`)
    }
    expect(read('Precheck.sln')).not.toMatch(/ErpAuto|FakeFStat/)
  })

  it('AC-17001.1 프로젝트 틀: Core netstandard2.0(참조 없음) · Agent · Tray net48 exe · 시험 net10.0;net48 · net48', () => {
    const core = read('src', 'ErpAuto.Core', 'ErpAuto.Core.csproj')
    expect(core).toContain('<TargetFramework>netstandard2.0</TargetFramework>')
    expect(core).not.toContain('ProjectReference')
    const agent = read('src', 'ErpAuto.Agent', 'ErpAuto.Agent.csproj')
    expect(agent).toContain('<TargetFramework>net48</TargetFramework>')
    expect(agent).toContain('<OutputType>Exe</OutputType>')
    expect(agent).toContain('<AssemblyName>ErpAutoAgent</AssemblyName>')
    // 일꾼은 Precheck.Core.dll(네트워크)을 싣지 않는다
    expect(agent).not.toMatch(/Reference Include="[^"]*Precheck\./)
    for (const ref of ['../ErpAuto.Core/ErpAuto.Core.csproj', '../ErpAuto.Uis/ErpAuto.Uis.csproj', '../ErpAuto.Fstat/ErpAuto.Fstat.csproj']) {
      expect(agent).toContain(`<ProjectReference Include="${ref}" />`)
    }
    const tray = read('src', 'ErpAuto.Tray', 'ErpAuto.Tray.csproj')
    expect(tray).toContain('<TargetFramework>net48</TargetFramework>')
    expect(tray).toContain('<OutputType>WinExe</OutputType>')
    expect(tray).toContain('<AssemblyName>ErpAuto</AssemblyName>')
    for (const ref of [
      '../ErpAuto.Core/ErpAuto.Core.csproj',
      '../ErpAuto.Uis/ErpAuto.Uis.csproj',
      '../Precheck.Core/Precheck.Core.csproj',
      '../Precheck.Windows/Precheck.Windows.csproj',
    ]) {
      expect(tray).toContain(`<ProjectReference Include="${ref}" />`)
    }
    expect(tray).not.toContain('ErpAuto.Fstat')
    expect(read('tests', 'ErpAuto.Core.Tests', 'ErpAuto.Core.Tests.csproj')).toContain('<TargetFrameworks>net10.0;net48</TargetFrameworks>')
    const win = read('tests', 'ErpAuto.Windows.Tests', 'ErpAuto.Windows.Tests.csproj')
    expect(win).toContain('<TargetFramework>net48</TargetFramework>')
    for (const ref of [
      '../../src/ErpAuto.Core/ErpAuto.Core.csproj',
      '../../src/ErpAuto.Uis/ErpAuto.Uis.csproj',
      '../../src/ErpAuto.Fstat/ErpAuto.Fstat.csproj',
      '../../src/ErpAuto.Agent/ErpAuto.Agent.csproj',
      '../../src/ErpAuto.Tray/ErpAuto.Tray.csproj',
      '../../src/Precheck.Core/Precheck.Core.csproj',
      '../../src/Precheck.Windows/Precheck.Windows.csproj',
    ]) {
      expect(win).toContain(`<ProjectReference Include="${ref}" />`)
    }
  })

  it('AC-17001.1 트레이 Program은 ITrayView · ITrayRun 구현을 어셈블리에서 찾아 잇기만 한다', () => {
    const program = code(read('src', 'ErpAuto.Tray', 'Program.cs'))
    expect(program).toContain('TrayWiring.Create<ITrayView>')
    expect(program).toContain('TrayWiring.Create<ITrayRun>')
    expect(program).toContain('TrayWiring.Connect(')
    expect(program).toContain('[STAThread]')
    // 구현 이름을 모른다: new는 쓰지 않는다
    expect(program).not.toMatch(/\bnew\s+[A-Z]/)
    expect(program.split('\n').length).toBeLessThan(40)
  })

  it('AC-17001.2 ErpAuto 판은 ErpAuto.props 한 곳(1.1.0), 도우미 판은 그대로', () => {
    expect(read('ErpAuto.props')).toContain('<Version>1.1.0</Version>')
    for (const csproj of [
      ['src', 'ErpAuto.Core', 'ErpAuto.Core.csproj'],
      ['src', 'ErpAuto.Agent', 'ErpAuto.Agent.csproj'],
      ['src', 'ErpAuto.Tray', 'ErpAuto.Tray.csproj'],
      ['tests', 'ErpAuto.Core.Tests', 'ErpAuto.Core.Tests.csproj'],
      ['tests', 'ErpAuto.Windows.Tests', 'ErpAuto.Windows.Tests.csproj'],
    ]) {
      const text = read(...csproj)
      expect(text, csproj.join('/')).toContain('<Import Project="../../ErpAuto.props" />')
      expect(text, csproj.join('/')).not.toContain('<Version>')
    }
    const helperProps = read('Directory.Build.props')
    expect(helperProps).not.toContain('ErpAuto')
    expect(helperProps).not.toContain('<Version>1.0.0</Version>')
  })

  it('AC-17001.4 ErpAuto.Core는 윈도 API · 시간대 찾기를 쓰지 않는다(고정 UTC+9)', () => {
    for (const file of CORE_FILES) {
      const text = code(read('src', 'ErpAuto.Core', ...file.split('/')))
      expect(text, file).not.toMatch(/FindSystemTimeZoneById|DllImport|Microsoft\.Win32|System\.Windows|TimeZoneInfo\.Local|DateTime\.Now\b/)
    }
    expect(read('src', 'ErpAuto.Core', 'Contracts', 'Ymd.cs')).toContain('TimeSpan.FromHours(9)')
  })
})

describe('erp-auto TASK-1 C# 시험 (ErpAuto.Core.Tests)', () => {
  const acs: Array<[string, string]> = [
    ['AC-17001.1', '트레이가 어셈블리에서 화면 · 돌리기 구현을 하나씩 찾아 잇는다'],
    ['AC-17010.1', '둘째 트레이의 신호가 설정 창 열기로 이어진다'],
    ['AC-17001.2', 'Core 어셈블리 판이 ErpAuto.props 1.1.0'],
    ['AC-17001.4', '한국 날짜는 고정 UTC+9, 날짜 글 도움'],
    ['AC-17002.1', '설정 파일이 없으면 처음 값'],
    ['AC-17002.2', '설정 다듬기 · 모르는 칸 버림 · 깨진 파일은 settings.bad.json'],
    ['AC-17002.5', '설정 · 상태 글에 비밀번호 · 로그인 · 이름 · 경로 칸 없음'],
    ['AC-17002.6', '첫 [지금 채우기] 전에는 켜지지 않고, 켜면 autoOnSince'],
    ['AC-17003.1', '관 명령 다섯뿐 · 표 밖 명령 · 칸은 E-AUTO-PIPE-BAD · 실패 답은 번호만'],
    ['AC-17003.2', 'export 날짜가 오늘 뒤 · 62일 앞이면 E-AUTO-DATE-RANGE'],
    ['AC-17003.3', '실패 답은 번호와 읽은 보고서 2의 코드 줄(코드 · 이름 · 총투여량)뿐 (명세 고침 8)'],
    ['AC-17003.7', '요청 256KiB · 답 1MiB를 넘으면 읽지 않고 끊음'],
    ['AC-17007.1', '다음 채울 때(가짜 시계)'],
    ['AC-17007.2', '그날 것 · 전날 것, 요일은 채울 날의 요일'],
    ['AC-17007.3', '상태 줄 글'],
    ['AC-17007.4', '깸 · 시계 바뀜 뒤 지난 때는 바로 쉬는지 보기'],
    ['AC-17007.5', '회차 40분 넘으면 남은 날은 다음 회차'],
    ['AC-17008.1', '마지막 입력 2분 안이면 기다림'],
    ['AC-17008.2', '오늘은 건너뛰기 = 건너뜀으로 끝남'],
    ['AC-17008.3', '저절로 회차 엑셀 받기만 입력으로 멈춤, 일꾼 입력 1초 뺌'],
    ['AC-17008.4', '23:59 넘으면 E-AUTO-NOT-IDLE, 놓친 날로'],
    ['AC-17008.5', '잠김이면 기다리고 E-AUTO-LOCKED'],
    ['AC-17009.1', '10분 뒤 다시 · 하루 세 번 · (두 번 남음) · (한 번 남음)'],
    ['AC-17009.2', '마지막 못 함 글 · 놓친 날'],
    ['AC-17009.3', '놓친 날은 7일 안 · autoOnSince부터 · 켜진 요일 · 옛날부터'],
    ['AC-17009.4', 'ERP 채우기만 실패면 채우기만 다시(메모리에 있을 때)'],
    ['AC-17009.5', '상태 파일 칸은 정한 것뿐 · 30일 넘은 날 지움'],
    ['AC-17017.3', '기록 한 줄은 정한 14칸뿐, 자유 글 없음'],
    ['AC-17023.2', '기간 처음 값 · 62일 · 31일 · 시작 ≤ 끝 · 하루 4분 10분 단위 (TASK-14)'],
    ['AC-17023.3', '기간은 옛날 날부터 · 기간 날은 저절로 다시 하지 않음 (TASK-14)'],
    ['AC-17023.6', '기록 range:{k}/{n} · 상태 range (TASK-14)'],
  ]
  for (const [ac, title] of acs) {
    it(`${ac} ${title}`, () => {
      expectAc(ac)
    })
  }
})
