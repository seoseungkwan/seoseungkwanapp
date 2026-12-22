import { describe, expect, it } from 'vitest'
import { localQty } from '@/lib/uispull/localQty'
import { localMonths, type LocalTestDays } from '@/lib/uispull/localTest'
import { itemOuts, monthRx, periodCards, periodTable } from './bitUse'
import { uisUse } from './uisUse'

// 재고 '처방으로 나간 양'을 이 PC의 의사랑 하루 처방량으로 세기(spec uis-helper AC-18115.5). 숫자는 모두 합성이다

const TODAY = '2026-12-18'
const CAME: LocalTestDays = {
  '2026-12-10': [{ chart: '1', rx: { IN03: 5 } }],
  '2026-12-11': [{ chart: '1', rx: { IN03: 2 } }, { chart: '2', rx: { IN03: 0.5, PT01: 1 } }],
  '2026-12-14': [{ chart: '3', rx: { IN03: 1 } }],
  '2026-12-17': [{ chart: '1', rx: { MT30: 1 } }],
}
const DECEMBER = { from: '2026-12-01', to: '2026-12-17', today: TODAY, came: CAME }
const ALL = { from: '2026-11-01', to: TODAY }
const item = (id: string, bitCode: string, counted: string) => ({ id, bitCode, hidden: false, lastCountedAt: `${counted}T01:00:00.000Z` })
const useOf = (over: object = {}, codes = ['in03', 'PT01', 'MT30', 'ZZ99']) => uisUse(localMonths({ ...DECEMBER, ...over }).map(localQty), ALL, codes, TODAY)
const outOf = (use: ReturnType<typeof useOf>, bitCode: string, counted: string) => itemOuts([item('i', bitCode, counted)], use).outs.get('i')

describe('AC-18115.5 하루 처방량으로 나간 양', () => {
  it('AC-18115.5: 센 다음 날부터 마지막 자료 날까지 더한다. 그 기간에 안 쓴 코드는 0이다', () => {
    const use = useOf()
    expect(itemOuts([], use).lastUp).toBe('2026-12-17')
    expect(outOf(use, ' in03 ', '2026-12-10')).toBe(3.5)
    expect(outOf(use, 'IN03', '2026-12-14')).toBe(0)
    expect(outOf(use, 'ZZ99', '2026-12-01')).toBe(0)
  })

  it('AC-18115.5: 자료 없는 날이 끼면 0이나 모자란 합이 아니라 모름(null)이다', () => {
    const use = useOf({ missing: [{ from: '2026-12-12', to: '2026-12-12' }] })
    expect(outOf(use, 'IN03', '2026-12-10')).toBeNull()
    expect(outOf(use, 'IN03', '2026-12-12')).toBe(1)
    // 자료가 시작한 날보다 앞에 센 물품
    expect(outOf(use, 'IN03', '2026-11-20')).toBeNull()
  })

  it('AC-18115.5: 센 뒤의 자료를 아직 하나도 안 불러왔으면 모름이고, 오늘 센 물품은 0이다', () => {
    const use = uisUse(localMonths({ ...DECEMBER, to: '2026-12-11' }).map(localQty), ALL, ['IN03'], TODAY)
    expect(outOf(use, 'IN03', '2026-12-14')).toBeNull()
    expect(outOf(use, 'IN03', TODAY)).toBe(0)
    expect(outOf(uisUse([], ALL, ['IN03'], TODAY), 'IN03', '2026-12-10')).toBeNull()
  })

  it('AC-18115.5: 온 달 처방량만 있으면 환자 줄의 합이 꼭 맞을 때만 날마다 나누고, 안 맞는 코드만 모름이다', () => {
    const whole = { from: '2026-11-01', to: '2026-11-30', today: TODAY, monthQty: true }
    const came: LocalTestDays = { '2026-11-03': [{ chart: '1', rx: { IN03: 2, PT01: 1 } }], '2026-11-20': [{ chart: '2', rx: { IN03: 3 } }] }
    const use = uisUse(localMonths({ ...whole, came, pulled: ['IN03'] }).map(localQty), ALL, ['IN03', 'PT01', 'ZZ99'], TODAY)
    expect(outOf(use, 'IN03', '2026-11-10')).toBe(3)
    expect(outOf(use, 'PT01', '2026-11-10')).toBeNull()
    expect(outOf(use, 'ZZ99', '2026-11-10')).toBe(0)
  })

  it('AC-18115.5: 달별 · 소모량 칸도 모르는 날이 끼면 null이고, 모르는 앞 기간과는 견주지 않는다', () => {
    const use = useOf({ missing: [{ from: '2026-12-12', to: '2026-12-12' }] })
    const linked = item('i', 'IN03', '2026-12-10')
    expect(monthRx(linked, [{ itemId: 'i', from: '2026-12-10', to: '2026-12-17', month: '2026-12' }], '2026-12', use)).toBeNull()
    expect(monthRx(linked, [{ itemId: 'i', from: '2026-12-13', to: '2026-12-17', month: '2026-12' }], '2026-12', use)).toBe(1)
    const cols = ['2026-12-11', '2026-12-12', '2026-12-14'].map((day) => ({ from: day, to: day }))
    const table = periodTable([linked], use, cols)
    expect(table.rows[0]!.values).toEqual([2.5, null, 1])
    const november = { from: '2026-11-01', to: '2026-11-30', today: TODAY, monthQty: true, came: { '2026-11-03': [{ chart: '1', rx: { PT01: 4 } }] }, pulled: ['IN03'] }
    const mixed = uisUse([...localMonths(november), ...localMonths(DECEMBER)].map(localQty), ALL, ['PT01'], TODAY)
    const week = periodTable([item('i', 'PT01', '2026-12-10')], mixed, [{ from: '2026-12-01', to: '2026-12-15' }])
    expect(week.rows[0]!.values).toEqual([1])
    expect(week.rows[0]!.prev).toBeNull()
    expect(periodCards(week).rise).toBeNull()
  })

  it('AC-18115.5: 물은 코드의 날 · 양만 화면으로 간다(차트번호 없음)', () => {
    const use = useOf({}, ['IN03'])
    expect(new Set(use.rows.map((row) => row.code))).toEqual(new Set(['IN03']))
    expect(Object.keys(use.rows[0]!).sort()).toEqual(['code', 'day', 'qty'])
  })
})
