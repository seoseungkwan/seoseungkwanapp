// 청구메모 넣기 빠르게(specs/memo-input-speed TASK-1)의 C# 시험을 감싼다: 검색 기다림 · 줄 고르기 · 앞 검색 다시 쓰기 · 되돌아가기.
// 비트 화면은 가짜다. 실제로 얼마나 빨라지는지는 의원 PC에서만 안다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

let run: { code: number; output: string } = { code: -1, output: '' }

// 잠금 폴더는 이 PC의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  run = runDotnet('InputSpeedFind', { timeoutMs: 560_000 })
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

describe('REQ-18301 다 찾았으면 바로 넘어가기 (C# InputSpeedFind)', () => {
  it('AC-18301.1 DB에서 센 줄 수와 제목이 같고 0.3초 그대로면 앞사람과 제목이 같아도 끝낸다', () => expectAc('AC-18301.1'))
  it('AC-18301.2 줄 수를 모르거나 다르면 지금 그대로 기다린다', () => expectAc('AC-18301.2'))
  it('AC-18301.3 빠른 길로 못 찾으면 한 번만 지금 방식으로 다시 하고 나머지도 지금 방식으로 한다', () => expectAc('AC-18301.3'))
  it('AC-18301.4 늦게 열리는 줄을 4초까지 기다리고, 되돌아가기 전에 화면이 멎었는지 본다', () => expectAc('AC-18301.4'))
  it('AC-18301.5 내원내역 기간이 시작한 때와 같을 때만 빠른 길 재료를 쓴다', () => expectAc('AC-18301.5'))
})

describe('REQ-18302 맞는 날짜 줄부터 열기 (C# InputSpeedFind)', () => {
  it('AC-18302.1 연 줄로 차례를 배워 맞는 줄을 먼저 연다', () => expectAc('AC-18302.1'))
  it('AC-18302.2 짐작이 틀리면 그 묶음에서 더 짐작하지 않고 같은 줄을 두 번 열지 않는다', () => expectAc('AC-18302.2'))
  it('AC-18302.3 수가 다르면 맨 위부터 열고, 환자와 진료일이 맞아야 연 것으로 본다', () => expectAc('AC-18302.3'))
})

describe('REQ-18303 같은 환자는 한 번만 찾기 (C# InputSpeedFind)', () => {
  it('AC-18303.2 앞에서 찾은 목록이 그대로면 다시 쓰고 연 줄의 날짜를 기억한다', () => expectAc('AC-18303.2'))
})
