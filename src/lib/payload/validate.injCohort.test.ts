import { describe, expect, it } from 'vitest'
import { addDays, addMonths, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { InjCell, InjCohort, InjCohortCell, InjWeekMonth, InjWeekSaveBody, InjWeekSpan } from '@/types/injWeek'
import { validateInjWeekSave } from './validate'

// ── 주차별 치료 현황 저장본의 신환 따라가기(spec treat-cohort AC-2572.1·AC-2572.2) ──
// 원장님 이름·숫자·묶음 이름은 모두 지어낸 값이다. 2026-11-01은 일요일 → 11월 주차 1~7 · 8~14 · 15~21 · 22~28 · 29~30
type Loose = Record<string, unknown>

const injCell = (n: number): InjCell => ({ days: n, fresh: 2 * n, freshInj: n, again: 3 * n, againInj: n, amount: 10_000 * n })

// 그 달 안을 일~토로 자른 주차(lib/analytics/injWeek와 같은 자름), to까지 불러옴
function injSpans(month: string, to: string): InjWeekSpan[] {
  const { from, to: last } = monthRange(month)
  const spans: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    spans.push({ from: start, to: end, loaded: compareYmd(start, to) <= 0 })
    start = addDays(end, 1)
  }
  return spans
}

// 원장님 줄 합 칸 신환 = 2 × 2 × 불러온 주차 수, 병원 합 칸 신환 = 8 × 불러온 주차 수(11월 20일까지면 12 · 24)
function injMonth(month: string, to = monthRange(month).to, names = ['가원장', '나원장']): InjWeekMonth {
  const weeks = injSpans(month, to)
  const loaded = weeks.filter((week) => week.loaded).length
  const doctors = names.map((name) => ({ name, weeks: weeks.map((week) => (week.loaded ? injCell(2) : null)), total: injCell(2 * loaded) }))
  return { month, from: `${month}-01`, to, last: monthRange(month).to, weeks, doctors, total: injCell(4 * loaded) }
}

// 칸 차례: 신환 · 다시 온 신환 · 총 내원 · 묶음 내원 · 묶음 받은 신환 · 첫날 받은 신환 · span
const KEYS = ['fresh', 'back', 'visits', 'grpVisits', 'grpFresh', 'grpFirst', 'span'] as const
const c = (fresh: number, back: number, visits: number, grpVisits: number, grpFresh: number, grpFirst: number, span: number): InjCohortCell => ({
  fresh,
  back,
  visits,
  grpVisits,
  grpFresh,
  grpFirst,
  span,
})
const sumOf = (cells: readonly InjCohortCell[]): InjCohortCell =>
  Object.fromEntries(KEYS.map((key) => [key, cells.reduce((total, cell) => total + cell[key], 0)])) as InjCohortCell

const GA = c(5, 3, 11, 6, 4, 3, 40)
const NA = c(2, 1, 4, 1, 1, 0, 10)
const ZERO = c(0, 0, 0, 0, 0, 0, 0)

// 다음 달 말일(따라가는 기간의 끝, AC-2571.4·AC-2572.2): 11월 → 12월 31일, 12월 → 다음 해 1월 31일
const nextLast = (month: string) => monthRange(addMonths(month, 1)).to

// 그 장의 신환 따라가기: 줄 칸들 + 병원 전체 = 줄 합. to = 그 장 month.to(바꾸려면 to), last = 다음 달 말일
function cohortOf(
  m: InjWeekMonth,
  rows: { name: string; cell: InjCohortCell }[] = [
    { name: '가원장', cell: GA },
    { name: '나원장', cell: NA },
  ],
  to = m.to,
): InjCohort {
  return { to, last: nextLast(m.month), doctors: rows, total: sumOf(rows.map((row) => row.cell)) }
}

// 옛 저장본(cohort 없음): 11월은 20일까지(집계 중), 앞 달 10월은 다 불러옴. 시험마다 새로 만든다
function oldBody(): InjWeekSaveBody {
  return {
    v: 1,
    group: '도수치료',
    month: injMonth('2026-11', '2026-11-20'),
    previous: injMonth('2026-10'),
    fates: [{ name: '가원장', cohort: 5, same: 3, other: 1, none: 1, waiting: 2 }],
    fees: [{ name: '가원장', inj: { n: 4, amount: 120_000 }, plain: { n: 6, amount: 90_000 } }],
  }
}

function body(): InjWeekSaveBody {
  const b = oldBody()
  return { ...b, cohort: cohortOf(b.month) }
}

// 가원장 칸만 바꾸고 병원 전체는 줄 합으로 다시 맞춘 몸(관계 하나만 어긋나게)
function withGa(cell: Loose): Loose {
  const b = body()
  const rows = [{ name: '가원장', cell: cell as InjCohortCell }, { name: '나원장', cell: NA }]
  return { ...b, cohort: { ...b.cohort!, doctors: rows, total: sumOf(rows.map((row) => row.cell)) } }
}
const atCohort = (change: Loose): Loose => {
  const b = body()
  return { ...b, cohort: { ...b.cohort!, ...change } }
}
const omit = (value: object, key: string): Loose => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key))

// 말일까지 불러온 11월 장의 몸(cohort.to를 고를 수 있음)
function fullBody(to?: string): InjWeekSaveBody {
  const b = { ...oldBody(), month: injMonth('2026-11') }
  return { ...b, cohort: cohortOf(b.month, undefined, to) }
}

describe('AC-2572.1 validateInjWeekSave: cohort는 선택 열쇠다', () => {
  it('AC-2572.1: cohort가 없는 몸(이 기능 전 저장본)은 지금처럼 받고 결과에도 cohort 열쇠가 없다', () => {
    const b = oldBody()
    const out = validateInjWeekSave(b)
    expect(out).toEqual(b)
    expect(out).not.toHaveProperty('cohort')
  })

  it('AC-2572.1: cohort가 undefined면 없는 것과 같다(JSON에 남지 않는 값 — 결과에 열쇠 없음)', () => {
    const out = validateInjWeekSave({ ...oldBody(), cohort: undefined })
    expect(out).toEqual(oldBody())
    expect(out).not.toHaveProperty('cohort')
  })

  it('AC-2572.1: 맞는 cohort가 있으면 받고 결과에 새 객체로 둔다(안쪽 줄·칸도 새것)', () => {
    const b = body()
    const out = validateInjWeekSave(b)
    expect(out).toEqual(b)
    expect(out!.cohort).toEqual(b.cohort)
    expect(out!.cohort).not.toBe(b.cohort)
    expect(out!.cohort!.doctors).not.toBe(b.cohort!.doctors)
    expect(out!.cohort!.doctors[0]).not.toBe(b.cohort!.doctors[0])
    expect(out!.cohort!.doctors[0]!.cell).not.toBe(b.cohort!.doctors[0]!.cell)
    expect(out!.cohort!.total).not.toBe(b.cohort!.total)
    expect(Object.keys(out!).sort()).toEqual(['cohort', 'fates', 'fees', 'group', 'month', 'previous', 'v'])
  })

  it('AC-2572.1: 다른 열쇠 규칙은 그대로다 — cohort가 있어도 모르는 열쇠·열쇠 모자람·v 2·틀린 장은 null', () => {
    expect(validateInjWeekSave(body())).not.toBeNull()
    expect(validateInjWeekSave({ ...body(), hospital_id: 'fake-hospital' })).toBeNull()
    expect(validateInjWeekSave({ ...body(), Cohort: body().cohort })).toBeNull()
    expect(validateInjWeekSave(omit(body(), 'fees'))).toBeNull()
    expect(validateInjWeekSave(omit(body(), 'previous'))).toBeNull()
    expect(validateInjWeekSave({ ...body(), v: 2 })).toBeNull()
    expect(validateInjWeekSave({ ...body(), month: { ...body().month, last: '2026-11-29' } })).toBeNull()
  })
})

describe('AC-2572.2 validateInjWeekSave: 맞는 cohort는 받는다', () => {
  it('AC-2572.2: last = 그 장 달의 다음 달 말일이고, 덜 불러온 달(month.to < month.last)은 to = month.to면 받는다', () => {
    const b = body()
    expect(b.cohort!.to).toBe('2026-11-20')
    expect(b.cohort!.last).toBe('2026-12-31')
    expect(validateInjWeekSave(b)).toEqual(b)
  })

  it('AC-2572.2: 말일까지 불러온 달은 month.to ≤ to ≤ last면 받는다(그 달 말일 · 다음 달 일부 · 다음 달 말일)', () => {
    for (const to of ['2026-11-30', '2026-12-01', '2026-12-15', '2026-12-31']) {
      const full = fullBody(to)
      expect(full.cohort!.to).toBe(to)
      expect(full.cohort!.last).toBe('2026-12-31')
      expect(validateInjWeekSave(full)).toEqual(full)
    }
  })

  it('AC-2572.2: 12월 장의 last는 다음 해 1월 31일이다', () => {
    const month = injMonth('2026-12')
    const dec = { ...oldBody(), month, previous: injMonth('2026-11'), cohort: cohortOf(month, undefined, '2027-01-10') }
    expect(dec.cohort.last).toBe('2027-01-31')
    expect(validateInjWeekSave(dec)).toEqual(dec)
    expect(validateInjWeekSave({ ...dec, cohort: { ...dec.cohort, to: '2027-01-31' } })).not.toBeNull()
    expect(validateInjWeekSave({ ...dec, cohort: { ...dec.cohort, last: '2026-12-31' } })).toBeNull()
    expect(validateInjWeekSave({ ...dec, cohort: { ...dec.cohort, last: '2027-12-31' } })).toBeNull()
  })

  it('AC-2572.2: 1월 장의 last는 2월 말일(윤년 2월 29일)이다', () => {
    const month = injMonth('2028-01')
    const jan = { ...oldBody(), month, previous: null, cohort: cohortOf(month, undefined, '2028-02-29') }
    expect(jan.cohort.last).toBe('2028-02-29')
    expect(validateInjWeekSave(jan)).toEqual(jan)
    expect(validateInjWeekSave({ ...jan, cohort: { ...jan.cohort, last: '2028-02-28' } })).toBeNull()
  })

  it('AC-2572.2: 신환이 없으면 doctors 빈 목록 · total 모두 0이어도 받는다', () => {
    const b = { ...body(), cohort: cohortOf(body().month, []) }
    expect(b.cohort.total).toEqual(ZERO)
    expect(validateInjWeekSave(b)).toEqual(b)
  })

  it('AC-2572.2: 그 달 원장님 일부만 있어도 받는다', () => {
    const b = { ...body(), cohort: cohortOf(body().month, [{ name: '나원장', cell: NA }]) }
    expect(validateInjWeekSave(b)).toEqual(b)
  })

  it('AC-2572.2: 관계의 경계값 — 다시 온 신환 0명(visits = fresh, span 0) · span = visits − fresh · span = 61 × back · 모든 칸이 같음', () => {
    for (const cell of [c(3, 0, 3, 0, 0, 0, 0), c(5, 3, 11, 6, 4, 3, 6), c(5, 3, 11, 6, 4, 3, 183), c(2, 1, 3, 3, 2, 2, 61), c(2, 2, 4, 4, 2, 2, 2)]) {
      const b = withGa(cell)
      expect(validateInjWeekSave(b)).toEqual(b)
    }
  })

  it('AC-2572.2: 원장님 줄 신환 = 그 달 같은 이름 원장님 합 칸 신환(12) · 병원 전체 신환 = 그 달 병원 합 신환이면 받는다', () => {
    const b = withGa(c(12, 3, 18, 6, 4, 3, 40))
    expect(validateInjWeekSave(b)).toEqual(b)
    const m = body().month
    const edge = { ...body(), month: { ...m, total: { ...m.total, fresh: 7, freshInj: 7 } } }
    expect(edge.cohort!.total.fresh).toBe(7)
    expect(validateInjWeekSave(edge)).toEqual(edge)
  })

  it('AC-2572.2: 같은 이름 원장님 줄이 둘이면(진료의 코드마다 한 줄) 두 합 칸 신환의 합까지 받는다', () => {
    const b = oldBody()
    const m = injMonth('2026-11', '2026-11-20', ['가원장', '가원장', '나원장'])
    const month = { ...m, total: { ...m.total, fresh: 40 } }
    const rows = [
      { name: '가원장', cell: c(24, 3, 30, 6, 4, 3, 40) },
      { name: '나원장', cell: NA },
    ]
    const two = { ...b, month, cohort: cohortOf(month, rows) }
    expect(validateInjWeekSave(two)).toEqual(two)
    const over = { ...b, month, cohort: cohortOf(month, [{ name: '가원장', cell: c(25, 3, 31, 6, 4, 3, 40) }, rows[1]!]) }
    expect(validateInjWeekSave(over)).toBeNull()
  })

  it('AC-2572.2: 원장님 100줄(모두 그 달 원장님)이면 받는다', () => {
    const names = Array.from({ length: 100 }, (_, i) => `원장${i}`)
    const m = injMonth('2026-11', '2026-11-20', names)
    const month = { ...m, total: { ...m.total, fresh: 200 } }
    const b = { ...oldBody(), month, fates: [], fees: null, cohort: cohortOf(month, names.map((name) => ({ name, cell: c(1, 0, 1, 1, 1, 1, 0) }))) }
    expect(validateInjWeekSave(b)).toEqual(b)
  })
})

describe('AC-2572.2 validateInjWeekSave: cohort가 하나라도 틀리면 몸 전체가 null', () => {
  const m = injMonth('2026-11', '2026-11-20')
  const breakers: [string, () => unknown][] = [
    // cohort 자체
    ['cohort가 null', () => ({ ...body(), cohort: null })],
    ['cohort가 배열', () => ({ ...body(), cohort: [body().cohort] })],
    ['cohort가 글자', () => ({ ...body(), cohort: '{}' })],
    ['cohort 열쇠가 더 있음', () => atCohort({ partial: true })],
    ...(['to', 'last', 'doctors', 'total'] as const).map((key): [string, () => unknown] => [`cohort에 ${key} 열쇠가 없음`, () => ({ ...body(), cohort: omit(body().cohort!, key) })]),
    // 날짜(그 장은 11월 20일까지 — 덜 불러온 달이면 to = month.to)
    ['to < 그 장 month.to', () => atCohort({ to: '2026-11-19' })],
    ['to = 그 달 말일(그 장은 20일까지)', () => atCohort({ to: '2026-11-30' })],
    ['to = 다음 달 날(그 장은 20일까지)', () => atCohort({ to: '2026-12-05' })],
    ['to = 다음 달 말일(그 장은 20일까지)', () => atCohort({ to: '2026-12-31' })],
    ['to가 숫자', () => atCohort({ to: 20261120 })],
    ['to가 null', () => atCohort({ to: null })],
    ['last = 그 달 말일(그 달 말일까지 규칙)', () => atCohort({ last: '2026-11-30' })],
    ['last = 다음 달 말일 − 1', () => atCohort({ last: '2026-12-30' })],
    ['last = 다다음 달 말일', () => atCohort({ last: '2027-01-31' })],
    ['last가 null', () => atCohort({ last: null })],
    ['last가 날짜 아닌 글자', () => atCohort({ last: '2026-12-32' })],
    // 날짜(말일까지 불러온 장 — month.to ≤ to ≤ last)
    ['말일까지 불러온 장에서 to < month.to', () => fullBody('2026-11-29')],
    ['말일까지 불러온 장에서 to > last', () => fullBody('2027-01-01')],
    ['말일까지 불러온 장에서 to가 없는 날', () => fullBody('2026-12-32')],
    ['말일까지 불러온 장에서 to가 날짜 모양 아님', () => fullBody('2026-12')],
    ['말일까지 불러온 장에서 last = 그 달 말일', () => ({ ...fullBody(), cohort: { ...fullBody().cohort!, last: '2026-11-30' } })],
    // 원장님 줄
    ['doctors가 null', () => atCohort({ doctors: null })],
    ['doctors가 객체', () => atCohort({ doctors: {} })],
    ['doctors 101줄', () => atCohort({ doctors: Array.from({ length: 101 }, (_, i) => ({ name: `원장${i}`, cell: ZERO })) })],
    ['원장님 줄이 null', () => atCohort({ doctors: [null] })],
    ['원장님 줄 열쇠가 더 있음', () => atCohort({ doctors: [{ name: '가원장', cell: GA, code: 'DA' }, { name: '나원장', cell: NA }] })],
    ['원장님 줄에 cell이 없음', () => atCohort({ doctors: [{ name: '가원장' }, { name: '나원장', cell: NA }] })],
    ['원장님 줄에 name이 없음', () => atCohort({ doctors: [{ cell: GA }, { name: '나원장', cell: NA }] })],
    ['원장님 이름이 숫자', () => atCohort({ doctors: [{ name: 7, cell: GA }, { name: '나원장', cell: NA }] })],
    ['원장님 이름이 겹침', () => ({ ...body(), cohort: cohortOf(m, [{ name: '나원장', cell: NA }, { name: '나원장', cell: NA }]) })],
    ['원장님 이름이 그 달 원장님에 없음', () => ({ ...body(), cohort: cohortOf(m, [{ name: '다원장', cell: NA }]) })],
    [
      '원장님 이름이 앞 달 원장님에만 있음',
      () => ({ ...body(), previous: injMonth('2026-10', '2026-10-31', ['다원장']), cohort: cohortOf(m, [{ name: '다원장', cell: NA }]) }),
    ],
    // 칸 모양(가원장 칸 · 병원 전체는 줄 합으로 다시 맞춤)
    ...KEYS.flatMap((key) =>
      (
        [
          ['-1', -1],
          ['1.5', 1.5],
          ["글자 '1'", '1'],
          ['null', null],
          ['NaN', Number.NaN],
          ['안전한 정수를 넘음', Number.MAX_SAFE_INTEGER + 1],
        ] as const
      ).map(([label, bad]): [string, () => unknown] => [`가원장 칸 ${key}가 ${label}`, () => withGa({ ...GA, [key]: bad })]),
    ),
    ...KEYS.map((key): [string, () => unknown] => [`가원장 칸에 ${key} 열쇠가 없음`, () => withGa(omit(GA, key))]),
    ['가원장 칸 열쇠가 더 있음', () => withGa({ ...GA, patient: 1 })],
    ['가원장 칸이 null', () => atCohort({ doctors: [{ name: '가원장', cell: null }, { name: '나원장', cell: NA }] })],
    // AC-2571.5 관계(가원장 칸 하나만 어긋남)
    ['back > fresh', () => withGa(c(5, 6, 11, 6, 4, 3, 40))],
    ['grpFirst > grpFresh', () => withGa(c(5, 3, 11, 6, 4, 5, 40))],
    ['grpFresh > fresh', () => withGa(c(5, 3, 11, 6, 6, 3, 40))],
    ['grpFresh > grpVisits', () => withGa(c(5, 3, 11, 3, 4, 3, 40))],
    ['grpVisits > visits', () => withGa(c(5, 3, 11, 12, 4, 3, 40))],
    ['fresh > visits', () => withGa(c(12, 3, 11, 6, 4, 3, 40))],
    ['back = 0인데 visits > fresh', () => withGa(c(5, 0, 11, 6, 4, 3, 6))],
    ['back > 0인데 visits = fresh', () => withGa(c(5, 3, 5, 5, 4, 3, 0))],
    ['span < visits − fresh', () => withGa(c(5, 3, 11, 6, 4, 3, 5))],
    ['span > 61 × back', () => withGa(c(5, 3, 11, 6, 4, 3, 184))],
    // 원장님 줄 신환 ≤ 그 달 같은 이름 원장님 합 칸 신환(12)
    ['가원장 신환 13 > 그 달 가원장 합 칸 신환 12', () => withGa(c(13, 3, 19, 6, 4, 3, 40))],
    // 병원 전체 = 줄 합
    ...KEYS.map((key): [string, () => unknown] => {
      const b = body()
      return [`병원 전체 ${key}가 줄 합 + 1`, () => atCohort({ total: { ...b.cohort!.total, [key]: b.cohort!.total[key] + 1 } })]
    }),
    ['병원 전체 열쇠가 더 있음', () => atCohort({ total: { ...body().cohort!.total, patient: 1 } })],
    ['병원 전체가 null', () => atCohort({ total: null })],
    ['신환이 없는데 병원 전체가 1', () => ({ ...body(), cohort: { ...cohortOf(m, []), total: c(1, 0, 1, 0, 0, 0, 0) } })],
    // 병원 전체 신환 ≤ 그 달 병원 합 신환
    [
      '병원 전체 신환 7 > 그 달 병원 합 신환 6',
      () => {
        const b = body()
        return { ...b, month: { ...b.month, total: { ...b.month.total, fresh: 6, freshInj: 6 } } }
      },
    ],
  ]

  it.each(breakers)('AC-2572.2: %s이면 null', (_, breakOf) => {
    expect(validateInjWeekSave(body())).not.toBeNull() // 고치기 전 몸은 통과한다
    expect(validateInjWeekSave(breakOf())).toBeNull()
  })
})

// ── 재 묶음 간격 칸 grpSpan(spec cohort-revisit AC-2582.1·AC-2582.2) ──
// grpSpan = 그 묶음 받은 날이 둘 이상인 신환마다 (마지막 묶음 날 − 처음 묶음 날) 날수의 합. cohort-revisit 전 저장본(칸 일곱)에는 없다.
// 있으면 0 이상 정수 · grpVisits − grpFresh ≤ grpSpan ≤ span · grpSpan ≤ 61 × grpFresh · 한 cohort 안 칸이 모두 있거나 모두 없음 · total = 줄 합
const KEYS8 = [...KEYS, 'grpSpan'] as const
const g = (cell: InjCohortCell, grpSpan: number): InjCohortCell => ({ ...cell, grpSpan })
const sumOf8 = (cells: readonly InjCohortCell[]): InjCohortCell => ({ ...sumOf(cells), grpSpan: cells.reduce((total, cell) => total + (cell.grpSpan ?? 0), 0) })

// 가원장: 묶음 내원 6 · 묶음 받은 신환 4 → grpSpan 2 ~ min(span 40, 61 × 4). 나원장: 묶음 날 셋인 신환 하나(첫날엔 안 받음) → grpSpan 2 ~ 10
const GA8 = g(GA, 20)
const NA8 = g(c(2, 1, 4, 3, 1, 0, 10), 5)
type Row = { name: string; cell: InjCohortCell }
const ROWS8: Row[] = [
  { name: '가원장', cell: GA8 },
  { name: '나원장', cell: NA8 },
]

// 모든 칸에 grpSpan이 있는 몸(병원 전체 = 줄 합). 11월은 20일까지(집계 중)
function body8(rows: Row[] = ROWS8): InjWeekSaveBody {
  const b = oldBody()
  return { ...b, cohort: { to: b.month.to, last: nextLast(b.month.month), doctors: rows, total: sumOf8(rows.map((row) => row.cell)) } }
}
// 가원장 칸만 바꾸고 병원 전체는 줄 합(grpSpan 포함)으로 다시 맞춘 몸
const withGa8 = (cell: Loose): Loose => body8([{ name: '가원장', cell: cell as InjCohortCell }, { name: '나원장', cell: NA8 }])
const atCohort8 = (change: Loose): Loose => {
  const b = body8()
  return { ...b, cohort: { ...b.cohort!, ...change } }
}
const cellsOf = (out: InjWeekSaveBody | null): InjCohortCell[] => [...out!.cohort!.doctors.map((row) => row.cell), out!.cohort!.total]

describe('AC-2582.1·AC-2582.2 validateInjWeekSave: 칸 일곱(옛 저장본)은 그대로 받는다', () => {
  it('AC-2582.2: 칸 일곱인 cohort(cohort-revisit 전 저장본)를 받고 결과 칸 어디에도 grpSpan 열쇠가 없다', () => {
    const b = body()
    const out = validateInjWeekSave(b)
    expect(out).toEqual(b)
    for (const cell of cellsOf(out)) {
      expect(cell).not.toHaveProperty('grpSpan')
      expect(Object.keys(cell).sort()).toEqual([...KEYS].sort())
    }
  })

  it('AC-2582.2: grpSpan이 undefined면 없는 것과 같다(JSON에 남지 않는 값 — 결과에 열쇠 없음, 1회 신환 once와 같은 규칙)', () => {
    const b = body()
    const loose = { ...b, cohort: { ...b.cohort!, doctors: [{ name: '가원장', cell: { ...GA, grpSpan: undefined } }, { name: '나원장', cell: NA }] } }
    const out = validateInjWeekSave(loose)
    expect(out).toEqual(b)
    expect(out!.cohort!.doctors[0]!.cell).not.toHaveProperty('grpSpan')
  })
})

describe('AC-2582.1·AC-2582.2 validateInjWeekSave: 칸 여덟(grpSpan 있음)은 받고 그대로 둔다', () => {
  it('AC-2582.2: 모든 칸에 grpSpan이 있으면 받고 결과 칸에 그대로 있다(새 객체)', () => {
    const b = body8()
    const out = validateInjWeekSave(b)
    expect(out).toEqual(b)
    expect(cellsOf(out).map((cell) => cell.grpSpan)).toEqual([20, 5, 25])
    for (const cell of cellsOf(out)) expect(Object.keys(cell).sort()).toEqual([...KEYS8].sort())
    expect(out!.cohort!.doctors[0]!.cell).not.toBe(b.cohort!.doctors[0]!.cell)
    expect(out!.cohort!.total).not.toBe(b.cohort!.total)
  })

  it('AC-2582.1: 신환이 없으면 doctors 빈 목록 · total 모두 0(grpSpan 0)이어도 받는다', () => {
    const b = body8([])
    expect(b.cohort!.total).toEqual({ ...ZERO, grpSpan: 0 })
    expect(validateInjWeekSave(b)).toEqual(b)
  })

  it('AC-2582.1: 그 달 원장님 일부만 있어도 받는다', () => {
    const b = body8([{ name: '나원장', cell: NA8 }])
    expect(validateInjWeekSave(b)).toEqual(b)
  })

  it('AC-2582.1: grpSpan 관계의 경계값 — grpSpan = grpVisits − grpFresh · grpSpan = span · grpSpan = 61 × grpFresh · 묶음 날 없음(0) · 모든 칸이 같음', () => {
    for (const cell of [g(GA, 2), g(GA, 40), g(c(5, 3, 11, 6, 1, 1, 183), 61), g(c(3, 0, 3, 0, 0, 0, 0), 0), g(c(2, 2, 4, 4, 2, 2, 2), 2)]) {
      const b = withGa8(cell)
      expect(validateInjWeekSave(b)).toEqual(b)
    }
  })

  it('AC-2582.1: 다른 칸 규칙(AC-2572.2)은 그대로다 — 칸 여덟이어도 span > 61 × back이면 null', () => {
    expect(validateInjWeekSave(withGa8(g(c(5, 3, 11, 6, 4, 3, 184), 20)))).toBeNull()
  })
})

describe('AC-2582.1 validateInjWeekSave: grpSpan이 하나라도 틀리면 몸 전체가 null', () => {
  const breakers: [string, () => unknown][] = [
    // 섞임: 한 cohort 안 칸이 모두 있거나 모두 없어야 한다
    ['가원장 칸만 grpSpan 없음(나원장·병원 전체는 있음)', () => body8([{ name: '가원장', cell: GA }, { name: '나원장', cell: NA8 }])],
    ['나원장 칸만 grpSpan 없음(가원장·병원 전체는 있음)', () => body8([{ name: '가원장', cell: GA8 }, { name: '나원장', cell: omit(NA8, 'grpSpan') as InjCohortCell }])],
    ['줄 칸은 모두 있고 병원 전체만 없음', () => atCohort8({ total: omit(body8().cohort!.total, 'grpSpan') })],
    ['줄 칸은 모두 없고 병원 전체만 있음', () => atCohort({ total: sumOf8([GA, NA]) })],
    ['신환이 없는데(줄 없음) 병원 전체 grpSpan이 1', () => ({ ...body8([]), cohort: { ...body8([]).cohort!, total: { ...ZERO, grpSpan: 1 } } })],
    // 관계(가원장 칸 하나만 어긋남 — 병원 전체는 줄 합이고 관계가 맞음)
    ['grpSpan < grpVisits − grpFresh', () => withGa8(g(GA, 1))],
    ['grpSpan > span', () => withGa8(g(GA, 41))],
    ['grpSpan > 61 × grpFresh', () => withGa8(g(c(5, 3, 11, 6, 1, 1, 183), 62))],
    // 병원 전체 grpSpan = 줄 합
    ['병원 전체 grpSpan이 줄 합 + 1', () => atCohort8({ total: { ...body8().cohort!.total, grpSpan: 26 } })],
    ['병원 전체 grpSpan이 줄 합 − 1', () => atCohort8({ total: { ...body8().cohort!.total, grpSpan: 24 } })],
    // 값 모양(가원장 칸 · 병원 전체 칸)
    ...(
      [
        ['-1', -1],
        ['20.5', 20.5],
        ["글자 '20'", '20'],
        ['null', null],
        ['NaN', Number.NaN],
        ['안전한 정수를 넘음', Number.MAX_SAFE_INTEGER + 1],
      ] as const
    ).flatMap(([label, bad]): [string, () => unknown][] => [
      [`가원장 칸 grpSpan이 ${label}`, () => withGa8({ ...GA8, grpSpan: bad })],
      [`병원 전체 grpSpan이 ${label}`, () => atCohort8({ total: { ...body8().cohort!.total, grpSpan: bad } })],
    ]),
    // 열쇠 모양: 일곱 정확 또는 일곱 + grpSpan
    ['가원장 칸이 여덟 + 모르는 열쇠', () => withGa8({ ...GA8, patient: 1 })],
    ['가원장 칸 grpSpan 열쇠 글자가 다름(grpspan)', () => withGa8({ ...GA, grpspan: 20 })],
    ['병원 전체 칸이 여덟 + 모르는 열쇠', () => atCohort8({ total: { ...body8().cohort!.total, patient: 1 } })],
    ...KEYS.map((key): [string, () => unknown] => [`가원장 칸이 grpSpan은 있고 ${key} 열쇠가 없음`, () => withGa8(omit(GA8, key))]),
  ]

  it.each(breakers)('AC-2582.1: %s이면 null', (_, breakOf) => {
    expect(validateInjWeekSave(body8())).not.toBeNull() // 고치기 전 몸(칸 여덟)은 통과한다
    expect(validateInjWeekSave(breakOf())).toBeNull()
  })
})

// ── 첫날 묶음 신환 칸 셋 firstBack·firstRepeat·firstGap(spec cohort-repeat AC-2592.1·AC-2592.2) ──
// 칸 열쇠 모음 = 일곱 · 일곱 + grpSpan · 일곱 + grpSpan + 셋 가운데 하나이고 한 cohort 안 칸(원장님 줄들 · total)이 모두 같은 모음이다. 셋이 있으면 0 이상 정수 ·
// firstBack ≤ grpFirst · firstBack ≤ back · firstBack ≤ firstRepeat ≤ grpVisits − grpFresh · (firstBack = 0) ⇔ (firstRepeat = 0) ·
// firstBack ≤ firstGap ≤ 61 × firstBack · firstGap ≤ grpSpan · total 셋 = 줄 합
const FIRST_KEYS = ['firstBack', 'firstRepeat', 'firstGap'] as const
const KEYS11 = [...KEYS8, ...FIRST_KEYS] as const
const f = (cell: InjCohortCell, firstBack: number, firstRepeat: number, firstGap: number): InjCohortCell => ({ ...cell, firstBack, firstRepeat, firstGap })
const sumOf11 = (cells: readonly InjCohortCell[]): InjCohortCell => {
  const sumKey = (key: (typeof FIRST_KEYS)[number]) => cells.reduce((total, cell) => total + (cell[key] ?? 0), 0)
  return { ...sumOf8(cells), firstBack: sumKey('firstBack'), firstRepeat: sumKey('firstRepeat'), firstGap: sumKey('firstGap') }
}
// 칸에서 고른 열쇠만 남김
const only = (cell: object, keys: readonly string[]): Loose => Object.fromEntries(Object.entries(cell).filter(([key]) => keys.includes(key)))

// 가원장(GA8): 첫날 묶음 신환 3 · 다시 온 신환 3 · 묶음 내원 − 묶음 받은 신환 2 · grpSpan 20 → firstBack 2 · firstRepeat 2 · firstGap 2 ~ 20
// 나원장: 신환 2 · 다시 온 1 · 내원 5 · 묶음 내원 4 · 묶음 받은 신환 1 · 첫날 받은 1 · span 10 · grpSpan 5 → firstBack 1 · firstRepeat 1 ~ 3 · firstGap 1 ~ 5
// 병원 전체 = 줄 합(firstBack 3 · firstRepeat 4 · firstGap 19 · grpSpan 25): 셋 하나를 ±1 해도 병원 전체 칸 관계는 맞아 줄 합만 어긋난다
const GA11 = f(GA8, 2, 2, 15)
const NA11 = f(g(c(2, 1, 5, 4, 1, 1, 10), 5), 1, 2, 4)
const ROWS11: Row[] = [
  { name: '가원장', cell: GA11 },
  { name: '나원장', cell: NA11 },
]

// 줄 칸들과 병원 전체를 그대로 넣은 몸. 11월은 20일까지(집계 중)
function bodyOf(rows: readonly { name: string; cell: unknown }[], total: unknown): Loose {
  const b = oldBody()
  return { ...b, cohort: { to: b.month.to, last: nextLast(b.month.month), doctors: rows, total } }
}
// 모든 칸이 열하나인 몸(병원 전체 = 줄 합)
const body11 = (rows: Row[] = ROWS11): InjWeekSaveBody => bodyOf(rows, sumOf11(rows.map((row) => row.cell))) as InjWeekSaveBody
// 가원장 칸만 바꾸고 병원 전체는 줄 합(셋 포함)으로 다시 맞춘 몸
const withGa11 = (cell: Loose): Loose => body11([{ name: '가원장', cell: cell as InjCohortCell }, { name: '나원장', cell: NA11 }])
const atCohort11 = (change: Loose): Loose => {
  const b = body11()
  return { ...b, cohort: { ...b.cohort!, ...change } }
}
// 모든 칸(줄 · 병원 전체 = 줄 합)을 같은 열쇠 모음으로 자른 몸
const allAs = (keys: readonly string[]): Loose =>
  bodyOf(
    ROWS11.map((row) => ({ name: row.name, cell: only(row.cell, keys) })),
    only(sumOf11(ROWS11.map((row) => row.cell)), keys),
  )
const TOTAL11 = sumOf11(ROWS11.map((row) => row.cell))

describe('AC-2592.1·AC-2592.2 validateInjWeekSave: 칸 열하나(셋 있음)는 받고 그대로 둔다', () => {
  it('AC-2592.2: 모든 칸에 셋이 있으면 받고 결과 칸에 열하나 그대로 있다(새 객체)', () => {
    const b = body11()
    expect(TOTAL11).toMatchObject({ grpSpan: 25, firstBack: 3, firstRepeat: 4, firstGap: 19 })
    const out = validateInjWeekSave(b)
    expect(out).toEqual(b)
    expect(cellsOf(out).map((cell) => [cell.firstBack, cell.firstRepeat, cell.firstGap])).toEqual([
      [2, 2, 15],
      [1, 2, 4],
      [3, 4, 19],
    ])
    for (const cell of cellsOf(out)) expect(Object.keys(cell).sort()).toEqual([...KEYS11].sort())
    expect(out!.cohort!.doctors[0]!.cell).not.toBe(b.cohort!.doctors[0]!.cell)
    expect(out!.cohort!.total).not.toBe(b.cohort!.total)
  })

  it('AC-2592.2: 칸 일곱 · 칸 여덟 몸도 지금처럼 받고 결과 칸에 있던 열쇠만 있다(셋 열쇠 없음)', () => {
    for (const [b, keys] of [
      [body(), KEYS],
      [body8(), KEYS8],
      [allAs(KEYS), KEYS],
      [allAs(KEYS8), KEYS8],
    ] as const) {
      const out = validateInjWeekSave(b)
      expect(out).toEqual(b)
      for (const cell of cellsOf(out)) {
        expect(Object.keys(cell).sort()).toEqual([...keys].sort())
        for (const key of FIRST_KEYS) expect(cell).not.toHaveProperty(key)
      }
    }
  })

  it('AC-2592.2: 셋이 모두 undefined면 없는 것과 같다(JSON에 남지 않는 값 — 결과에 열쇠 없음)', () => {
    const b = body8()
    const loose = { ...b, cohort: { ...b.cohort!, doctors: [{ name: '가원장', cell: { ...GA8, firstBack: undefined, firstRepeat: undefined, firstGap: undefined } }, { name: '나원장', cell: NA8 }] } }
    const out = validateInjWeekSave(loose)
    expect(out).toEqual(b)
    for (const key of FIRST_KEYS) expect(out!.cohort!.doctors[0]!.cell).not.toHaveProperty(key)
  })

  it('AC-2592.1: 신환이 없으면 doctors 빈 목록 · total 모두 0(셋도 0)이어도 받는다', () => {
    const b = body11([])
    expect(b.cohort!.total).toEqual({ ...ZERO, grpSpan: 0, firstBack: 0, firstRepeat: 0, firstGap: 0 })
    expect(validateInjWeekSave(b)).toEqual(b)
  })

  it('AC-2592.1: 그 달 원장님 일부만 있어도 받는다', () => {
    const b = body11([{ name: '나원장', cell: NA11 }])
    expect(validateInjWeekSave(b)).toEqual(b)
  })

  it('AC-2592.1 · AC-2591.2: 셋 관계의 경계값 — firstGap = firstBack · firstGap = grpSpan · 셋 0 · firstBack = grpFirst = back = firstRepeat = grpVisits − grpFresh · firstGap = 61 × firstBack · 모든 칸 0', () => {
    for (const cell of [
      f(GA8, 2, 2, 2),
      f(GA8, 2, 2, 20),
      f(GA8, 0, 0, 0),
      f(g(c(5, 3, 11, 7, 4, 3, 40), 20), 3, 3, 3),
      f(g(c(5, 3, 11, 6, 1, 1, 183), 61), 1, 5, 61),
      f(g(c(3, 0, 3, 0, 0, 0, 0), 0), 0, 0, 0),
    ]) {
      const b = withGa11(cell)
      expect(validateInjWeekSave(b)).toEqual(b)
    }
  })

  it('AC-2592.1: 다른 칸 규칙은 그대로다 — 칸 열하나여도 span > 61 × back · grpSpan > span이면 null', () => {
    expect(validateInjWeekSave(withGa11(f(g(c(5, 3, 11, 6, 4, 3, 184), 20), 2, 2, 15)))).toBeNull()
    expect(validateInjWeekSave(withGa11(f(g(GA, 41), 2, 2, 15)))).toBeNull()
  })
})

describe('AC-2592.1 validateInjWeekSave: 셋이 하나라도 틀리면 몸 전체가 null', () => {
  const rows8: Row[] = [
    { name: '가원장', cell: GA8 },
    { name: '나원장', cell: only(NA11, KEYS8) as InjCohortCell },
  ]
  const breakers: [string, () => unknown][] = [
    // 열쇠 모음: 일곱 · 일곱 + grpSpan · 일곱 + grpSpan + 셋 가운데 하나(모든 칸이 같은 모음이어도)
    ['모든 칸이 일곱 + 셋(grpSpan 없음)', () => allAs([...KEYS, ...FIRST_KEYS])],
    ['모든 칸이 일곱 + firstBack', () => allAs([...KEYS, 'firstBack'])],
    ['모든 칸이 여덟 + firstBack', () => allAs([...KEYS8, 'firstBack'])],
    ['모든 칸이 여덟 + firstRepeat', () => allAs([...KEYS8, 'firstRepeat'])],
    ['모든 칸이 여덟 + firstGap', () => allAs([...KEYS8, 'firstGap'])],
    ['모든 칸이 여덟 + firstBack · firstRepeat', () => allAs([...KEYS8, 'firstBack', 'firstRepeat'])],
    ['모든 칸이 여덟 + firstBack · firstGap', () => allAs([...KEYS8, 'firstBack', 'firstGap'])],
    ['모든 칸이 여덟 + firstRepeat · firstGap', () => allAs([...KEYS8, 'firstRepeat', 'firstGap'])],
    ['가원장 칸이 일곱 + 셋(grpSpan 없음)', () => withGa11(omit(GA11, 'grpSpan'))],
    ...FIRST_KEYS.map((key): [string, () => unknown] => [`가원장 칸에 ${key}만 없음(셋 가운데 둘)`, () => withGa11(omit(GA11, key))]),
    ...FIRST_KEYS.map((key): [string, () => unknown] => [`가원장 칸 ${key}가 undefined(셋 가운데 둘)`, () => withGa11({ ...GA11, [key]: undefined })]),
    ...KEYS.map((key): [string, () => unknown] => [`가원장 칸이 셋은 있고 ${key} 열쇠가 없음`, () => withGa11(omit(GA11, key))]),
    ['가원장 칸이 열하나 + 모르는 열쇠', () => withGa11({ ...GA11, patient: 1 })],
    ['가원장 칸 firstBack 열쇠 글자가 다름(firstback)', () => withGa11({ ...omit(GA11, 'firstBack'), firstback: 2 })],
    ['병원 전체 칸이 열하나 + 모르는 열쇠', () => atCohort11({ total: { ...TOTAL11, patient: 1 } })],
    // 섞임: 한 cohort 안 칸은 모두 같은 열쇠 모음이어야 한다
    ['가원장 칸만 셋 없음(나원장·병원 전체는 열하나)', () => body11([{ name: '가원장', cell: GA8 }, { name: '나원장', cell: NA11 }])],
    ['나원장 칸만 셋 없음(가원장·병원 전체는 열하나)', () => body11([{ name: '가원장', cell: GA11 }, { name: '나원장', cell: only(NA11, KEYS8) as InjCohortCell }])],
    ['가원장 칸만 일곱(나원장·병원 전체는 열하나)', () => body11([{ name: '가원장', cell: GA }, { name: '나원장', cell: NA11 }])],
    ['줄 칸은 모두 열하나이고 병원 전체만 여덟', () => atCohort11({ total: only(TOTAL11, KEYS8) })],
    ['줄 칸은 모두 열하나이고 병원 전체만 일곱', () => atCohort11({ total: only(TOTAL11, KEYS) })],
    ['줄 칸은 모두 여덟이고 병원 전체만 열하나(셋 0)', () => bodyOf(rows8, sumOf11(rows8.map((row) => row.cell)))],
    // 관계(가원장 칸 하나만 어긋남 — 병원 전체는 줄 합)
    ['firstBack > grpFirst', () => withGa11(f(g(c(5, 3, 11, 6, 4, 1, 40), 20), 2, 2, 10))],
    ['firstBack > back', () => withGa11(f(g(c(5, 1, 7, 6, 4, 3, 40), 20), 2, 2, 10))],
    ['firstRepeat < firstBack', () => withGa11(f(GA8, 2, 1, 10))],
    ['firstRepeat > grpVisits − grpFresh', () => withGa11(f(GA8, 2, 3, 10))],
    ['firstBack = 0인데 firstRepeat > 0', () => withGa11(f(GA8, 0, 1, 0))],
    ['firstBack > 0인데 firstRepeat = 0', () => withGa11(f(GA8, 1, 0, 5))],
    ['firstGap < firstBack', () => withGa11(f(GA8, 2, 2, 1))],
    ['firstGap > 61 × firstBack', () => withGa11(f(g(c(5, 3, 11, 6, 2, 1, 183), 100), 1, 2, 62))],
    ['firstGap > grpSpan', () => withGa11(f(GA8, 2, 2, 21))],
    // 병원 전체 셋 = 줄 합(±1 해도 병원 전체 칸 관계는 맞음)
    ...FIRST_KEYS.flatMap((key): [string, () => unknown][] => [
      [`병원 전체 ${key}가 줄 합 + 1`, () => atCohort11({ total: { ...TOTAL11, [key]: TOTAL11[key]! + 1 } })],
      [`병원 전체 ${key}가 줄 합 − 1`, () => atCohort11({ total: { ...TOTAL11, [key]: TOTAL11[key]! - 1 } })],
    ]),
    ['신환이 없는데(줄 없음) 병원 전체 셋이 1', () => bodyOf([], { ...ZERO, grpSpan: 0, firstBack: 1, firstRepeat: 1, firstGap: 1 })],
    // 값 모양(가원장 칸 · 병원 전체 칸)
    ...FIRST_KEYS.flatMap((key) =>
      (
        [
          ['-1', -1],
          ['1.5', 1.5],
          ["글자 '2'", '2'],
          ['null', null],
          ['NaN', Number.NaN],
          ['안전한 정수를 넘음', Number.MAX_SAFE_INTEGER + 1],
        ] as const
      ).flatMap(([label, bad]): [string, () => unknown][] => [
        [`가원장 칸 ${key}가 ${label}`, () => withGa11({ ...GA11, [key]: bad })],
        [`병원 전체 ${key}가 ${label}`, () => atCohort11({ total: { ...TOTAL11, [key]: bad } })],
      ]),
    ),
  ]

  it.each(breakers)('AC-2592.1 · AC-2591.2: %s이면 null', (_, breakOf) => {
    expect(validateInjWeekSave(body11())).not.toBeNull() // 고치기 전 몸(칸 열하나)은 통과한다
    expect(validateInjWeekSave(breakOf())).toBeNull()
  })
})
