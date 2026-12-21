// spec erp-auto TASK-7: 트레이 돌리기 C# 시험(helper/tests/ErpAuto.Windows.Tests/TrayRun)을 dotnet test로 한 번 돌리고,
// AC마다 그 AC 번호(AC_17010_1 꼴)가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
// ErpAuto.Windows.Tests가 아직 빌드되지 않으면(운전기 · 일꾼 프로젝트가 없을 때) 임시 폴더의 작은 시험 프로젝트로
// TrayRun 시험 파일과 트레이 프로젝트만 묶어 돌린다(저장소의 csproj는 고치지 않음). 실제 관 · 네트워크 · 브라우저는 쓰지 않는다
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const REAL = path.join(ROOT, 'helper', 'tests', 'ErpAuto.Windows.Tests', 'ErpAuto.Windows.Tests.csproj')
const NEEDS = ['ErpAuto.Fstat', 'ErpAuto.Agent'].map((p) => path.join(ROOT, 'helper', 'src', p, `${p}.csproj`))
let run = { code: -1, output: '' }

function dotnet(): string {
  const home = path.join(os.homedir(), '.dotnet', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet')
  return existsSync(home) ? home : 'dotnet'
}

function ref(project: string): string {
  return `    <ProjectReference Include="${path.join(ROOT, 'helper', 'src', project, `${project}.csproj`)}" />`
}

/** 운전기(TASK-4) 프로젝트가 아직 없으면 TrayRun 시험만 묶은 임시 프로젝트 */
function project(): string {
  if (NEEDS.every((p) => existsSync(p))) return REAL
  const dir = path.join(os.tmpdir(), 'erp-auto-tray-run-tests')
  mkdirSync(dir, { recursive: true })
  const tests = path.join(ROOT, 'helper', 'tests', 'ErpAuto.Windows.Tests', 'TrayRun')
  const csproj = path.join(dir, 'ErpAuto.Windows.Tests.csproj')
  writeFileSync(
    csproj,
    `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net48</TargetFramework>
    <IsPackable>false</IsPackable>
    <IsTestProject>true</IsTestProject>
    <LangVersion>12.0</LangVersion>
    <Nullable>enable</Nullable>
    <AssemblyName>ErpAuto.Windows.Tests</AssemblyName>
    <RootNamespace>ErpAuto.Windows.Tests</RootNamespace>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="${tests}${path.sep}**${path.sep}*.cs" />
  </ItemGroup>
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
${['ErpAuto.Core', 'ErpAuto.Uis', 'ErpAuto.Tray', 'Precheck.Core', 'Precheck.Windows'].map(ref).join('\n')}
  </ItemGroup>
</Project>
`,
  )
  return csproj
}

beforeAll(() => {
  const result = spawnSync(
    dotnet(),
    ['test', project(), '--filter', 'FullyQualifiedName~TrayRun', '--logger', 'console;verbosity=normal'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 560_000,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
    },
  )
  run = { code: result.status ?? -1, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
}, 580_000)

/** 시험 이름(AC_17010_1_…) */
const count = (prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${ac.replace(/[-.]/g, '_')}_`, 'gm')) ?? []).length

// AC-17020.5는 의원 PC에서 사람이 확인한다(시험 없음, tasks.md TASK-7 메모)
// TASK-14 기간 채우기: AC-17009.3(기간으로 못 한 날은 놓친 날 아님) · AC-17014.3(고른 날) · AC-17023.3 ~ 17023.6
// 명세 고침 8(TrayRun/ReReview · RunQueue): [멈추기]는 붙는 중에도 남김(AC-17016.2) · 예기치 않은 오류(AC-17009.6) ·
// 기간 한 날은 done일 때만 켜기 문(AC-17002.6) · 큰 답 빨리 읽기(AC-17003.7)
const ACS = [
  'AC-17003.5', 'AC-17010.1', 'AC-17010.2', 'AC-17013.5', 'AC-17013.6', 'AC-17013.8', 'AC-17015.2', 'AC-17019.3', 'AC-17020.2',
  'AC-17009.3', 'AC-17014.3', 'AC-17023.3', 'AC-17023.4', 'AC-17023.5', 'AC-17023.6',
  'AC-17016.2', 'AC-17009.6', 'AC-17002.6', 'AC-17003.7', 'AC-17009.1',
  'AC-17009.4', 'AC-17024.4', 'AC-17024.9',
]

describe('erp-auto 트레이 돌리기 C#', () => {
  it('dotnet test가 모두 지난다', () => {
    expect(run.code, run.output.split('\n').slice(-60).join('\n')).toBe(0)
  })
  for (const ac of ACS) {
    it(`${ac}: C# 시험이 돌았고 실패가 없다`, () => {
      expect(count('Failed', ac)).toBe(0)
      expect(count('Passed', ac)).toBeGreaterThan(0)
    })
  }
})
