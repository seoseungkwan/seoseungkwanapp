import { describe, expect, it } from 'vitest'
import type { DateRange } from '@/types/dates'
import type { PickOnce, PickSet } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import { monthOnceView, type MonthOnceChoice, type MonthOnceRow, type MonthOnceView } from './monthOnceView'
import { groupKey } from './treatmentView'

// 1회 신환 환자 화면 숫자 (rx-month-once REQ-4306, design.md §3 monthOnceView). 처방 코드·숫자는 이 파일에서 지어낸 값이다

const TODAY = '2026-12-03'
// 최근 90일(시안 4판과 같은 기간): 9월 4일 ~ 12월 2일
const R90: DateRange = { from: '2026-09-04', to: '2026-12-02' }
const SW = 'SW01'
const MT = 'MT30'
const SET: PickSet = { key: groupKey([MT, SW]), codes: [MT, SW] }
const ALL: MonthOnceChoice = { kind: 'all', set: SET }
const RX: MonthOnceChoice = { kind: 'rx', code: SW }

type Line = { code: string; newPatients: number; monthOnce?: number }
function day(ymd: string, lines: readonly Line[], extra: { to?: string; pick?: PickOnce } = {}): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 40, newPatients: 8, returning: 32, unknown: 0 },
    rx: lines.map(({ code, newPatients, monthOnce }) => ({
      code,
      name: `처방 ${code}`,
      type: '3',
      patients: newPatients + 3,
      newPatients,
      returning: 3,
      ...(monthOnce === undefined ? {} : { monthOnce }),
    })),
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
    ...(extra.to === undefined ? {} : { monthOnceTo: extra.to }),
    ...(extra.pick === undefined ? {} : { pickOnce: extra.pick }),
  }
}
const pick = (newPatients: number, once: number, key = SET.key): PickOnce => ({ key, newPatients, once })

// 달마다 하루씩(셈 끝 날 = 그 달 말일, 12월은 이번 달이라 어제까지)
const DAYS = [
  day(
    '2026-09-10',
    [
      { code: SW, newPatients: 30, monthOnce: 14 },
      { code: MT, newPatients: 25, monthOnce: 6 },
    ],
    { to: '2026-09-30', pick: pick(55, 18) },
  ),
  day(
    '2026-10-15',
    [
      { code: SW, newPatients: 44, monthOnce: 19 },
      { code: MT, newPatients: 38, monthOnce: 9 },
    ],
    { to: '2026-10-31', pick: pick(79, 24) },
  ),
  day(
    '2026-11-20',
    [
      { code: SW, newPatients: 42, monthOnce: 17 },
      { code: MT, newPatients: 35, monthOnce: 8 },
    ],
    { to: '2026-11-30', pick: pick(76, 22) },
  ),
  day(
    '2026-12-01',
    [
      { code: SW, newPatients: 6, monthOnce: 6 },
      { code: MT, newPatients: 4, monthOnce: 4 },
    ],
    { to: '2026-12-02', pick: pick(10, 9) },
  ),
]

function ready(view: MonthOnceView) {
  if (view.kind !== 'ready') throw new Error('ready가 아님')
  return view
}
const numbers = (row: MonthOnceRow) => [row.newPatients, row.once, row.rate]

describe('AC-4306.1: 보는 범위 · 달 줄 · 달 칸 글', () => {
  it('AC-4306.1: 보는 범위 안 날 줄이 하나도 없으면 none이다(고른 것과 상관없음)', () => {
    const outside = [day('2026-09-03', [{ code: SW, newPatients: 2, monthOnce: 1 }], { to: '2026-09-30', pick: pick(2, 1) })]
    expect(monthOnceView([], ALL, R90, TODAY)).toEqual({ kind: 'none' })
    expect(monthOnceView(outside, ALL, R90, TODAY)).toEqual({ kind: 'none' })
    expect(monthOnceView(outside, { kind: 'rx', code: '' }, R90, TODAY)).toEqual({ kind: 'none' })
  })

  it('AC-4306.1: 범위 첫 달 ~ 끝 달 모든 달의 줄이고, 줄 없는 달은 신환 0이다. 달 칸 글은 일부 시작 · 온 달 · 일부 끝이다', () => {
    const view = ready(monthOnceView([DAYS[1]!], ALL, R90, TODAY))
    expect(view.rows.map((row) => [row.month, row.label])).toEqual([
      ['2026-09', '9월 4일~'],
      ['2026-10', '10월'],
      ['2026-11', '11월'],
      ['2026-12', '12월 ~2일'],
    ])
    expect(numbers(view.rows[0]!)).toEqual([0, 0, null])
    expect(numbers(view.rows[1]!)).toEqual([79, 24, 30.3])
    expect(numbers(view.rows[3]!)).toEqual([0, 0, null])
  })

  it('AC-4306.1: 보는 기간 끝이 오늘 뒤면 어제까지 본다(오늘 날 줄은 세지 않음)', () => {
    const year: DateRange = { from: '2026-01-01', to: '2026-12-31' }
    const today = day('2026-12-03', [{ code: SW, newPatients: 5, monthOnce: 5 }], { to: '2026-12-02', pick: pick(5, 5) })
    const view = ready(monthOnceView([DAYS[3]!, today], RX, year, TODAY))
    expect(view.rows).toHaveLength(12)
    expect(view.rows[0]!.label).toBe('1월')
    expect(view.rows.at(-1)!.label).toBe('12월 ~2일')
    expect(numbers(view.rows.at(-1)!)).toEqual([6, 6, 100])
  })

  it('AC-4306.1: 보는 기간 끝이 오늘이면 오늘까지 본다', () => {
    const span: DateRange = { from: '2026-12-01', to: TODAY }
    const today = day(TODAY, [{ code: SW, newPatients: 5, monthOnce: 5 }], { to: '2026-12-02', pick: pick(5, 5) })
    const view = ready(monthOnceView([today], RX, span, TODAY))
    expect(view.rows.map((row) => row.label)).toEqual(['12월 ~3일'])
    expect(numbers(view.rows[0]!)).toEqual([5, 5, 100])
  })

  it('AC-4306.1: 같은 날 줄이 둘이면 뒤의 것이다', () => {
    const first = day('2026-10-15', [{ code: SW, newPatients: 9, monthOnce: 1 }], { to: '2026-10-31', pick: pick(9, 1) })
    const view = ready(monthOnceView([first, DAYS[1]!], RX, R90, TODAY))
    expect(numbers(view.rows[1]!)).toEqual([44, 19, 43.1])
  })

  it('AC-4306.1: 한 달 안 일부 기간이면 "{M}월 {a}일~{b}일"이다', () => {
    const span: DateRange = { from: '2026-11-05', to: '2026-11-20' }
    const view = ready(monthOnceView([DAYS[2]!], RX, span, TODAY))
    expect(view.rows.map((row) => row.label)).toEqual(['11월 5일~20일'])
  })

  it('AC-4306.1: 기간이 두 해에 걸치면 첫 줄과 1월 줄 앞에 "{YYYY}년 "을 붙인다', () => {
    const span: DateRange = { from: '2025-11-15', to: '2026-02-10' }
    const row = day('2026-01-08', [{ code: SW, newPatients: 3, monthOnce: 1 }], { to: '2026-01-31', pick: pick(3, 1) })
    const view = ready(monthOnceView([row], RX, span, TODAY))
    expect(view.rows.map((r) => r.label)).toEqual(['2025년 11월 15일~', '12월', '2026년 1월', '2월 ~10일'])
    const whole: DateRange = { from: '2025-12-01', to: '2026-01-31' }
    expect(ready(monthOnceView([row], RX, whole, TODAY)).rows.map((r) => r.label)).toEqual(['2025년 12월', '2026년 1월'])
  })

  it('AC-4306.1: 한 해 안이면 해를 붙이지 않는다(1월 줄도)', () => {
    const span: DateRange = { from: '2026-01-01', to: '2026-02-28' }
    const row = day('2026-01-08', [{ code: SW, newPatients: 3, monthOnce: 1 }], { to: '2026-01-31', pick: pick(3, 1) })
    expect(ready(monthOnceView([row], RX, span, TODAY)).rows.map((r) => r.label)).toEqual(['1월', '2월'])
  })
})

describe('AC-4306.2: 처방 하나', () => {
  it('AC-4306.2: 신환 = codeKey가 같은 처방 줄 newPatients 합, 1회 = monthOnce 합이다(대소문자 상관없음)', () => {
    const view = ready(monthOnceView(DAYS, { kind: 'rx', code: 'sw01' }, R90, TODAY))
    expect(view.rows.map(numbers)).toEqual([
      [30, 14, 46.6],
      [44, 19, 43.1],
      [42, 17, 40.4],
      [6, 6, 100],
    ])
    expect(view.total).toEqual({ newPatients: 122, once: 56, rate: 45.9 })
    expect(view.missing).toBe(false)
    expect(view.setChanged).toBe(false)
  })

  it('AC-4306.2: 같은 달 여러 날을 더하고, 그 처방 줄이 없거나 신환 0인 날은 넘어간다', () => {
    const days = [
      day('2026-10-02', [{ code: SW, newPatients: 3, monthOnce: 2 }], { to: '2026-10-31' }),
      day('2026-10-03', [{ code: MT, newPatients: 4, monthOnce: 4 }], { to: '2026-10-31' }),
      // 신환 0 줄은 monthOnce가 없어도 못 센 날이 아니다(셈 끝 날이 말일 앞이어도)
      day('2026-10-04', [{ code: SW, newPatients: 0 }], { to: '2026-10-05' }),
      day('2026-10-05', [{ code: SW, newPatients: 2, monthOnce: 0 }], { to: '2026-10-31' }),
    ]
    const view = ready(monthOnceView(days, RX, R90, TODAY))
    expect(numbers(view.rows[1]!)).toEqual([5, 2, 40])
    expect(view.missing).toBe(false)
  })

  it('AC-4306.2: 신환이 있는 날에 monthOnce가 없으면 그 달 1회는 모름이고 신환 수는 그대로다(못 센 날)', () => {
    const days = [DAYS[0]!, day('2026-10-15', [{ code: SW, newPatients: 7 }], { to: '2026-10-31' }), DAYS[2]!]
    const view = ready(monthOnceView(days, RX, R90, TODAY))
    expect(numbers(view.rows[1]!)).toEqual([7, null, null])
    expect(view.missing).toBe(true)
    expect(view.setChanged).toBe(false)
    expect(view.total).toEqual({ newPatients: 79, once: null, rate: null })
  })

  it('AC-4306.2: monthOnceTo가 없는 날(이 기능 전에 저장)도 지난 달이면 못 센 날이다', () => {
    const days = [day('2026-10-15', [{ code: SW, newPatients: 7, monthOnce: 3 }])]
    const view = ready(monthOnceView(days, RX, R90, TODAY))
    expect(numbers(view.rows[1]!)).toEqual([7, null, null])
    expect(view.missing).toBe(true)
  })

  it('AC-4306.2: 지난 달에서 그날 monthOnceTo가 말일보다 앞이면 그 달 1회는 모름이다', () => {
    const days = [day('2026-11-10', [{ code: SW, newPatients: 4, monthOnce: 4 }], { to: '2026-11-29' })]
    const view = ready(monthOnceView(days, RX, R90, TODAY))
    expect(numbers(view.rows[2]!)).toEqual([4, null, null])
    expect(view.missing).toBe(true)
  })

  it('AC-4306.2·AC-4306.4: 이번 달은 monthOnceTo가 말일 앞이어도 숫자이고 counting이다(이번 달만)', () => {
    const view = ready(monthOnceView(DAYS, RX, R90, TODAY))
    expect(view.rows.map((row) => row.counting)).toEqual([false, false, false, true])
    expect(numbers(view.rows[3]!)).toEqual([6, 6, 100])
    expect(view.missing).toBe(false)
  })
})

describe('AC-4306.3: 고른 처방 합쳐서', () => {
  it('AC-4306.3: 신환·1회는 그날 pickOnce(열쇠가 지금 열쇠) 합이다', () => {
    const view = ready(monthOnceView(DAYS, ALL, R90, TODAY))
    expect(view.rows.map(numbers)).toEqual([
      [55, 18, 32.7],
      [79, 24, 30.3],
      [76, 22, 28.9],
      [10, 9, 90],
    ])
    expect(view.total).toEqual({ newPatients: 220, once: 73, rate: 33.1 })
    expect(view.missing).toBe(false)
    expect(view.setChanged).toBe(false)
  })

  it('AC-4306.3: 고른 처방 줄 가운데 신환이 있는 줄이 없는 날은 넘어간다(codeKey로 견줌)', () => {
    const days = [
      day('2026-10-02', [{ code: 'sw01', newPatients: 3, monthOnce: 2 }], { to: '2026-10-31', pick: pick(3, 2) }),
      // 고르지 않은 처방만 신환 — pickOnce가 없어도 고르기 바뀜이 아니다
      day('2026-10-03', [{ code: 'XR10', newPatients: 4, monthOnce: 4 }], { to: '2026-10-31' }),
      // 고른 처방 줄이 있어도 신환 0이면 넘어간다
      day('2026-10-04', [{ code: MT, newPatients: 0 }]),
    ]
    const view = ready(monthOnceView(days, ALL, R90, TODAY))
    expect(numbers(view.rows[1]!)).toEqual([3, 2, 66.6])
    expect(view.missing).toBe(false)
    expect(view.setChanged).toBe(false)
  })

  it('AC-4306.3: monthOnceTo가 없는 날은 못 센 날이고 그 달 신환·1회 모두 모름이다(합계 신환도 모름)', () => {
    const days = [day('2026-09-10', [{ code: SW, newPatients: 30, monthOnce: 14 }], { pick: pick(30, 14) }), DAYS[1]!, DAYS[2]!]
    const view = ready(monthOnceView(days, ALL, R90, TODAY))
    expect(numbers(view.rows[0]!)).toEqual([null, null, null])
    expect(numbers(view.rows[1]!)).toEqual([79, 24, 30.3])
    expect(view.missing).toBe(true)
    expect(view.setChanged).toBe(false)
    expect(view.total).toEqual({ newPatients: null, once: null, rate: null })
  })

  it('AC-4306.3: monthOnceTo는 있는데 pickOnce가 없거나 열쇠가 다르면 고르기 바뀜이고 그 달 신환·1회 모두 모름이다', () => {
    const noPick = day('2026-09-10', [{ code: SW, newPatients: 30, monthOnce: 14 }], { to: '2026-09-30' })
    const otherKey = day('2026-10-15', [{ code: MT, newPatients: 38, monthOnce: 9 }], { to: '2026-10-31', pick: pick(38, 9, groupKey([MT])) })
    const view = ready(monthOnceView([noPick, otherKey, DAYS[2]!], ALL, R90, TODAY))
    expect(numbers(view.rows[0]!)).toEqual([null, null, null])
    expect(numbers(view.rows[1]!)).toEqual([null, null, null])
    expect(numbers(view.rows[2]!)).toEqual([76, 22, 28.9])
    expect(view.setChanged).toBe(true)
    expect(view.missing).toBe(false)
    expect(view.total).toEqual({ newPatients: null, once: null, rate: null })
  })

  it('AC-4306.3: 열쇠는 맞아도 지난 달에서 monthOnceTo가 말일 앞이면 못 센 날이고 그 달 신환도 모름이다', () => {
    const early = day('2026-11-20', [{ code: SW, newPatients: 42, monthOnce: 17 }], { to: '2026-11-25', pick: pick(42, 17) })
    const view = ready(monthOnceView([DAYS[1]!, early], ALL, R90, TODAY))
    expect(numbers(view.rows[2]!)).toEqual([null, null, null])
    expect(view.missing).toBe(true)
    expect(view.setChanged).toBe(false)
  })

  it('AC-4306.3: 이번 달은 monthOnceTo가 말일 앞이어도 센다', () => {
    const view = ready(monthOnceView([DAYS[3]!], ALL, R90, TODAY))
    expect(view.rows[3]!.counting).toBe(true)
    expect(numbers(view.rows[3]!)).toEqual([10, 9, 90])
  })

  it('AC-4306.3: 못 센 날과 고르기 바뀐 날이 함께 있으면 둘 다 참이다', () => {
    const noTo = day('2026-09-10', [{ code: SW, newPatients: 30, monthOnce: 14 }])
    const noPick = day('2026-10-15', [{ code: SW, newPatients: 44, monthOnce: 19 }], { to: '2026-10-31' })
    const view = ready(monthOnceView([noTo, noPick], ALL, R90, TODAY))
    expect(view.missing).toBe(true)
    expect(view.setChanged).toBe(true)
  })
})

describe('AC-4306.4: 비율 · 합계', () => {
  it('AC-4306.4: 비율은 소수 첫째 자리 아래를 버린다(⌊1회 × 1000 ÷ 신환⌋ ÷ 10)', () => {
    const days = [
      day('2026-09-10', [{ code: SW, newPatients: 3, monthOnce: 2 }], { to: '2026-09-30' }),
      day('2026-10-15', [{ code: SW, newPatients: 3, monthOnce: 1 }], { to: '2026-10-31' }),
      day('2026-11-20', [{ code: SW, newPatients: 7, monthOnce: 0 }], { to: '2026-11-30' }),
    ]
    const view = ready(monthOnceView(days, RX, R90, TODAY))
    expect(view.rows.slice(0, 3).map((row) => row.rate)).toEqual([66.6, 33.3, 0])
    expect(view.total).toEqual({ newPatients: 13, once: 3, rate: 23 })
  })

  it('AC-4306.4: 신환 0이면 비율은 null이고, 합계 신환 0이면 합계 비율도 null이다', () => {
    const view = ready(monthOnceView([day('2026-10-15', [{ code: MT, newPatients: 2, monthOnce: 1 }], { to: '2026-10-31' })], RX, R90, TODAY))
    expect(view.rows.map(numbers)).toEqual([
      [0, 0, null],
      [0, 0, null],
      [0, 0, null],
      [0, 0, null],
    ])
    expect(view.total).toEqual({ newPatients: 0, once: 0, rate: null })
  })

  it('AC-4306.4: 1회를 모르는 달이 있으면 합계 1회·비율은 null이고 합계 신환은 합이다(처방 하나)', () => {
    const days = [DAYS[0]!, day('2026-10-15', [{ code: SW, newPatients: 44 }], { to: '2026-10-31' })]
    const view = ready(monthOnceView(days, RX, R90, TODAY))
    expect(view.total).toEqual({ newPatients: 74, once: null, rate: null })
  })
})
