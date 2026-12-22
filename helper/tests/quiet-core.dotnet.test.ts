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
  it('AC-18203.3 read는 조용한 올리기가 도는 동안 도우미가 켠 브라우저의 연결에만 열쇠를 준다', () => expectAc('AC-18203.3'))
  it('AC-18203.4 열쇠는 기록과 오류 답에 없다', () => expectAc('AC-18203.4'))
  it('AC-18203.6 열쇠는 맡길 때의 병원 등록에 묶인다', () => expectAc('AC-18203.6'))
  it('AC-18203.7 끝까지 했다는 알림은 조용한 연결의 것만 듣는다', () => expectAc('AC-18203.7'))
})

describe('REQ-18206 조용한 올리기를 여는 때 (C# Precheck.Core.Tests.Quiet)', () => {
  it('AC-18206.1 하루 네 때 + PC마다 0~14분, 켜진 뒤 10분, 놓친 때는 한 번으로 묶는다', () => expectAc('AC-18206.1'))
  it('AC-18206.2 끝난 때는 다시 열지 않고 못 끝낸 때는 10분 뒤부터 3번까지, 센 수가 파일에 남는다', () => expectAc('AC-18206.2'))
  it('AC-18207.7 새 판이 된 날은 켜진 지 10분이 첫 때다', () => expectAc('AC-18207.7'))
  it('AC-18208.1 오늘만 올리기는 진료 시간에 앞 일이 끝난 지 10분마다, 잇달아 못 끝내면 한 시간까지 늘린다', () => expectAc('AC-18208.1'))
  it('AC-18208.2 오늘만 올릴 때는 보고 숫자를 비트에서 읽지 않는다', () => expectAc('AC-18208.2'))
  it('AC-18206.8 비킬 때 조용한 연결의 비트 읽기를 문장 사이에서 멈추고 도는 문장은 끊는다', () => expectAc('AC-18206.8'))
})
