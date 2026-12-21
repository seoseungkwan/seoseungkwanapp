// spec erp-auto TASK-5: 일꾼 exe C# 시험(helper/tests/ErpAuto.Windows.Tests/Agent)을 dotnet test로 한 번 돌리고,
// AC마다 그 AC 번호(AC_17012_2 꼴)가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PROJECT = path.join('helper', 'tests', 'ErpAuto.Windows.Tests')
let run = { code: -1, output: '' }

function dotnet(): string {
  const home = path.join(os.homedir(), '.dotnet', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet')
  return existsSync(home) ? home : 'dotnet'
}

beforeAll(() => {
  const result = spawnSync(
    dotnet(),
    // 일꾼 · 운전기는 x86이라 시험 호스트도 x86으로 띄운다
    [
      'test',
      PROJECT,
      '--filter',
      'FullyQualifiedName~ErpAuto.Windows.Tests.Agent',
      '--logger',
      'console;verbosity=normal',
      '--',
      'RunConfiguration.TargetPlatform=x86',
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 560_000,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
    },
  )
  run = { code: result.status ?? -1, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
}, 580_000)

/** 시험 이름(AC_17012_2_…) 또는 표시 이름(AC-17012.2 …) */
const count = (prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} .*(\\b${ac.replace(/[-.]/g, '_')}_|\\b${ac.replace('.', '\\.')}\\b)`, 'gm')) ?? []).length

const ACS = [
  'AC-17003.3',
  'AC-17003.4',
  'AC-17003.6',
  'AC-17003.8',
  'AC-17010.3',
  // 의원 PC 12-21(TASK-15): 저장 단계 번호 · 잡힌 엑셀
  // 의원 PC 12-21 점검 2: 풍선 도움말은 창으로 치지 않음 · 날짜 넣기 셈(창 없음)
  'AC-17011.6',
  'AC-17011.7',
  'AC-17011.16',
  'AC-17011.18',
  'AC-17012.1',
  'AC-17012.2',
  'AC-17012.3',
  'AC-17012.4',
  'AC-17012.5',
  'AC-17012.6',
  // 명세 고침 8: 실패 답에도 읽은 보고서 2의 코드 줄(코드 · 이름 · 총투여량)
  'AC-17015.2',
  'AC-17019.5',
  'AC-17021.5',
  'AC-17022.3',
  'AC-17022.6',
  // TASK-21 예약환자통계 덜 받기: 있는 줄까지만 · 차트번호 없는 예약 · 진료 중에 바뀐 숫자
  'AC-17022.8',
  'AC-17022.9',
  'AC-17022.10',
  // TASK-19 같이 있으면 세지 않을 처방: 줄 누르기 · 환자 줄 표
  'AC-17024.4',
  'AC-17024.6',
  'AC-17024.7',
  'AC-17024.11',
  'AC-17024.12',
  'AC-17024.13',
]

describe('erp-auto 일꾼 exe C#', () => {
  it('dotnet test가 모두 지난다', () => {
    expect(run.code, run.output.split('\n').slice(-40).join('\n')).toBe(0)
  })
  for (const ac of ACS) {
    it(`${ac}: C# 시험이 돌았고 실패가 없다`, () => {
      expect(count('Failed', ac)).toBe(0)
      expect(count('Passed', ac)).toBeGreaterThan(0)
    })
  }
})
