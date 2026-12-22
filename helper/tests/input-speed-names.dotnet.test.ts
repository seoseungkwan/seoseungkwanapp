// 청구메모 넣기 빠르게(specs/memo-input-speed TASK-4)의 C# 시험을 감싼다: 칸 이름 기억 · 연 뒤 메모 칸 기다림.
// 비트 화면은 가짜다. 실제로 얼마나 빨라지는지는 의원 PC에서만 안다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

let run: { code: number; output: string } = { code: -1, output: '' }

// 잠금 폴더는 이 PC의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  run = runDotnet('InputSpeedNames', { timeoutMs: 560_000 })
}, 580_000)

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function expectAc(ac: string) {
  const escaped = ac.replace(/\./g, '\\.')
  const count = (prefix: string) => (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed'), tail(run.output)).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

describe('REQ-18306 찾아 둔 칸은 다시 다 훑지 않기 (C# InputSpeedNames)', () => {
  it('AC-18306.1 새 칸과 찾는 칸에게만 이름을 묻는다', () => expectAc('AC-18306.1'))
  it('AC-18306.2 어긋나면 기억을 버리고 한 번 모두 다시 묻는다', () => expectAc('AC-18306.2'))
  it('AC-18306.3 비트가 바쁠 때의 답은 기억하지 않는다', () => expectAc('AC-18306.3'))
  it('AC-18306.4 연 뒤 메모 칸이 1초 그대로인지 본다', () => expectAc('AC-18306.4'))
  it('AC-18306.5 칸 글이 비트 DB와 다르면 기다리고, 저장된 메모가 있는데 빈칸이면 넣지 않는다', () => expectAc('AC-18306.5'))
})
