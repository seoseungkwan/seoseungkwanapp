// specs/inv-bit-out TASK-1: 명령 표 revenue.days의 qty 칸 · 총투여량을 주는 도우미 판
import { describe, expect, expectTypeOf, it } from 'vitest'
import table from './commands.json'
import { QTY_HELPER } from './versions'
import type { ArgsOf } from '@/types/bridge'
import type { RevenueDayCodeRow, SavedRevenueDay } from '@/types/revenue'

describe('inv-bit-out 공통 자리', () => {
  it('AC-17701.5 revenue.days args에 빠져도 되는 참거짓 qty가 있고 from · to는 그대로다', () => {
    const args = (table.commands as Record<string, { args: Record<string, unknown> }>)['revenue.days'].args
    expect(args).toEqual({ from: { type: 'date' }, to: { type: 'date' }, qty: { type: 'bool', optional: true } })
  })

  it('AC-17701.5 총투여량을 주는 도우미 판은 0.28.0이다', () => {
    expect(QTY_HELPER).toBe('0.28.0')
  })

  it('AC-17701.5 타입: 날 단위 처방 줄은 칸 넷 또는 다섯, revenue.days args에 qty, 저장 표시에 dayQty', () => {
    expectTypeOf<readonly ['2026-12-01', 'A1', 1, 100]>().toMatchTypeOf<RevenueDayCodeRow>()
    expectTypeOf<readonly ['2026-12-01', 'A1', 1, null, 2.5]>().toMatchTypeOf<RevenueDayCodeRow>()
    expectTypeOf<{ from: string; to: string; qty: true }>().toMatchTypeOf<ArgsOf<'revenue.days'>>()
    expectTypeOf<SavedRevenueDay['dayQty']>().toEqualTypeOf<boolean | undefined>()
  })
})
