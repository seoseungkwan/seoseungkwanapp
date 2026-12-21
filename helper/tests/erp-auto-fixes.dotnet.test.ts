// spec erp-auto TASK-13: 의원 PC 첫 돌림(2026-12-19)에서 고친 것의 C# 시험(helper/tests/ErpAuto.Windows.Tests/ClinicFixes)을
// dotnet test로 한 번 돌리고, AC마다 그 AC 번호(AC_17011_14 꼴)가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
// 가짜 운전기 · 가짜 관 · 가짜 브라우저만 쓴다(실제 의사랑 · 네트워크 · 브라우저 없음)
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PROJECT = path.join(ROOT, 'helper', 'tests', 'ErpAuto.Windows.Tests', 'ErpAuto.Windows.Tests.csproj')
let run = { code: -1, output: '' }

function dotnet(): string {
  const home = path.join(os.homedir(), '.dotnet', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet')
  return existsSync(home) ? home : 'dotnet'
}

beforeAll(() => {
  const result = spawnSync(
    dotnet(),
    ['test', PROJECT, '--filter', 'FullyQualifiedName~ClinicFixes', '--logger', 'console;verbosity=normal'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 560_000,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
    },
  )
  run = { code: result.status ?? -1, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
}, 580_000)

/** 시험 이름(AC_17011_14_…) */
const count = (prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${ac.replace(/[-.]/g, '_')}_`, 'gm')) ?? []).length

const ACS = [
  'AC-17011.13', 'AC-17011.14', 'AC-17014.4', 'AC-17016.2', 'AC-17017.2',
  // 의원 PC 12-21(TASK-15): 저장 단계 번호 · 남은 엑셀 · 코드 목록 못 받음 · 기간 끝 글
  'AC-17011.16', 'AC-17012.6', 'AC-17015.2', 'AC-17015.7', 'AC-17023.3', 'AC-17023.5',
]

describe('erp-auto 의원 PC 첫 돌림 고침 C#', () => {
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
