// 조용한 올리기의 도우미 셈 · 열쇠 맡기(spec quiet-upload TASK-2 · TASK-6)의 C# 시험(helper/tests/Precheck.Core.Tests/Quiet/*.test.cs)을 감싼다.
// dotnet test를 한 번 돌리고, AC마다 그 AC ID가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Quiet'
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

describe('REQ-18203 도우미가 올리기 열쇠를 맡는다 (C# Precheck.Core.Tests.Quiet)', () => {
  it('AC-18203.1 64자리 16진수만 받아 잠가 저장하고 답에는 SHA-256만 준다', () => expectAc('AC-18203.1'))
  it('AC-18203.2 state는 SHA-256만, 칸을 보내지 않으면 답이 지금과 같다', () => expectAc('AC-18203.2'))
  it('AC-18203.3 read는 조용한 올리기가 도는 동안만 열쇠를 준다', () => expectAc('AC-18203.3'))
  it('AC-18203.4 열쇠는 기록과 오류 답에 없다', () => expectAc('AC-18203.4'))
})
