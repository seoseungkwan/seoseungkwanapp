import { describe, expect, it } from 'vitest'
import type { DateRange } from '@/types/dates'
import type { OnceDoctor, PickOnce, PickSet } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import { monthOnceView, type MonthOnceChoice } from './monthOnceView'
import { onceDoctorsView, otherRxOptions, type OnceDoctorCell, type OnceDoctorsView } from './onceDoctorsView'
import { pickKeyOf } from './pickSet'
import { groupKey } from './treatmentView'

// 원장님별 1회 신환 환자 화면 숫자 (rx-once-doctor REQ-2304, design.md §3 onceDoctorsView · otherRxOptions).
// 원장님 이름·처방 코드·숫자는 이 파일에서 지어낸 값이다

const TODAY = '2026-12-03'
// 최근 90일(시안과 같은 기간): 9월 4일 ~ 12월 2일
const R90: DateRange = { from: '2026-09-04', to: '2026-12-02' }
const SW = 'SW01'
const MT = 'MT30'
const XR = 'XR10'
const SET: PickSet = { key: pickKeyOf([MT, SW]), codes: [MT, SW] }
const ALL: MonthOnceChoice = { kind: 'all', set: SET }
const RX: MonthOnceChoice = { kind: 'rx', code: SW }
const KIM = '김원장'
const PARK = '박원장'
const NONE = '진료의 미지정'

type Doc = [name: string, newPatients: number, once: number]
const docs = (list: readonly Doc[]): OnceDoctor[] => list.map(([name, newPatients, once]) => ({ name, newPatients, once }))
type Line = { code: string; name?: string; newPatients: number; monthOnce?: number; doctors?: readonly Doc[] }
function day(ymd: string, lines: readonly Line[], extra: { to?: string; pick?: PickOnce } = {}): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 40, newPatients: 8, returning: 32, unknown: 0 },
    rx: lines.map(({ code, name, newPatients, monthOnce, doctors }) => ({
      code,
      name: name ?? `처방 ${code}`,
      type: '3',
      patients: newPatients + 3,
      newPatients,
      returning: 3,
      ...(monthOnce === undefined ? {} : { monthOnce }),
      ...(doctors === undefined ? {} : { onceDoctors: docs(doctors) }),
    })),
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
    ...(extra.to === undefined ? {} : { monthOnceTo: extra.to }),
    ...(extra.pick === undefined ? {} : { pickOnce: extra.pick }),
  }
}
// 고른 처방 합친 숫자: 신환·1회는 원장님 몫 합. doctors가 null이면 원장님 몫이 없는 줄(원장님 몫을 세기 전)
function pick(doctors: readonly Doc[] | null, key = SET.key, sum: Doc[] = []): PickOnce {
  const list = doctors ?? sum
  const newPatients = list.reduce((total, [, n]) => total + n, 0)
  const once = list.reduce((total, [, , a]) => total + a, 0)
  return { key, newPatients, once, ...(doctors === null ? {} : { doctors: docs(doctors) }) }
}

// 달마다 하루씩(셈 끝 날 = 그 달 말일, 12월은 이번 달이라 어제까지). 김원장·박원장 + 진료의 미지정
const SEP = day(
  '2026-09-10',
  [
    { code: SW, newPatients: 30, monthOnce: 14, doctors: [[KIM, 18, 6], [PARK, 12, 8]] },
    { code: MT, newPatients: 25, monthOnce: 6, doctors: [[KIM, 15, 4], [PARK, 10, 2]] },
  ],
  { to: '2026-09-30', pick: pick([[KIM, 30, 9], [PARK, 24, 9], [NONE, 1, 0]]) },
)
const OCT = day(
  '2026-10-15',
  [
    { code: SW, newPatients: 44, monthOnce: 19, doctors: [[KIM, 25, 8], [PARK, 19, 11]] },
    { code: MT, newPatients: 38, monthOnce: 9, doctors: [[KIM, 20, 3], [PARK, 17, 6], [NONE, 1, 0]] },
  ],
  { to: '2026-10-31', pick: pick([[KIM, 45, 11], [PARK, 33, 13], [NONE, 1, 0]]) },
)
const NOV = day(
  '2026-11-20',
  [
    { code: SW, newPatients: 42, monthOnce: 17, doctors: [[KIM, 24, 7], [PARK, 18, 10]] },
    { code: MT, newPatients: 35, monthOnce: 8, doctors: [[KIM, 20, 5], [PARK, 15, 3]] },
  ],
  { to: '2026-11-30', pick: pick([[KIM, 44, 10], [PARK, 31, 12], [NONE, 1, 0]]) },
)
const DEC = day(
  '2026-12-01',
  [
    { code: SW, newPatients: 6, monthOnce: 6, doctors: [[KIM, 4, 4], [PARK, 2, 2]] },
    { code: MT, newPatients: 4, monthOnce: 4, doctors: [[KIM, 2, 2], [PARK, 2, 2]] },
  ],
  { to: '2026-12-02', pick: pick([[KIM, 6, 5], [PARK, 4, 4]]) },
)
const DAYS = [SEP, OCT, NOV, DEC]

const cell = (newPatients: number | null, once: number | null, rate: number | null): OnceDoctorCell => ({ newPatients, once, rate })
const UNKNOWN = cell(null, null, null)

function ready(view: OnceDoctorsView) {
  if (view.kind !== 'ready') throw new Error(`ready가 아님: ${view.kind}`)
  return view
}
// 원장님 이름 → 달마다 칸
function cellsOf(view: OnceDoctorsView, name: string): OnceDoctorCell[] {
  const shown = ready(view)
  const at = shown.doctors.indexOf(name)
  if (at < 0) throw new Error(`원장님 없음: ${name}`)
  return shown.rows.map((row) => row.cells[at]!)
}
const totalOf = (view: OnceDoctorsView, name: string) => ready(view).total[ready(view).doctors.indexOf(name)]!

describe('AC-2304.1: 날 줄이 없으면 none', () => {
  it('AC-2304.1: 보는 기간에 날 줄이 없으면 { kind: "none" }이다', () => {
    expect(onceDoctorsView([], ALL, R90, TODAY, [])).toEqual({ kind: 'none' })
    expect(onceDoctorsView([day('2026-08-20', [{ code: SW, newPatients: 3, monthOnce: 1, doctors: [[KIM, 3, 1]] }], { to: '2026-08-31' })], RX, R90, TODAY, [])).toEqual({
      kind: 'none',
    })
  })

  it('AC-2304.1: 기간 끝이 오늘 뒤면 어제까지만 본다(오늘 줄만 있으면 none)', () => {
    const today = day(TODAY, [{ code: SW, newPatients: 3, monthOnce: 1, doctors: [[KIM, 3, 1]] }], { to: '2026-12-02', pick: pick([[KIM, 3, 1]]) })
    expect(onceDoctorsView([today], ALL, { from: '2026-12-01', to: '2026-12-31' }, TODAY, [])).toEqual({ kind: 'none' })
  })
})

describe('AC-2304.2: 원장님 몫을 센 날만 있으면 달마다 원장님마다 더한다', () => {
  it('AC-2304.2·AC-2304.5·AC-2304.6: 합쳐서 보기는 pickOnce.doctors 합이고, 원장님 차례는 신환 많은 차례·달 줄은 기간 안 모든 달·합계는 달 합이다', () => {
    expect(onceDoctorsView(DAYS, ALL, R90, TODAY, [])).toEqual({
      kind: 'ready',
      doctors: [KIM, PARK, NONE],
      rows: [
        { month: '2026-09', label: '9월 4일~', counting: false, cells: [cell(30, 9, 30), cell(24, 9, 37.5), cell(1, 0, 0)] },
        { month: '2026-10', label: '10월', counting: false, cells: [cell(45, 11, 24.4), cell(33, 13, 39.3), cell(1, 0, 0)] },
        { month: '2026-11', label: '11월', counting: false, cells: [cell(44, 10, 22.7), cell(31, 12, 38.7), cell(1, 0, 0)] },
        { month: '2026-12', label: '12월 ~2일', counting: true, cells: [cell(6, 5, 83.3), cell(4, 4, 100), cell(0, 0, null)] },
      ],
      total: [cell(125, 35, 28), cell(92, 38, 41.3), cell(3, 0, 0)],
      missing: false,
      old: false,
    })
  })

  it('AC-2304.2: 처방 하나 보기는 codeKey가 같은 첫 처방 줄의 onceDoctors 합이다(소문자 코드도 같다)', () => {
    for (const choice of [RX, { kind: 'rx' as const, code: 'sw01' }]) {
      const view = ready(onceDoctorsView(DAYS, choice, R90, TODAY, []))
      expect(view.doctors).toEqual([KIM, PARK])
      expect(cellsOf(view, KIM)).toEqual([cell(18, 6, 33.3), cell(25, 8, 32), cell(24, 7, 29.1), cell(4, 4, 100)])
      expect(cellsOf(view, PARK)).toEqual([cell(12, 8, 66.6), cell(19, 11, 57.8), cell(18, 10, 55.5), cell(2, 2, 100)])
      expect(view.total).toEqual([cell(71, 25, 35.2), cell(51, 31, 60.7)])
      expect(view.missing).toBe(false)
      expect(view.old).toBe(false)
    }
  })

  it('AC-2304.2: 처방 하나 보기는 고르지 않은 처방도 그 줄 onceDoctors로 나눈다', () => {
    const days = [
      day('2026-10-02', [{ code: XR, newPatients: 5, monthOnce: 2, doctors: [[PARK, 3, 1], [KIM, 2, 1]] }], { to: '2026-10-31' }),
      day('2026-11-03', [{ code: XR, newPatients: 1, monthOnce: 1, doctors: [[KIM, 1, 1]] }], { to: '2026-11-30' }),
    ]
    const view = ready(onceDoctorsView(days, { kind: 'rx', code: XR }, R90, TODAY, []))
    expect(view.doctors).toEqual([KIM, PARK]) // 신환 3명 · 3명이 같아 이름 글자 차례
    expect(cellsOf(view, KIM)).toEqual([cell(0, 0, null), cell(2, 1, 50), cell(1, 1, 100), cell(0, 0, null)])
    expect(cellsOf(view, PARK)).toEqual([cell(0, 0, null), cell(3, 1, 33.3), cell(0, 0, null), cell(0, 0, null)])
  })

  it('AC-2304.2: 그 처방(합쳐서는 고른 처방 하나라도) 신환이 0인 날은 원장님 몫·셈 끝 날이 없어도 보지 않는다', () => {
    const quiet = day('2026-10-20', [
      { code: SW, newPatients: 0 },
      { code: MT, newPatients: 0 },
      { code: XR, newPatients: 4, monthOnce: 1, doctors: [[KIM, 4, 1]] },
    ])
    for (const choice of [ALL, RX]) {
      const view = ready(onceDoctorsView([...DAYS, quiet], choice, R90, TODAY, []))
      expect(view).toEqual(onceDoctorsView(DAYS, choice, R90, TODAY, []))
    }
  })

  it('AC-2304.2: 같은 날 줄이 둘이면 뒤의 것이다', () => {
    const again = day(
      '2026-10-15',
      [
        { code: SW, newPatients: 2, monthOnce: 1, doctors: [[PARK, 2, 1]] },
        { code: MT, newPatients: 1, monthOnce: 0, doctors: [[PARK, 1, 0]] },
      ],
      { to: '2026-10-31', pick: pick([[PARK, 3, 1]]) },
    )
    const view = ready(onceDoctorsView([SEP, OCT, again, NOV, DEC], ALL, R90, TODAY, []))
    expect(cellsOf(view, KIM)[1]).toEqual(cell(0, 0, null))
    expect(cellsOf(view, PARK)[1]).toEqual(cell(3, 1, 33.3))
    expect(cellsOf(view, NONE)[1]).toEqual(cell(0, 0, null))
  })

  it('AC-2304.2: 한 날에 codeKey가 같은 처방 줄이 둘이면 첫 줄만 본다', () => {
    const twice = day(
      '2026-10-15',
      [
        { code: 'xr10', newPatients: 2, monthOnce: 1, doctors: [[KIM, 2, 1]] },
        { code: XR, newPatients: 9, monthOnce: 9, doctors: [[PARK, 9, 9]] },
      ],
      { to: '2026-10-31' },
    )
    const view = ready(onceDoctorsView([twice], { kind: 'rx', code: XR }, R90, TODAY, []))
    expect(view.doctors).toEqual([KIM])
    expect(view.total).toEqual([cell(2, 1, 50)])
  })
})

describe('AC-2304.3: 못 센 날(missing)·원장님 몫 전 날(old)이 든 달은 모든 원장님 칸이 모름', () => {
  it('AC-2304.3: 셈 끝 날(monthOnceTo)이 없는 날이 든 달은 두 보기 모두 모든 원장님 null이고 missing이다', () => {
    const noTo = day('2026-10-16', [{ code: SW, newPatients: 3, monthOnce: 1, doctors: [[KIM, 3, 1]] }], { pick: pick([[KIM, 3, 1]]) })
    for (const choice of [ALL, RX]) {
      const view = ready(onceDoctorsView([...DAYS, noTo], choice, R90, TODAY, []))
      expect(view.rows[1]!.cells.every((c) => c.newPatients === null && c.once === null && c.rate === null)).toBe(true)
      expect(view.rows[0]!.cells[0]!.newPatients).not.toBeNull()
      expect(view.missing).toBe(true)
      expect(view.old).toBe(false)
    }
  })

  it('AC-2304.3: 처방 하나 보기에서 그 줄 monthOnce가 없으면 그 달 모름 + missing이다', () => {
    const noOnce = day('2026-10-16', [{ code: SW, newPatients: 3, doctors: [[KIM, 3, 1]] }], { to: '2026-10-31' })
    const view = ready(onceDoctorsView([...DAYS, noOnce], RX, R90, TODAY, []))
    expect(cellsOf(view, KIM)[1]).toEqual(UNKNOWN)
    expect(cellsOf(view, PARK)[1]).toEqual(UNKNOWN)
    expect(view.missing).toBe(true)
    expect(view.old).toBe(false)
  })

  it('AC-2304.3: 처방 하나 보기에서 그 줄 onceDoctors가 없으면 그 달 모름 + old다', () => {
    const noDoctors = day('2026-10-16', [{ code: SW, newPatients: 3, monthOnce: 1 }], { to: '2026-10-31' })
    const view = ready(onceDoctorsView([...DAYS, noDoctors], RX, R90, TODAY, []))
    expect(cellsOf(view, KIM)[1]).toEqual(UNKNOWN)
    expect(cellsOf(view, PARK)[1]).toEqual(UNKNOWN)
    expect(cellsOf(view, KIM)[2]).toEqual(cell(24, 7, 29.1))
    expect(view.old).toBe(true)
    expect(view.missing).toBe(false)
  })

  it('AC-2304.3: 합쳐서 보기에서 pickOnce가 없거나 · 열쇠가 다르거나 · doctors가 없는 날이 든 달은 모름 + old다', () => {
    const line: Line = { code: MT, newPatients: 3, monthOnce: 1, doctors: [[KIM, 3, 1]] }
    for (const extra of [{ to: '2026-10-31' }, { to: '2026-10-31', pick: pick([[KIM, 3, 1]], pickKeyOf([SW])) }, { to: '2026-10-31', pick: pick(null, SET.key, [[KIM, 3, 1]]) }]) {
      const view = ready(onceDoctorsView([...DAYS, day('2026-10-16', [line], extra)], ALL, R90, TODAY, []))
      expect(view.rows[1]!.cells).toEqual([UNKNOWN, UNKNOWN, UNKNOWN])
      expect(view.rows[2]!.cells[0]).toEqual(cell(44, 10, 22.7))
      expect(view.old).toBe(true)
      expect(view.missing).toBe(false)
    }
  })

  it('AC-2304.3: 판 1 열쇠(코드만의 groupKey와 같은 이 기능 전 열쇠)로 저장한 날도 old다', () => {
    const before = day('2026-10-16', [{ code: MT, newPatients: 3, monthOnce: 1, doctors: [[KIM, 3, 1]] }], {
      to: '2026-10-31',
      pick: pick([[KIM, 3, 1]], groupKey(SET.codes)),
    })
    expect(ready(onceDoctorsView([...DAYS, before], ALL, R90, TODAY, [])).old).toBe(true)
  })
})

describe('AC-2304.4: 지난 달 셈 끝 날 < 말일이면 신환만 세고 1회는 모름', () => {
  it('AC-2304.4: 지난 달 monthOnceTo가 말일보다 앞이면 그 달 신환은 세고 1회는 모든 원장님 null, missing이다', () => {
    const early = day(
      '2026-11-20',
      [
        { code: SW, newPatients: 42, monthOnce: 17, doctors: [[KIM, 24, 7], [PARK, 18, 10]] },
        { code: MT, newPatients: 35, monthOnce: 8, doctors: [[KIM, 20, 5], [PARK, 15, 3]] },
      ],
      { to: '2026-11-25', pick: pick([[KIM, 44, 10], [PARK, 31, 12], [NONE, 1, 0]]) },
    )
    for (const [choice, kim, park] of [
      [ALL, 44, 31],
      [RX, 24, 18],
    ] as const) {
      const view = ready(onceDoctorsView([SEP, OCT, early, DEC], choice, R90, TODAY, []))
      expect(cellsOf(view, KIM)[2]).toEqual(cell(kim, null, null))
      expect(cellsOf(view, PARK)[2]).toEqual(cell(park, null, null))
      expect(view.missing).toBe(true)
      expect(view.old).toBe(false)
    }
  })

  it('AC-2304.4: 이번 달은 셈 끝 날과 상관없이 센 그대로이고 집계 중이다', () => {
    const view = ready(onceDoctorsView(DAYS, ALL, R90, TODAY, []))
    expect(view.rows.at(-1)!.counting).toBe(true)
    expect(view.rows.slice(0, -1).every((row) => !row.counting)).toBe(true)
    expect(cellsOf(view, KIM).at(-1)).toEqual(cell(6, 5, 83.3))
    expect(view.missing).toBe(false)
  })
})

describe('AC-2304.5: 원장님 칸 · 달 줄', () => {
  it('AC-2304.5: order에 있는 이름이 그 차례로 먼저(없는 이름은 건너뜀), 나머지는 신환 많은 차례다', () => {
    expect(ready(onceDoctorsView(DAYS, ALL, R90, TODAY, ['없는원장', PARK, NONE])).doctors).toEqual([PARK, NONE, KIM])
    expect(ready(onceDoctorsView(DAYS, ALL, R90, TODAY, [PARK])).doctors).toEqual([PARK, KIM, NONE])
  })

  it('AC-2304.5: 신환 수가 같으면 이름 글자 차례이고, 모르는 달에만 있는 원장님은 칸이 없다', () => {
    const days = [
      day('2026-10-02', [{ code: SW, newPatients: 4, monthOnce: 1, doctors: [[PARK, 2, 1], [KIM, 2, 0]] }], { to: '2026-10-31' }),
      day('2026-11-02', [{ code: SW, newPatients: 7, monthOnce: 1, doctors: [['최원장', 7, 1]] }], { to: '2026-11-30' }),
      day('2026-11-03', [{ code: SW, newPatients: 1, monthOnce: 1 }], { to: '2026-11-30' }), // 원장님 몫 전 → 11월 모름
    ]
    const view = ready(onceDoctorsView(days, RX, R90, TODAY, []))
    expect(view.doctors).toEqual([KIM, PARK])
    expect(view.old).toBe(true)
  })

  it('AC-2304.5: 아는 달 원장님이 하나도 없으면 doctors는 빈 목록이고 달 줄은 그대로 있다', () => {
    const view = ready(onceDoctorsView([day('2026-10-02', [{ code: SW, newPatients: 4, monthOnce: 1 }], { to: '2026-10-31' })], RX, R90, TODAY, []))
    expect(view.doctors).toEqual([])
    expect(view.rows.map((row) => row.cells)).toEqual([[], [], [], []])
    expect(view.total).toEqual([])
  })

  it('AC-2304.5: 날 줄이 없는 달도 0명 칸으로 있고, 달 칸 글·집계 중은 monthOnceView와 같다(두 해·일부 달)', () => {
    const span: DateRange = { from: '2025-11-15', to: '2026-02-10' }
    const today = '2026-02-20'
    const days = [
      day('2025-12-03', [{ code: SW, newPatients: 2, monthOnce: 1, doctors: [[KIM, 2, 1]] }], { to: '2025-12-31' }),
      day('2026-02-05', [{ code: SW, newPatients: 1, monthOnce: 1, doctors: [[KIM, 1, 1]] }], { to: '2026-02-19' }),
    ]
    const view = ready(onceDoctorsView(days, RX, span, today, []))
    const month = monthOnceView(days, RX, span, today)
    if (month.kind !== 'ready') throw new Error('monthOnceView ready가 아님')
    expect(view.rows.map(({ month, label, counting }) => ({ month, label, counting }))).toEqual(month.rows.map(({ month, label, counting }) => ({ month, label, counting })))
    expect(view.rows.map((row) => row.label)).toEqual(['2025년 11월 15일~', '12월', '2026년 1월', '2월 ~10일'])
    expect(cellsOf(view, KIM)).toEqual([cell(0, 0, null), cell(2, 1, 50), cell(0, 0, null), cell(1, 1, 100)])
  })
})

describe('AC-2304.6: 합계', () => {
  it('AC-2304.6: 어느 달이든 신환 null이면 합계 신환·1회·비율 null이다', () => {
    const noDoctors = day('2026-10-16', [{ code: SW, newPatients: 3, monthOnce: 1 }], { to: '2026-10-31' })
    const view = ready(onceDoctorsView([...DAYS, noDoctors], RX, R90, TODAY, []))
    expect(totalOf(view, KIM)).toEqual(UNKNOWN)
    expect(totalOf(view, PARK)).toEqual(UNKNOWN)
  })

  it('AC-2304.6: 신환이 있는 달 중 1회 null이 있으면 합계 1회·비율 null이고 신환은 합이다', () => {
    const early = day('2026-10-15', [{ code: SW, newPatients: 4, monthOnce: 1, doctors: [[KIM, 4, 1]] }], { to: '2026-10-20' })
    const ok = day('2026-11-02', [{ code: SW, newPatients: 3, monthOnce: 1, doctors: [[KIM, 1, 1], [PARK, 2, 0]] }], { to: '2026-11-30' })
    const view = ready(onceDoctorsView([early, ok], RX, R90, TODAY, []))
    expect(totalOf(view, KIM)).toEqual(cell(5, null, null))
    // 박원장은 1회를 모르는 달(10월)에 신환이 없어 합계 1회를 안다
    expect(cellsOf(view, PARK)[1]).toEqual(cell(0, null, null))
    expect(totalOf(view, PARK)).toEqual(cell(2, 0, 0))
  })

  it('AC-2304.6: 비율은 ⌊1회 × 1000 ÷ 신환⌋ ÷ 10이다(반올림하지 않는다)', () => {
    const view = ready(onceDoctorsView([day('2026-10-15', [{ code: SW, newPatients: 3, monthOnce: 2, doctors: [[KIM, 3, 2]] }], { to: '2026-10-31' })], RX, R90, TODAY, []))
    expect(totalOf(view, KIM)).toEqual(cell(3, 2, 66.6))
  })
})

describe('AC-2304.7: otherRxOptions — [다른 처방 보기] 목록', () => {
  const HP = 'HP20'
  const days = [
    day('2026-09-10', [
      { code: SW, newPatients: 30 },
      { code: XR, name: '견인치료(옛)', newPatients: 9 },
      { code: 'hp20', name: '핫팩', newPatients: 3 },
    ]),
    day('2026-10-15', [
      { code: XR, name: '견인치료', newPatients: 12 },
      { code: HP, name: '핫팩', newPatients: 2 },
      { code: 'ZZ01', name: '재진만', newPatients: 0 },
    ]),
    day('2026-11-20', [
      { code: XR, name: '견인치료', newPatients: 10 },
      { code: HP, name: ' ', newPatients: 4 },
      { code: 'AA01', name: '같은 수', newPatients: 9 },
    ]),
  ]

  it('AC-2304.7: 처방 줄 신환이 있는 처방을 codeKey로 묶어 기간 합이고, 이름은 가장 늦은 날 줄 이름(빈 글이면 코드)이며 고른 처방은 뺀다', () => {
    expect(otherRxOptions(days, R90, TODAY, [SW.toLowerCase(), MT])).toEqual([
      { code: XR, name: '견인치료', newPatients: 31 },
      { code: 'AA01', name: '같은 수', newPatients: 9 },
      { code: HP, name: HP, newPatients: 9 },
    ])
  })

  it('AC-2304.7: 차례는 신환 많은 차례 · 같으면 code 글자 차례이고, 신환 0 처방은 없다', () => {
    const list = otherRxOptions(days, R90, TODAY, [])
    expect(list.map((option) => option.code)).toEqual([XR, SW, 'AA01', HP])
    expect(list.some((option) => option.code === 'ZZ01')).toBe(false)
  })

  it('AC-2304.7: 기간 밖·오늘 이후 날은 세지 않고, 같은 날은 뒤의 줄이다', () => {
    const outside = [
      day('2026-08-31', [{ code: XR, newPatients: 50 }]),
      day(TODAY, [{ code: XR, newPatients: 50 }]),
      day('2026-10-15', [{ code: XR, name: '견인치료', newPatients: 1 }]),
      day('2026-10-15', [{ code: XR, name: '견인치료 새', newPatients: 2 }]),
    ]
    expect(otherRxOptions(outside, { from: '2026-09-01', to: '2026-12-31' }, TODAY, [])).toEqual([{ code: XR, name: '견인치료 새', newPatients: 2 }])
  })

  it('AC-2304.7: 날 줄이 없으면 빈 목록이다', () => {
    expect(otherRxOptions([], R90, TODAY, [])).toEqual([])
  })
})
