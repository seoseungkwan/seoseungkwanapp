// spec erp-auto TASK-2: 의사랑 셈 C# 시험(helper/tests/ErpAuto.Uis.Tests)을 dotnet test로 한 번 돌리고,
// AC마다 그 AC 번호(AC_17004_1 꼴)가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다. 보기 파일은 웹 TS가 만든다
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PROJECT = path.join('helper', 'tests', 'ErpAuto.Uis.Tests')
let run = { code: -1, output: '' }

function dotnet(): string {
  const home = path.join(os.homedir(), '.dotnet', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet')
  return existsSync(home) ? home : 'dotnet'
}

beforeAll(() => {
  const result = spawnSync(dotnet(), ['test', PROJECT, '--logger', 'console;verbosity=normal'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 560_000,
    env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
  })
  run = { code: result.status ?? -1, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
}, 580_000)

/** 시험 이름(AC_17004_1_…) 또는 표시 이름(AC-17004.1 …) */
const count = (prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} .*(\\b${ac.replace(/[-.]/g, '_')}_|\\b${ac.replace('.', '\\.')}\\b)`, 'gm')) ?? []).length

const ACS = [
  'AC-17004.1',
  'AC-17004.2',
  'AC-17004.3',
  'AC-17004.4',
  'AC-17004.5',
  'AC-17004.6',
  'AC-17022.1',
  'AC-17022.4',
  'AC-17022.7',
  'AC-17022.8',
  'AC-17022.9',
  'AC-17002.3',
  'AC-17005.1',
  'AC-17005.2',
  'AC-17005.3',
  'AC-17005.4',
  'AC-17015.4',
  'AC-17015.8',
  'AC-17004.7',
  'AC-17005.6',
  'AC-17024.3',
  'AC-17024.5',
  'AC-17024.8',
  'AC-17024.9',
  'AC-17024.10',
]

describe('erp-auto 의사랑 셈 C#', () => {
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
