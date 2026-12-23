// 번호가 짧은 환자의 줄 셈하기(specs/memo-input-speed TASK-5)의 C# 시험을 감싼다. 비트 화면은 가짜다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

let run: { code: number; output: string } = { code: -1, output: '' }

// 잠금 폴더는 이 PC의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  run = runDotnet('InputSpeedRows', { timeoutMs: 560_000 })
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

describe('REQ-18307 번호가 짧은 환자도 바로 찾기 (C# InputSpeedRows)', () => {
  it('AC-18307.1 기간의 접수 줄로 셈한 자리를 먼저 열고 차례를 배운다', () => expectAc('AC-18307.1'))
  it('AC-18307.2 줄 수가 조금 다르면 넓혀 찾고, 많이 다르거나 모르는 차례면 맨 위부터 연다', () => expectAc('AC-18307.2'))
  it('AC-18307.3 다른 환자로 확인된 줄은 다시 열지 않고, 환자와 진료일이 맞아야 연 것으로 본다', () => expectAc('AC-18307.3'))
  it('AC-18307.4 다른 환자가 섞이는 번호면 일찍 끝내기와 날짜 짐작을 쓰지 않는다', () => expectAc('AC-18307.4'))
  it('AC-18307.5 접수 줄 문장에 그날 첫 · 마지막 접수 시각만 더한다', () => expectAc('AC-18307.5'))
})
