// spec sam-check TASK-9: 도우미가 심평원 송신 프로그램 폴더에서 청구 파일을 찾고 하나를 읽는 C# 시험(Precheck.Core.Tests.Sam)을 돌린다.
// 임시 폴더의 가짜 파일만 쓴다
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import commands from '../../src/lib/bridge/commands.json'
import { runDotnet } from './runDotnet'

let run: { code: number; output: string } = { code: -1, output: '' }
beforeAll(() => {
  run = runDotnet('Precheck.Core.Tests.Sam', { timeoutMs: 280_000 })
}, 300_000)

const tail = (text: string) => text.split('\n').slice(-40).join('\n')
function passed(ac: string) {
  const count = (word: string) => (run.output.match(new RegExp(`^\\s*${word} ${ac.replace(/\./g, '\\.')}\\b`, 'gm')) ?? []).length
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed'), tail(run.output)).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

describe('REQ-13007 도우미 — 청구 파일 저절로 찾기', () => {
  it('AC-13007.1 자리마다 나눠 종류 · 달 · 명세서 수 · 만든 때', () => passed('AC-13007.1'))
  it('AC-13007.2 원본 없는 잠긴 파일', () => passed('AC-13007.2'))
  it('AC-13007.3 고른 하나만 읽기, 주소는 못 받음, 링크는 안 따라감', () => passed('AC-13007.3'))
  it('AC-13007.4 비트 · 등록 없이 답함', () => passed('AC-13007.4'))

  it('AC-13007.3 명령 표의 sam.latest 칸은 번호(pick) 하나뿐이고 환자 자료 명령이다', () => {
    expect(commands.commands['sam.latest']).toEqual({ patient: true, args: { pick: { type: 'string', min: 16, max: 16, pattern: '^[0-9a-f]{16}$', optional: true } } })
  })

  it('AC-13007.4 AC-13007.9 두 모드가 같이 쓰는 처리기 묶음에 붙고, 비트 부품을 쓰지 않는다', () => {
    const program = readFileSync('helper/src/Precheck.Helper/Program.cs', 'utf8')
    expect(program).toContain('SamCommands.Register(dispatcher, SamFolder.Roots);')
    for (const file of ['SamFolder', 'SamCommands']) {
      const code = readFileSync(`helper/src/Precheck.Core/Sam/${file}.cs`, 'utf8')
      expect(code).not.toMatch(/Precheck\.Core\.Bit|HospitalGate|BitServices|File\.(Write|Delete|Move|Copy|Create|Set|Append)|Directory\.(Delete|Move|Create)|FileAccess\.(Write|ReadWrite)/)
    }
  })
})
