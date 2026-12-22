// 청구메모 넣기 빠르게(specs/memo-input-speed TASK-2)의 C# 시험을 감싼다: 같은 환자 이어 넣기 · 저장됐는지 보기 · 비트 DB 읽기 · 잰 숫자.
// 비트 화면은 가짜다. 실제로 얼마나 빨라지는지는 의원 PC에서만 안다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

let run: { code: number; output: string } = { code: -1, output: '' }

// 잠금 폴더는 이 PC의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  run = runDotnet('InputSpeedRun', { timeoutMs: 560_000 })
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

describe('REQ-18301 다 찾았으면 바로 넘어가기의 재료 (C# InputSpeedRun)', () => {
  it('AC-18301.1 내원내역 기간의 환자마다 진료일을 읽어 첫 사람 앞에서 화면에 준다', () => expectAc('AC-18301.1'))
  it('AC-18301.2 못 읽거나 기간이 길면 줄 수를 모르는 것으로 둔다', () => expectAc('AC-18301.2'))
  it('AC-18301.5 줄 수를 못 읽어도 묶음은 지금 방식으로 간다', () => expectAc('AC-18301.5'))
})

describe('REQ-18302 확인 창이 떠 있는 동안 늘어난 접수 (C# InputSpeedRun)', () => {
  it('AC-18302.4 그날 내원이 둘이 됐으면 열지 않고 건너뛴다', () => expectAc('AC-18302.4'))
})

describe('REQ-18303 같은 환자는 이어서 (C# InputSpeedRun)', () => {
  it('AC-18303.1 쓰다 멈춘 사람이 먼저이고 나머지는 같은 차트번호끼리 잇는다', () => expectAc('AC-18303.1'))
  it('AC-18303.3 같은 환자의 잇단 실패는 한 번만 센다', () => expectAc('AC-18303.3'))
})

describe('REQ-18304 저장됐으면 바로 다음 사람으로 (C# InputSpeedRun)', () => {
  it('AC-18304.1 DB와 화면 칸이 넣은 글과 같으면 0.7초를 다 쉬지 않는다', () => expectAc('AC-18304.1'))
  it('AC-18304.2 읽기가 실패하거나 0.3초를 두 번 잇달아 넘으면 그 묶음에서는 지금처럼 쉰다', () => expectAc('AC-18304.2'))
  it('AC-18304.3 내원번호 하나로 찾는 SELECT 하나이고 볼 때마다 닫는다', () => expectAc('AC-18304.3'))
  it('AC-18304.4 일찍 넘어갔는데 칸 글이 다르면 0.7초를 채우고 한 번 더 읽는다', () => expectAc('AC-18304.4'))
})

describe('REQ-18305 잰 숫자 남기기 (C# InputSpeedRun)', () => {
  it('AC-18305.1 정해 둔 이름의 숫자만 묶음마다 한 줄 남긴다', () => expectAc('AC-18305.1'))
})
