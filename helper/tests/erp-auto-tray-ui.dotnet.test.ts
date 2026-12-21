// spec erp-auto TASK-6(REQ-17002 · 17014 · 17015 · 17016 · 17017): 트레이 화면(설정 창 네 탭 · 코드 고르기 · 알림 넷 · 기록 탭).
// helper/tests/ErpAuto.Windows.Tests/TrayUi(C#)를 dotnet test로 한 번 돌리고, AC마다 그 AC 번호(AC_17014_1_…)가 붙은 C# 시험이
// 실제로 돌았고 하나도 실패하지 않았는지 본다.
// ErpAuto.Windows.Tests 전체는 다른 TASK 프로젝트(ErpAuto.Uis · Fstat · Agent)가 다 있어야 빌드되므로, 여기서는 임시 폴더에
// 화면 코드(helper/src/ErpAuto.Tray/Ui) + 화면 시험(TrayUi)만 묶은 시험 프로젝트를 만들어 돌린다(ErpAuto.Core만 참조)
import { spawnSync } from 'node:child_process'
import { accessSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER = path.join(ROOT, 'helper')
let run: { code: number; output: string } = { code: -1, output: '' }

function findDotnet(): string {
  const name = process.platform === 'win32' ? 'dotnet.exe' : 'dotnet'
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  dirs.push(path.join(os.homedir(), '.dotnet'))
  for (const dir of dirs) {
    const candidate = path.join(dir, name)
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {
      // 다음 자리
    }
  }
  throw new Error('E-NO-DOTNET: dotnet을 찾지 못했다')
}

function projectText(): string {
  const p = (...parts: string[]) => path.join(HELPER, ...parts)
  return `<Project Sdk="Microsoft.NET.Sdk">
  <Import Project="${p('ErpAuto.props')}" />
  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
    <IsPackable>false</IsPackable>
    <IsTestProject>true</IsTestProject>
    <LangVersion>12.0</LangVersion>
    <Nullable>enable</Nullable>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
    <AssemblyName>ErpAuto.TrayUi.Tests</AssemblyName>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.14.1" />
    <PackageReference Include="xunit" Version="2.9.3" />
    <PackageReference Include="xunit.runner.visualstudio" Version="3.1.5" PrivateAssets="all" />
    <PackageReference Include="Microsoft.NETFramework.ReferenceAssemblies" Version="1.0.3" PrivateAssets="all" />
  </ItemGroup>
  <ItemGroup>
    <Reference Include="System.Drawing" />
    <Reference Include="System.Windows.Forms" />
  </ItemGroup>
  <ItemGroup>
    <Compile Include="${p('src', 'ErpAuto.Tray', 'Ui')}\\**\\*.cs" />
    <Compile Include="${p('src', 'ErpAuto.Tray', 'Run', 'CodesFile.cs')}" />
    <Compile Include="${p('tests', 'ErpAuto.Windows.Tests', 'TrayUi')}\\**\\*.cs" />
  </ItemGroup>
  <ItemGroup>
    <ProjectReference Include="${p('src', 'ErpAuto.Core', 'ErpAuto.Core.csproj')}" />
    <ProjectReference Include="${p('src', 'ErpAuto.Uis', 'ErpAuto.Uis.csproj')}" />
  </ItemGroup>
</Project>
`
}

beforeAll(() => {
  const dir = path.join(os.tmpdir(), 'erp-auto-tray-ui-tests')
  mkdirSync(dir, { recursive: true })
  const csproj = path.join(dir, 'ErpAuto.TrayUi.Tests.csproj')
  writeFileSync(csproj, projectText(), 'utf8')
  const r = spawnSync(
    findDotnet(),
    ['test', csproj, '--filter', 'FullyQualifiedName~ErpAuto.Windows.Tests.TrayUi', '--logger', 'console;verbosity=normal'],
    { encoding: 'utf8', timeout: 560_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, DOTNET_CLI_UI_LANGUAGE: 'en' } },
  )
  run = { code: r.status ?? -1, output: `${r.stdout ?? ''}\n${r.stderr ?? ''}` }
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

describe('erp-auto TASK-6 트레이 화면 (파일 글자)', () => {
  it('AC-17014.1 화면 글은 Ui/Texts.cs 한 곳, 판 글은 1판 글', () => {
    const texts = readFileSync(path.join(HELPER, 'src', 'ErpAuto.Tray', 'Ui', 'Texts.cs'), 'utf8')
    expect(texts).toContain('새 판은 새 zip으로 깔아요')
    expect(texts).not.toContain('새 판은 저절로 바뀌어요')
  })

  it('AC-17014.6 화면은 PC 너비 900 한 가지, 화면 사진은 ERP_AUTO_SHOTS가 있을 때만', () => {
    const shots = readFileSync(path.join(HELPER, 'tests', 'ErpAuto.Windows.Tests', 'TrayUi', 'ShotTests.test.cs'), 'utf8')
    expect(shots).toContain('ERP_AUTO_SHOTS')
    expect(shots).toContain('DrawToBitmap')
  })
})

describe('erp-auto TASK-6 C# 시험 (TrayUi)', () => {
  const acs: Array<[string, string]> = [
    ['AC-17002.4', '설정 내보내기 · 가져오기(64KiB · 다듬기 · on/scheduleOwner 무시 · 저장해야 저장)'],
    ['AC-17004.7', '끊긴 코드는 고르기 창 · 코드 목록에서 한 줄 (TASK-20)'],
    ['AC-17024.1', '코드가 있는 줄 밑에 같이 있으면 세지 않을 처방 (TASK-20)'],
    ['AC-17024.2', '규칙 넣기 작은 창 · 다섯 · 20개 (TASK-20)'],
    ['AC-17024.3', '코드를 바꿔도 규칙이 남고, 뺀 코드의 규칙은 버림 (TASK-20)'],
    ['AC-17014.1', '창 제목 · 상태 줄 · 탭 넷 · 아래 줄 · 판 글'],
    ['AC-17014.2', '자동 채우기 탭 글'],
    ['AC-17014.3', '[지금 채우기]는 고른 날 하나, 도는 중이면 꺼짐'],
    ['AC-17014.4', 'ERP 연결 탭 글 · 상태'],
    ['AC-17014.5', '바꾼 것이 있으면 닫기 전에 묻기'],
    ['AC-17014.6', '창 900 너비 한 가지'],
    ['AC-17015.1', '코드 설정 탭 위 줄 · 세 묶음'],
    ['AC-17015.3', '코드 고르기 작은 창'],
    ['AC-17015.5', '칩 셋 넘으면 앞 둘 + 외 n'],
    ['AC-17015.6', '목록에 없는 코드 직접 넣기'],
    ['AC-17016.1', '알림 넷 머리 · 본문 · 단추'],
    ['AC-17016.2', '채우는 중 단계 셋 · 도움 줄 · 멈추기'],
    ['AC-17016.3', '다 채움 글'],
    ['AC-17016.4', '못 함 글'],
    ['AC-17016.5', '다 채움 10초 뒤 닫힘 · 초점 안 빼앗음'],
    ['AC-17017.1', '기록 탭 열 · 아래 글 · 최근 것이 위'],
    ['AC-17017.2', '어떻게 · 결과 · 자세히 규칙'],
    ['AC-17017.4', '90일 지난 기록 지움'],
    ['AC-17023.1', '지금 채우기 묶음 채울 날 하루 · 기간, 처음은 하루, 설정에 안 둠 (TASK-14)'],
    ['AC-17023.2', '기간 처음 값 · 어기면 빨강 글 · 단추 꺼짐 · 걸릴 때 (TASK-14)'],
    ['AC-17023.3', '기간 도는 중 지금 채우기 · 기간 채우기 시작 · 다시 받기 꺼짐 (TASK-14)'],
    ['AC-17023.4', '기간 채우는 중 알림 (TASK-14)'],
    ['AC-17023.5', '기간 끝 알림 · 못 한 날 다시 (TASK-14)'],
    ['AC-17023.6', '기록 탭 기간 줄은 날마다 한 줄 · 기간 채우기 (k/n) (TASK-14)'],
  ]
  for (const [ac, title] of acs) {
    it(`${ac} ${title}`, () => {
      expectAc(ac)
    })
  }
})
