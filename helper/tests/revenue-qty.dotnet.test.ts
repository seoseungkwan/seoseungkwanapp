// 도우미 0.28.0 날 단위 처방 줄 총투여량(spec inv-bit-out TASK-2, REQ-17701)의 C# 시험
// (helper/tests/Precheck.Core.Tests/Revenue/RevenueQty.test.cs, 판 · 명령 표 · 문장 글자는 같은 폴더의 다른 시험)을 감싼다.
// dotnet test를 한 번 돌리고(매출 시험 전부), AC마다 그 AC ID가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Revenue'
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

describe('REQ-17701 도우미가 총투여량을 준다 · 도우미 0.28.0 (spec inv-bit-out, C# Precheck.Core.Tests.Revenue)', () => {
  it('AC-17701.1 qty: true면 dayCodes 줄마다 다섯째 칸에 그날 그 코드 총투여량(소수 셋째 자리 반올림, 음수 · 10억 넘음 · null → null), 넷째 칸까지와 days · codes는 글자까지 같다', () => {
    expectAc('AC-17701.1')
  })

  it('AC-17701.2 qty가 없거나 false면 답은 지금과 똑같다(줄마다 칸 넷)', () => {
    expectAc('AC-17701.2')
  })

  it('AC-17701.3 날 단위 문장은 WHERE · 건수 · 금액 · 빠진 값 식이 그대로이고 총투여량 칸 하나(원외처방 XX는 0)만 더했으며 환자 칸을 읽지 않는다', () => {
    expectAc('AC-17701.3')
  })

  it('AC-17701.4 같은 날 같은 코드를 합치거나 _REST로 접으면 총투여량도 더한다(하나라도 null이면 null)', () => {
    expectAc('AC-17701.4')
  })
})
