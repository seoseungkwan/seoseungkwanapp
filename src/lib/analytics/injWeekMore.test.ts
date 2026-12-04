import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
import type { InjCohort, InjCohortCell } from '@/types/injWeek'
import { NO_DOCTOR } from './doctorStats'
import { injWeekMonth } from './injWeek'
import { injWeekMore, type InjMoreInput } from './injWeekMore'

// 환자 번호·날짜·진료의 코드·이름·처방 코드·금액은 모두 지어낸 값이다. p = 메모리 환자 번호(차트번호 없으면 -1).
// 2장(원장님 비교)의 신환 행방(AC-8401.9)·주사한 날 진료비(AC-8401.10)를 센다
const MONTH = '2026-11'
const FULL = { from: '2026-10-01', to: '2026-12-31' }
const DOCTORS = new Map<string, string | null>([
  ['DA', '가원장'],
  ['DB', '나원장'],
  ['DC', null], // 이름표 없음 → 코드가 이름 자리에
  ['DD', '가원장'], // 코드는 다르고 이름이 같음 → 가원장 한 줄
])
const INJ: RxGroupDef = { id: 'g-inj', codes: ['inj1', 'INJ2'], out: ['XOUT'] }

// [환자, 날, 진료의(undefined = 접수 줄 없음), ...그날 처방]
type Seen = [number, string, string | null | undefined, ...string[]]
function clinic(seen: Seen[]): Pick<InjMoreInput, 'visits' | 'rows'> {
  const visits: InjMoreInput['visits'][number][] = []
  const rows: InjMoreInput['rows'][number][] = []
  for (const [p, d, doc, ...codes] of seen) {
    if (doc !== undefined) visits.push({ p, d, doc })
    rows.push(...codes.map((rxCode) => ({ patient: p, date: d, rxCode })))
  }
  return { visits, rows }
}

const fresh = (patient: number, date: string, firstVisit = true) => ({ patient, date, firstVisit })
const pay = (p: number, d: string, amount: number) => ({ p, d, amount })
const fate = (name: string, over: Partial<{ cohort: number; same: number; other: number; none: number; waiting: number }>) => ({
  name,
  cohort: 0,
  same: 0,
  other: 0,
  none: 0,
  waiting: 0,
  ...over,
})
const fee = (name: string, inj: [number, number], plain: [number, number]) => ({
  name,
  inj: { n: inj[0], amount: inj[1] },
  plain: { n: plain[0], amount: plain[1] },
})

function input(over: Partial<InjMoreInput>): InjMoreInput {
  return { range: FULL, month: MONTH, rows: [], visits: [], days: [], doctors: DOCTORS, group: INJ, pays: null, order: [], ...over }
}

// 같은 입력으로 1장 셈(injWeekMonth)을 부른 원장님 줄 차례와 신환 수
function monthOf({ range, month, rows, visits, days, doctors, group }: InjMoreInput) {
  return injWeekMonth({ range, month, rows, visits, days, doctors, group, doctorDays: [] })
}

describe('AC-8401.9 신환 행방: 신환 날마다 30일 안 다시 온 원장님', () => {
  // 불러온 범위 끝 = 12/15 → 11/15 신환까지 cohort, 11/16 신환부터 waiting
  const RANGE = { from: '2026-10-01', to: '2026-12-15' }
  const CASE = input({
    range: RANGE,
    ...clinic([
      [7301, '2026-11-03', 'DA', 'INJ1'],
      [7301, '2026-11-03', 'DA'], // 같은 날 두 번째 접수 → 신환 날 하나
      [7301, '2026-11-10', 'DA'], // 7일 뒤 같은 원장님 → same
      [7302, '2026-11-03', 'DA'],
      [7302, '2026-11-20', 'DB'], // 17일 뒤 다른 원장님 → other
      [7303, '2026-11-04', 'DA'],
      [7303, '2026-12-05', 'DA'], // 31일 뒤 → none
      [7304, '2026-11-05', 'DB'],
      [7304, '2026-12-05', 'DB'], // 꼭 30일 뒤(다음 달) → same
      [7305, '2026-11-06', 'DA'],
      [7305, '2026-11-08', 'DB'], // 처음 다시 온 날만 본다 → other
      [7305, '2026-11-09', 'DA'],
      [7306, '2026-11-07', 'DB'], // 다시 안 옴 → none
      [7307, '2026-11-16', 'DB'],
      [7307, '2026-11-18', 'DB'], // 11/16 + 30일 > 12/15 → 다시 왔어도 waiting
      [7308, '2026-11-15', 'DA'], // 11/15 + 30일 = 12/15(끝 날) → cohort, none
      [7309, '2026-11-10', 'DA'], // 재진 → 안 셈
      [7310, '2026-10-25', 'DB'],
      [7310, '2026-11-02', 'DB'], // 앞 달 신환 → 이 달 행방에 안 셈
      [-1, '2026-11-05', 'DB'], // 차트번호 없는 줄은 어디에도 안 쓴다
    ]),
    days: [
      fresh(7301, '2026-11-03'),
      fresh(7301, '2026-11-03'),
      fresh(7302, '2026-11-03'),
      fresh(7303, '2026-11-04'),
      fresh(7304, '2026-11-05'),
      fresh(7305, '2026-11-06'),
      fresh(7306, '2026-11-07'),
      fresh(7307, '2026-11-16'),
      fresh(7308, '2026-11-15'),
      fresh(7309, '2026-11-10', false),
      fresh(7310, '2026-10-25'),
      fresh(-1, '2026-11-05'),
    ],
  })

  it('AC-8401.9: d + 30일 ≤ 끝 날이면 cohort — 다음 첫 환자·날(불러온 범위 전체)이 30일 안이면 같은 원장님 same·다른 원장님 other, 없으면 none, 아니면 waiting', () => {
    const month = monthOf(CASE)
    const order = month.doctors.map((doctor) => doctor.name)
    expect(order).toEqual(['가원장', '나원장'])
    const { fates } = injWeekMore({ ...CASE, order })
    expect(fates).toEqual([
      fate('가원장', { cohort: 5, same: 1, other: 2, none: 2 }),
      fate('나원장', { cohort: 2, same: 1, none: 1, waiting: 1 }),
    ])
  })

  it('AC-8401.9: cohort = same + other + none, cohort + waiting = 그 원장님 달 합 신환(1장 숫자와 맞음)', () => {
    const month = monthOf(CASE)
    const { fates } = injWeekMore({ ...CASE, order: month.doctors.map((doctor) => doctor.name) })
    for (const row of fates) {
      expect(row.cohort).toBe(row.same + row.other + row.none)
      expect(row.cohort + row.waiting).toBe(month.doctors.find((doctor) => doctor.name === row.name)!.total.fresh)
    }
  })

  it('AC-8401.9: 줄은 장의 원장님 차례이고 신환이 하나라도 있는 원장님만 — 같은 이름은 한 줄(첫 차례), 진료의 미지정끼리·이름표 없는 코드끼리 같은 원장님', () => {
    const view = injWeekMore(
      input({
        ...clinic([
          [7401, '2026-11-03', 'DA'],
          [7401, '2026-11-05', 'DD'], // 코드는 달라도 같은 이름 → same
          [7402, '2026-11-03', 'DD'],
          [7402, '2026-11-04', 'DB'], // other
          [7403, '2026-11-04', undefined, 'MAN1'],
          [7403, '2026-11-06', undefined, 'MAN1'], // 진료의 미지정 → 진료의 미지정 = same
          [7404, '2026-11-04', undefined, 'MAN1'],
          [7404, '2026-11-07', 'DA'], // 진료의 미지정 → 가원장 = other
          [7405, '2026-11-05', 'DC'],
          [7405, '2026-11-08', 'DC'], // 이름표 없는 코드 → 같은 코드 = same
          [7406, '2026-11-09', 'DB'], // 나원장은 재진뿐 → 줄 없음
        ]),
        days: [
          fresh(7401, '2026-11-03'),
          fresh(7402, '2026-11-03'),
          fresh(7403, '2026-11-04'),
          fresh(7404, '2026-11-04'),
          fresh(7405, '2026-11-05'),
        ],
        order: ['나원장', '가원장', 'DC', '가원장', NO_DOCTOR],
      }),
    )
    expect(view.fates).toEqual([
      fate('가원장', { cohort: 2, same: 1, other: 1 }),
      fate('DC', { cohort: 1, same: 1 }),
      fate(NO_DOCTOR, { cohort: 2, same: 1, other: 1 }),
    ])
  })

  it('AC-8401.9: 그 달 ∩ 불러온 범위의 신환만 센다(범위 앞 신환 없음), 다시 온 날은 다음 달이어도 된다. 신환이 없으면 빈 줄', () => {
    const clipped = input({
      range: { from: '2026-11-10', to: '2026-12-31' },
      ...clinic([
        [7501, '2026-11-05', 'DA'], // 불러온 범위 앞 → 안 셈
        [7501, '2026-11-12', 'DA'],
        [7502, '2026-11-12', 'DA'],
        [7502, '2026-12-10', 'DA'], // 28일 뒤 다음 달 → same
      ]),
      days: [fresh(7501, '2026-11-05'), fresh(7502, '2026-11-12')],
      order: ['가원장'],
    })
    expect(injWeekMore(clipped).fates).toEqual([fate('가원장', { cohort: 1, same: 1 })])
    expect(monthOf(clipped).doctors.map(({ name, total }) => [name, total.fresh])).toEqual([['가원장', 1]])
    expect(injWeekMore({ ...clipped, days: [] }).fates).toEqual([])
  })
})

describe('AC-8401.10 주사한 날 진료비: 환자·날 금액 줄로 주사한 날·안 한 날', () => {
  const CASE = input({
    ...clinic([
      [7601, '2026-11-03', 'DA', 'INJ1'],
      [7601, '2026-11-03', 'DA'], // 같은 날 두 번째 접수 → 날 하나
      [7602, '2026-11-03', 'DD', 'MAN1'], // 코드는 달라도 가원장
      [7603, '2026-11-04', 'DA', 'INJ1', 'XOUT'], // 빼는 처방 → 주사 아님
      [7604, '2026-11-05', 'DA', 'inj2'], // 대소문자 무시 → 주사
      [7605, '2026-11-05', 'DB', 'INJ2'], // 금액 줄 없음 → 안 셈
      [7606, '2026-11-06', 'DB', 'MAN1'],
      [7607, '2026-10-30', 'DB', 'INJ1'], // 앞 달 → 안 셈
      [7608, '2026-11-07', 'DC', 'MAN1'], // 금액 줄 없음 → DC 줄 없음
      [-1, '2026-11-03', 'DA', 'INJ1'],
    ]),
    pays: [
      pay(7601, '2026-11-03', 30_000),
      pay(7601, '2026-11-03', 5_000), // 같은 환자·같은 날 → 합
      pay(7602, '2026-11-03', 20_000),
      pay(7603, '2026-11-04', -3_000), // 음수 그대로
      pay(7604, '2026-11-05', 40_000),
      pay(7606, '2026-11-06', 15_000),
      pay(7607, '2026-10-30', 99_000),
      pay(7609, '2026-11-08', 50_000), // 환자·날이 없는 금액 줄 → 안 셈
      pay(7601, '2026-11-04', 1_000), // 그 환자의 환자·날이 아닌 날 → 안 셈
      pay(-1, '2026-11-03', 70_000), // 차트번호 없는 줄
    ],
    order: ['나원장', '가원장', 'DC', '가원장'],
  })

  it('AC-8401.10: 셀 날 = 그 달 ∩ 범위 환자·날 가운데 금액 줄이 있는 날(여럿이면 합). 묶음이 맞으면 inj, 아니면 plain. 줄은 장의 원장님 차례(같은 이름은 한 줄), 셀 날 있는 원장님만', () => {
    expect(injWeekMore(CASE).fees).toEqual([fee('나원장', [0, 0], [1, 15_000]), fee('가원장', [2, 75_000], [2, 17_000])])
  })

  it('AC-8401.10: 불러온 범위 앞의 날은 안 센다', () => {
    expect(injWeekMore({ ...CASE, range: { from: '2026-11-04', to: '2026-12-31' } }).fees).toEqual([
      fee('나원장', [0, 0], [1, 15_000]),
      fee('가원장', [1, 40_000], [1, -3_000]),
    ])
  })

  it('AC-8401.10: 금액 줄이 없는 답(pays null)이면 fees: null이고 fates는 그대로 센다. 금액 줄이 비면 빈 줄', () => {
    const withFresh = { ...CASE, days: [fresh(7601, '2026-11-03'), fresh(7606, '2026-11-06')] }
    const none = injWeekMore({ ...withFresh, pays: null })
    expect(none.fees).toBeNull()
    expect(none.fates).toEqual(injWeekMore(withFresh).fates)
    expect(none.fates).toEqual([fate('나원장', { cohort: 1, none: 1 }), fate('가원장', { cohort: 1, none: 1 })])
    expect(injWeekMore({ ...CASE, pays: [] }).fees).toEqual([])
  })

  it('AC-8401.10·AC-2571.6·AC-2581.2·AC-2591.2: 답에는 원장님 이름·숫자만 있다(환자 번호·환자별 금액 없음, 날짜는 신환 따라가기의 날짜 둘 cohort.to·cohort.last뿐, cohort 칸 열쇠에 grpSpan·firstBack·firstRepeat·firstGap)', () => {
    const view = injWeekMore({ ...CASE, days: [fresh(7601, '2026-11-03')] })
    const keys = new Set<string>()
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value !== null && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          keys.add(key)
          walk(inner)
        }
      }
    }
    walk(view)
    expect([...keys].sort()).toEqual([
      'amount',
      'back',
      'cell',
      'cohort',
      'doctors',
      'fates',
      'fees',
      'firstBack',
      'firstGap',
      'firstRepeat',
      'fresh',
      'grpFirst',
      'grpFresh',
      'grpSpan',
      'grpVisits',
      'inj',
      'last',
      'n',
      'name',
      'none',
      'other',
      'plain',
      'same',
      'span',
      'to',
      'total',
      'visits',
      'waiting',
    ])
    // 날짜는 cohort의 날짜 둘(센 끝 날·다음 달 말일 — 12/31까지 불러온 11월이면 둘 다 12/31)뿐이다 — 둘을 빼면 날짜 모양이 없다
    const { cohort, ...rest } = view
    const { to, last, ...counts } = cohort
    expect([to, last]).toEqual(['2026-12-31', '2026-12-31'])
    const json = JSON.stringify({ ...rest, cohort: counts })
    expect(json).not.toMatch(/76\d\d|2026-|30000|35000/)
  })
})

// ── 신환 따라가기(treat-cohort REQ-2571): 그 달 신환(한 사람 한 번 — 가장 이른 신환 표시 날이 첫날)을 첫날부터
// to(불러온 범위 끝 날과 last = 다음 달 말일 가운데 이른 날)까지 따라가 첫날 원장님 줄과 병원 전체에 센다.
// 11월 신환의 last = 12/31, 묶음 = INJ(빼는 처방 XOUT) ──
const cell = (over: Partial<InjCohortCell> = {}): InjCohortCell => ({
  fresh: 0,
  back: 0,
  visits: 0,
  grpVisits: 0,
  grpFresh: 0,
  grpFirst: 0,
  span: 0,
  grpSpan: 0,
  firstBack: 0,
  firstRepeat: 0,
  firstGap: 0,
  ...over,
})
const COHORT_KEYS = ['fresh', 'back', 'visits', 'grpVisits', 'grpFresh', 'grpFirst', 'span', 'grpSpan', 'firstBack', 'firstRepeat', 'firstGap'] as const

// AC-2571.5 관계: 모두 0 이상 정수, back ≤ fresh, grpFirst ≤ grpFresh ≤ fresh, grpFresh ≤ grpVisits ≤ visits, fresh ≤ visits,
// (back = 0) ⇔ (visits = fresh), visits − fresh ≤ span ≤ 61 × back, total 칸마다 = doctors 칸의 합
// + AC-2581.2: 모든 칸(빈 칸도)에 grpSpan, grpVisits − grpFresh ≤ grpSpan ≤ span, grpSpan ≤ 61 × grpFresh
// + AC-2591.2: 모든 칸에 firstBack·firstRepeat·firstGap, firstBack ≤ grpFirst, firstBack ≤ back, firstBack ≤ firstRepeat ≤ grpVisits − grpFresh,
// (firstBack = 0) ⇔ (firstRepeat = 0), firstBack ≤ firstGap ≤ 61 × firstBack, firstGap ≤ grpSpan
function expectSane(cohort: InjCohort) {
  for (const c of [...cohort.doctors.map((row) => row.cell), cohort.total]) {
    expect(Object.keys(c).sort()).toEqual([...COHORT_KEYS].sort())
    for (const key of COHORT_KEYS) {
      expect(Number.isSafeInteger(c[key])).toBe(true)
      expect(c[key]).toBeGreaterThanOrEqual(0)
    }
    const grpSpan = c.grpSpan!
    expect(c.grpVisits - c.grpFresh).toBeLessThanOrEqual(grpSpan)
    expect(grpSpan).toBeLessThanOrEqual(c.span)
    expect(grpSpan).toBeLessThanOrEqual(61 * c.grpFresh)
    expect(c.back).toBeLessThanOrEqual(c.fresh)
    expect(c.grpFirst).toBeLessThanOrEqual(c.grpFresh)
    expect(c.grpFresh).toBeLessThanOrEqual(c.fresh)
    expect(c.grpFresh).toBeLessThanOrEqual(c.grpVisits)
    expect(c.grpVisits).toBeLessThanOrEqual(c.visits)
    expect(c.fresh).toBeLessThanOrEqual(c.visits)
    expect(c.back === 0).toBe(c.visits === c.fresh)
    expect(c.visits - c.fresh).toBeLessThanOrEqual(c.span)
    expect(c.span).toBeLessThanOrEqual(61 * c.back)
    const firstBack = c.firstBack!
    const firstRepeat = c.firstRepeat!
    const firstGap = c.firstGap!
    expect(firstBack).toBeLessThanOrEqual(c.grpFirst)
    expect(firstBack).toBeLessThanOrEqual(c.back)
    expect(firstBack).toBeLessThanOrEqual(firstRepeat)
    expect(firstRepeat).toBeLessThanOrEqual(c.grpVisits - c.grpFresh)
    expect(firstBack === 0).toBe(firstRepeat === 0)
    expect(firstBack).toBeLessThanOrEqual(firstGap)
    expect(firstGap).toBeLessThanOrEqual(61 * firstBack)
    expect(firstGap).toBeLessThanOrEqual(grpSpan)
  }
  for (const key of COHORT_KEYS) {
    expect(cohort.total[key]).toBe(cohort.doctors.reduce((sum, row) => sum + (row.cell[key] ?? Number.NaN), 0))
  }
}

const COHORT = input({
  ...clinic([
    [8101, '2026-10-20', 'DA'], // 첫날 앞 → 안 셈
    [8101, '2026-11-03', 'DA', 'INJ1'], // 첫날(가원장) · 첫날 그 묶음
    [8101, '2026-11-03', 'DA'], // 같은 날 두 번째 접수 → 내원 날 하나
    [8101, '2026-11-20', 'DB', 'MAN1'], // 두 번째 신환 표시 → 내원 날로만(이날 원장님 나원장은 안 봄)
    [8101, '2026-12-02', 'DA', 'INJ1'], // 다음 달(12/31 안) → 셈, 그 묶음(이날 원장님은 안 봄)
    [8102, '2026-11-05', 'DD', 'MAN1'], // 첫날(코드 DD = 가원장) · 첫날엔 묶음 없음
    [8102, '2026-11-12', 'DB', 'INJ2'], // 나중에 그 묶음(나원장이 봐도 첫날 원장님 줄)
    [8102, '2026-11-26', 'DD', 'inj1', 'XOUT'], // 빼는 처방 → 묶음 아님
    [8103, '2026-11-10', 'DB', 'MAN1'], // 다시 안 옴
    [8104, '2026-11-15', 'DB', 'INJ1'],
    [8104, '2026-11-16', 'DB', 'INJ1'],
    [8104, '2026-11-30', 'DB', 'MAN1'], // 말일
    [8105, '2026-11-04', 'DA', 'INJ1'], // 재진 → 신환 아님
    [8106, '2026-10-28', 'DA'], // 앞 달 신환
    [8106, '2026-11-02', 'DA'],
    [8108, '2026-11-06', undefined, 'MAN1'], // 접수 줄 없음 → 진료의 미지정
    [-1, '2026-11-05', 'DB', 'INJ1'], // 차트번호 없는 줄
  ]),
  days: [
    fresh(8101, '2026-11-03'),
    fresh(8101, '2026-11-20'),
    fresh(8102, '2026-11-05'),
    fresh(8103, '2026-11-10'),
    fresh(8104, '2026-11-15'),
    fresh(8105, '2026-11-04', false),
    fresh(8106, '2026-10-28'),
    fresh(8107, '2026-11-08'), // 내원 날(접수·진료 줄)이 없는 신환 표시 → 안 셈
    fresh(8108, '2026-11-06'),
    fresh(-1, '2026-11-05'),
  ],
})
// 1장 원장님 차례: 나원장(DB 환자·날 6) · 가원장(DA 3) · 가원장(DD 2) · 진료의 미지정(1)
const orderOf = (over: InjMoreInput) => monthOf(over).doctors.map((doctor) => doctor.name)

// 다음 달 말일(12/31)까지 불러온 11월: 가원장 = 8101(11/03·11/20·12/02, 첫날·12/02 묶음, 29일, 묶음 날 11/03·12/02 → 29일) + 8102(11/05·11/12·11/26, 나중 묶음, 21일, 묶음 날 11/12 하나 → 0),
// 나원장 = 8103(11/10) + 8104(11/15·11/16·11/30, 묶음 둘, 15일, 묶음 날 11/15·11/16 → 1일), 진료의 미지정 = 8108(11/06)
// 첫날 묶음 신환(cohort-repeat): 8101 첫날 뒤 묶음 12/02 하나 → 29일, 8104 첫날 뒤 묶음 11/16 하나 → 1일
const KA = cell({ fresh: 2, back: 2, visits: 6, grpVisits: 3, grpFresh: 2, grpFirst: 1, span: 50, grpSpan: 29, firstBack: 1, firstRepeat: 1, firstGap: 29 })
const NA = cell({ fresh: 2, back: 1, visits: 4, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 15, grpSpan: 1, firstBack: 1, firstRepeat: 1, firstGap: 1 })
const NONE = cell({ fresh: 1, visits: 1 })

describe('AC-2571.1·AC-2571.2 injWeekMore: 신환 따라가기 칸', () => {
  it('AC-2571.1·AC-2571.2: cohort.doctors = 장의 원장님 차례(같은 이름은 한 번) 가운데 신환 있는 원장님, 칸은 첫날부터 to까지 내원 날로 센다(손으로 센 11월 → 12/31)', () => {
    const { cohort } = injWeekMore({ ...COHORT, order: orderOf(COHORT) })
    expect(orderOf(COHORT)).toEqual(['나원장', '가원장', '가원장', NO_DOCTOR])
    expect(cohort).toEqual({
      to: '2026-12-31',
      last: '2026-12-31',
      doctors: [
        { name: '나원장', cell: NA },
        { name: '가원장', cell: KA },
        { name: NO_DOCTOR, cell: NONE },
      ],
      total: cell({ fresh: 5, back: 3, visits: 11, grpVisits: 5, grpFresh: 3, grpFirst: 2, span: 65, grpSpan: 30, firstBack: 2, firstRepeat: 2, firstGap: 30 }),
    })
  })

  it('AC-2571.2: 신환 하나 — k = 첫날부터 to까지 내원 날 수. fresh +1 · visits +k · back +(k ≥ 2) · grpVisits = 묶음 날 · grpFresh·grpFirst · span = 마지막 내원 날 − 첫날', () => {
    const one = (seen: Seen[], first: string, over: Partial<InjMoreInput> = {}) =>
      injWeekMore(input({ ...clinic(seen), days: [fresh(8201, first)], order: ['가원장', '나원장'], ...over })).cohort
    // 다시 안 옴, 첫날 묶음
    expect(one([[8201, '2026-11-09', 'DA', 'INJ1']], '2026-11-09').total).toEqual(
      cell({ fresh: 1, visits: 1, grpVisits: 1, grpFresh: 1, grpFirst: 1 }),
    )
    // 세 날, 첫날엔 묶음 없고 나중 둘 → 전환(나중), 뒤 날 원장님(나원장)은 안 봄
    const later = one(
      [
        [8201, '2026-11-02', 'DA', 'MAN1'],
        [8201, '2026-11-09', 'DB', 'INJ1'],
        [8201, '2026-11-29', 'DB', 'INJ2'],
      ],
      '2026-11-02',
    )
    expect(later.doctors).toEqual([{ name: '가원장', cell: cell({ fresh: 1, back: 1, visits: 3, grpVisits: 2, grpFresh: 1, span: 27, grpSpan: 20 }) }])
    expect(later.total).toEqual(later.doctors[0]!.cell)
    // 그 묶음을 한 번도 안 받은 신환
    expect(
      one(
        [
          [8201, '2026-11-02', 'DA', 'MAN1'],
          [8201, '2026-11-04', 'DA'],
        ],
        '2026-11-02',
      ).total,
    ).toEqual(cell({ fresh: 1, back: 1, visits: 2, span: 2 }))
  })

  it('AC-2571.1: 줄은 order 차례 — 같은 이름은 처음 한 번, 신환 없는 원장님(DC)은 없다. 신환이 없으면 doctors []·total 모두 0', () => {
    const { cohort } = injWeekMore({ ...COHORT, order: ['DC', '가원장', NO_DOCTOR, '나원장', '가원장'] })
    expect(cohort.doctors.map(({ name, cell }) => [name, cell])).toEqual([
      ['가원장', KA],
      [NO_DOCTOR, NONE],
      ['나원장', NA],
    ])
    expect(injWeekMore({ ...COHORT, days: [], order: orderOf(COHORT) }).cohort).toEqual({
      to: '2026-12-31',
      last: '2026-12-31',
      doctors: [],
      total: cell(),
    })
  })

  it('AC-2571.1: 신환은 그 달 안 불러온 날의 신환 표시만 — 불러온 첫 날(11/10) 앞 표시는 안 보고, 남은 표시(8101 11/20)가 첫날·그날 원장님이 된다', () => {
    const clipped = { ...COHORT, range: { from: '2026-11-10', to: '2026-12-31' } }
    const { cohort } = injWeekMore({ ...clipped, order: orderOf(clipped) })
    // 나원장 = 8101(11/20 · 12/02 나중 묶음, 12일) + 8103(11/10) + 8104(11/15·11/16·11/30)
    const na = cell({ fresh: 3, back: 2, visits: 6, grpVisits: 3, grpFresh: 2, grpFirst: 1, span: 27, grpSpan: 1, firstBack: 1, firstRepeat: 1, firstGap: 1 })
    expect(cohort).toEqual({ to: '2026-12-31', last: '2026-12-31', doctors: [{ name: '나원장', cell: na }], total: na })
  })
})

describe('AC-2571.3 injWeekMore: 한 사람은 한 번(가장 이른 신환 표시 날)', () => {
  it('AC-2571.3: 10/3·10/20 두 날 신환 표시 → 신환 한 명(첫날 10/3, 원장님 = 10/3의 원장님), 10/20은 내원 날 하나. 1장 fresh는 환자·날 둘', () => {
    // 늦은 날 줄이 먼저 와도 가장 이른 날이 첫날이다. 10월 신환 → 11/30까지
    const twice = input({
      month: '2026-10',
      ...clinic([
        [8301, '2026-10-20', 'DB', 'INJ1'],
        [8301, '2026-10-03', 'DA', 'MAN1'],
      ]),
      days: [fresh(8301, '2026-10-20'), fresh(8301, '2026-10-03')],
    })
    const order = orderOf(twice)
    const { cohort } = injWeekMore({ ...twice, order })
    const ka = cell({ fresh: 1, back: 1, visits: 2, grpVisits: 1, grpFresh: 1, span: 17 })
    expect(cohort).toEqual({ to: '2026-11-30', last: '2026-11-30', doctors: [{ name: '가원장', cell: ka }], total: ka })
    // 1장은 지금처럼 환자·날 둘(가원장 10/3 · 나원장 10/20)
    expect(monthOf(twice).total.fresh).toBe(2)
    expect(monthOf(twice).doctors.map(({ name, total }) => [name, total.fresh]).sort()).toEqual([
      ['가원장', 1],
      ['나원장', 1],
    ])
  })

  it('AC-2571.3: 큰 자료에서도 1장 fresh(환자·날 6) ≠ cohort fresh(사람 5) — 8101은 가원장 한 번', () => {
    const { cohort } = injWeekMore({ ...COHORT, order: orderOf(COHORT) })
    expect(monthOf(COHORT).total.fresh).toBe(6)
    expect(cohort.total.fresh).toBe(5)
  })
})

// ── AC-2571.4: 따라가는 끝. 11월 신환 → last = 12/31(다음 달 말일), to = 불러온 범위 끝 날과 last 가운데 이른 날.
// 다음 달 내원 날도 첫날 원장님 줄에 센다(뒤 날 원장님은 안 봄).
// 8401 가원장(11/02 INJ1) → 11/20 나원장 MAN1 · 12/05 나원장 INJ2 · 12/31 가원장 MAN1(다음 달 말일) · 1/4 INJ1(말일 뒤)
// 8402 나원장(11/25 MAN1) → 12/18 가원장 INJ1(다음 달에 처음 그 묶음) · 1/2 INJ1(말일 뒤), 8403 나원장(11/28 MAN1) 다시 안 옴 ──
const NEXT = input({
  ...clinic([
    [8401, '2026-11-02', 'DA', 'INJ1'],
    [8401, '2026-11-20', 'DB', 'MAN1'],
    [8401, '2026-12-05', 'DB', 'INJ2'],
    [8401, '2026-12-31', 'DA', 'MAN1'],
    [8401, '2027-01-04', 'DA', 'INJ1'],
    [8402, '2026-11-25', 'DB', 'MAN1'],
    [8402, '2026-12-18', 'DA', 'INJ1'],
    [8402, '2027-01-02', 'DB', 'INJ1'],
    [8403, '2026-11-28', 'DB', 'MAN1'],
  ]),
  days: [fresh(8401, '2026-11-02'), fresh(8402, '2026-11-25'), fresh(8403, '2026-11-28')],
  order: ['가원장', '나원장'],
})
const nextIn = (to: string) => injWeekMore({ ...NEXT, range: { from: '2026-10-01', to } }).cohort

describe('AC-2571.4 injWeekMore: 다음 달 말일까지 따라가기', () => {
  it('AC-2571.4: 다음 달 말일 뒤까지 불러왔으면 to = last = 12/31 — 다음 달 내원·다음 달 그 묶음 날은 첫날 원장님 줄에 세고, 12/31 뒤 내원은 안 센다', () => {
    const cohort = nextIn('2027-01-31')
    // 가원장 = 8401(11/02·11/20·12/05·12/31, 첫날·12/05 묶음, 59일), 나원장 = 8402(11/25·12/18 나중 묶음, 23일) + 8403(11/28)
    // grpSpan: 8401 묶음 날 11/02·12/05 → 33일(1/04는 to 뒤), 8402 묶음 날 12/18 하나 → 0(1/02는 to 뒤)
    const ka = cell({ fresh: 1, back: 1, visits: 4, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 59, grpSpan: 33, firstBack: 1, firstRepeat: 1, firstGap: 33 })
    const na = cell({ fresh: 2, back: 1, visits: 3, grpVisits: 1, grpFresh: 1, span: 23 })
    expect(cohort).toEqual({
      to: '2026-12-31',
      last: '2026-12-31',
      doctors: [
        { name: '가원장', cell: ka },
        { name: '나원장', cell: na },
      ],
      total: cell({ fresh: 3, back: 2, visits: 7, grpVisits: 3, grpFresh: 2, grpFirst: 1, span: 82, grpSpan: 33, firstBack: 1, firstRepeat: 1, firstGap: 33 }),
    })
    // 다음 달 말일까지만 불러와도 같다
    expect(nextIn('2026-12-31')).toEqual(cohort)
  })

  it('AC-2571.4: 다음 달 일부만 불러왔으면(12/10까지) to = 불러온 끝 날 12/10, last = 12/31, to 뒤 내원(12/18·12/31)은 안 센다', () => {
    const cohort = nextIn('2026-12-10')
    // 가원장 = 8401(11/02·11/20·12/05, 33일, 묶음 날 11/02·12/05 → grpSpan 33), 나원장 = 8402(11/25) + 8403(11/28) 둘 다 다시 안 옴
    const ka = cell({ fresh: 1, back: 1, visits: 3, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 33, grpSpan: 33, firstBack: 1, firstRepeat: 1, firstGap: 33 })
    expect(cohort).toEqual({
      to: '2026-12-10',
      last: '2026-12-31',
      doctors: [
        { name: '가원장', cell: ka },
        { name: '나원장', cell: cell({ fresh: 2, visits: 2 }) },
      ],
      total: cell({ fresh: 3, back: 1, visits: 5, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 33, grpSpan: 33, firstBack: 1, firstRepeat: 1, firstGap: 33 }),
    })
  })

  it('AC-2571.4: 그 달을 덜 불러왔으면(11/26까지) to = month.to(11/26), last = 12/31 — 11/26 뒤 신환 표시(8403 11/28)·내원은 안 본다', () => {
    const part = { ...NEXT, range: { from: '2026-10-01', to: '2026-11-26' } }
    const { cohort } = injWeekMore(part)
    expect(cohort.to).toBe(monthOf(part).to)
    // 가원장 = 8401(11/02·11/20, 18일), 나원장 = 8402(11/25)
    const ka = cell({ fresh: 1, back: 1, visits: 2, grpVisits: 1, grpFresh: 1, grpFirst: 1, span: 18 })
    expect(cohort).toEqual({
      to: '2026-11-26',
      last: '2026-12-31',
      doctors: [
        { name: '가원장', cell: ka },
        { name: '나원장', cell: cell({ fresh: 1, visits: 1 }) },
      ],
      total: cell({ fresh: 2, back: 1, visits: 3, grpVisits: 1, grpFresh: 1, grpFirst: 1, span: 18 }),
    })
  })

  it('AC-2571.4: 큰 자료를 11/16까지만 불러왔으면 to = month.to(11/16), last = 12/31, to 뒤 날은 안 본다', () => {
    const part = { ...COHORT, range: { from: '2026-10-01', to: '2026-11-16' } }
    const { cohort } = injWeekMore({ ...part, order: orderOf(part) })
    expect(cohort.to).toBe(monthOf(part).to)
    // 가원장 = 8101(11/03만) + 8102(11/05·11/12, 7일), 나원장 = 8103 + 8104(11/15·11/16, 1일)
    const ka = cell({ fresh: 2, back: 1, visits: 3, grpVisits: 2, grpFresh: 2, grpFirst: 1, span: 7 })
    const na = cell({ fresh: 2, back: 1, visits: 3, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 1, grpSpan: 1, firstBack: 1, firstRepeat: 1, firstGap: 1 })
    expect(cohort).toEqual({
      to: '2026-11-16',
      last: '2026-12-31',
      doctors: [
        { name: '나원장', cell: na },
        { name: '가원장', cell: ka },
        { name: NO_DOCTOR, cell: NONE },
      ],
      total: cell({ fresh: 5, back: 2, visits: 7, grpVisits: 4, grpFresh: 3, grpFirst: 2, span: 8, grpSpan: 1, firstBack: 1, firstRepeat: 1, firstGap: 1 }),
    })
  })

  it('AC-2571.4: 12월 신환 → 다음 해 1월 31일까지(1/31 내원은 세고 2/1은 안 셈), 1월을 덜 불러왔으면 to = 불러온 끝 날. 1월 신환 → 2월 말일', () => {
    const dec = input({
      month: '2026-12',
      ...clinic([
        [8501, '2026-12-15', 'DA', 'INJ1'],
        [8501, '2027-01-20', 'DB', 'INJ2'],
        [8501, '2027-01-31', 'DA', 'MAN1'],
        [8501, '2027-02-01', 'DA', 'INJ1'],
      ]),
      days: [fresh(8501, '2026-12-15')],
      order: ['가원장'],
    })
    const all = cell({ fresh: 1, back: 1, visits: 3, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 47, grpSpan: 36, firstBack: 1, firstRepeat: 1, firstGap: 36 })
    expect(injWeekMore({ ...dec, range: { from: '2026-12-01', to: '2027-02-28' } }).cohort).toEqual({
      to: '2027-01-31',
      last: '2027-01-31',
      doctors: [{ name: '가원장', cell: all }],
      total: all,
    })
    const part = cell({ fresh: 1, back: 1, visits: 2, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 36, grpSpan: 36, firstBack: 1, firstRepeat: 1, firstGap: 36 })
    expect(injWeekMore({ ...dec, range: { from: '2026-12-01', to: '2027-01-25' } }).cohort).toEqual({
      to: '2027-01-25',
      last: '2027-01-31',
      doctors: [{ name: '가원장', cell: part }],
      total: part,
    })
    expect(injWeekMore(input({ month: '2027-01', range: { from: '2027-01-01', to: '2027-03-31' } })).cohort).toEqual({
      to: '2027-02-28',
      last: '2027-02-28',
      doctors: [],
      total: cell(),
    })
  })
})

describe('AC-2571.5 injWeekMore: 칸 관계', () => {
  it('AC-2571.5: 여러 자료(다음 달 말일까지·다음 달 일부·말일 뒤까지·덜 불러옴·앞을 덜 불러옴·신환 없음·2장 자료·12월)에서 모든 칸이 0 이상 정수이고 관계가 맞으며 total = doctors 합', () => {
    const cases: InjMoreInput[] = [
      COHORT,
      { ...COHORT, range: { from: '2026-10-01', to: '2026-11-16' } },
      { ...COHORT, range: { from: '2026-10-01', to: '2026-12-01' } },
      { ...COHORT, range: { from: '2026-10-01', to: '2027-01-31' } },
      { ...COHORT, range: { from: '2026-11-10', to: '2026-12-31' } },
      { ...COHORT, range: { from: '2026-11-01', to: '2026-11-01' } },
      { ...COHORT, days: [] },
      { ...COHORT, group: { id: 'g-man', codes: ['MAN1'] } },
      ...['2026-11-26', '2026-12-10', '2026-12-31', '2027-01-31'].map((to) => ({ ...NEXT, range: { from: '2026-10-01', to } })),
    ]
    for (const one of cases) {
      const { cohort } = injWeekMore({ ...one, order: orderOf(one) })
      expectSane(cohort)
      expect(cohort.total.fresh).toBeLessThanOrEqual(monthOf(one).total.fresh)
    }
    expectSane(injWeekMore({ ...COHORT, order: orderOf(COHORT) }).cohort)
  })

  it('AC-2571.5: 가장 긴 따라가기(12/1 신환 → 1/31 내원)는 span = 61 × back', () => {
    const longest = input({
      month: '2026-12',
      range: { from: '2026-12-01', to: '2027-01-31' },
      ...clinic([
        [8601, '2026-12-01', 'DA'],
        [8601, '2027-01-31', 'DA'],
      ]),
      days: [fresh(8601, '2026-12-01')],
    })
    const { cohort } = injWeekMore({ ...longest, order: orderOf(longest) })
    expect(cohort.total).toEqual(cell({ fresh: 1, back: 1, visits: 2, span: 61 }))
    expectSane(cohort)
  })
})

// ── 재 묶음 간격(cohort-revisit REQ-2581): 신환마다 첫날부터 to까지 그 묶음 받은 날이 둘 이상이면 (마지막 묶음 날 − 처음 묶음 날)을
// grpSpan에 더한다(첫날 원장님 줄과 병원 전체). 11월 신환, 1/31까지 불러옴 → to = last = 12/31, 묶음 = INJ(빼는 처방 XOUT) ──
// 8701 가원장: 11/02 INJ1 · 11/09 MAN1 · 11/16 INJ2 · 11/30 INJ1 → 묶음 날 셋(11/02·11/16·11/30) → 14 + 14 = 28일
// 8702 가원장: 11/04 INJ1 · 11/20 MAN1 · 11/24 inj1+XOUT(빼는 처방) → 묶음 날 하나 → 0
// 8703 나원장: 11/05 MAN1 · 11/12 INJ1 · 11/19 MAN1 · 11/26 INJ2 → 첫날 뒤부터 묶음(11/12·11/26) → 14일
// 8704 나원장: 11/10 INJ1 · 12/20 INJ1(다음 달) · 1/05 INJ1(to 뒤) → 11/10·12/20 → 40일(1/05까지면 56)
// 8705 나원장: 11/12 MAN1 · 11/20 INJ1 · 1/10 INJ2(to 뒤) → 묶음 날 하나 → 0(1/10까지면 51)
const REVISIT = input({
  range: { from: '2026-10-01', to: '2027-01-31' },
  ...clinic([
    [8701, '2026-11-02', 'DA', 'INJ1'],
    [8701, '2026-11-09', 'DB', 'MAN1'],
    [8701, '2026-11-16', 'DB', 'INJ2'],
    [8701, '2026-11-30', 'DA', 'INJ1'],
    [8702, '2026-11-04', 'DD', 'INJ1'],
    [8702, '2026-11-20', 'DA', 'MAN1'],
    [8702, '2026-11-24', 'DA', 'inj1', 'XOUT'],
    [8703, '2026-11-05', 'DB', 'MAN1'],
    [8703, '2026-11-12', 'DB', 'INJ1'],
    [8703, '2026-11-19', 'DA', 'MAN1'],
    [8703, '2026-11-26', 'DB', 'INJ2'],
    [8704, '2026-11-10', 'DB', 'INJ1'],
    [8704, '2026-12-20', 'DA', 'INJ1'],
    [8704, '2027-01-05', 'DB', 'INJ1'],
    [8705, '2026-11-12', 'DB', 'MAN1'],
    [8705, '2026-11-20', 'DB', 'INJ1'],
    [8705, '2027-01-10', 'DB', 'INJ2'],
  ]),
  days: [fresh(8701, '2026-11-02'), fresh(8702, '2026-11-04'), fresh(8703, '2026-11-05'), fresh(8704, '2026-11-10'), fresh(8705, '2026-11-12')],
  order: ['가원장', '나원장'],
})
// 가원장 = 8701(4날, 28일, 묶음 셋, grpSpan 28) + 8702(3날, 20일, 첫날 묶음 하나, grpSpan 0)
// 나원장 = 8703(4날, 21일, 나중 묶음 둘, grpSpan 14) + 8704(2날, 40일, 첫날·다음 달 묶음, grpSpan 40) + 8705(2날, 8일, 나중 묶음 하나, grpSpan 0)
// 첫날 묶음 신환(cohort-repeat): 8701 첫날 뒤 묶음 11/16·11/30 → 둘, 14일 · 8702 0 · 8704 첫날 뒤 묶음 12/20 → 하나, 40일
const RV_KA = cell({ fresh: 2, back: 2, visits: 7, grpVisits: 4, grpFresh: 2, grpFirst: 2, span: 48, grpSpan: 28, firstBack: 1, firstRepeat: 2, firstGap: 14 })
const RV_NA = cell({ fresh: 3, back: 3, visits: 8, grpVisits: 5, grpFresh: 3, grpFirst: 1, span: 69, grpSpan: 54, firstBack: 1, firstRepeat: 1, firstGap: 40 })
const onlyOf = (p: number, over: Partial<InjMoreInput> = {}) =>
  injWeekMore({ ...REVISIT, days: REVISIT.days.filter((day) => day.patient === p), ...over }).cohort

describe('AC-2581.1 injWeekMore: 재 묶음 간격 grpSpan', () => {
  it('AC-2581.1: 신환마다 첫날부터 to까지 그 묶음 받은 날이 둘 이상이면 (마지막 − 처음) 날수 — 셋이면 간격 합, 하나면 0, 첫날 뒤부터 받아도, 다음 달 날도 세고 to 뒤 날은 안 센다', () => {
    expect(onlyOf(8701).total.grpSpan).toBe(28) // 묶음 날 셋 → 14 + 14
    expect(onlyOf(8702).total.grpSpan).toBe(0) // 묶음 날 하나(빼는 처방 날은 묶음 아님)
    expect(onlyOf(8703).total.grpSpan).toBe(14) // 첫날엔 안 받고 11/12·11/26
    expect(onlyOf(8704).total.grpSpan).toBe(40) // 다음 달 12/20은 세고 to(12/31) 뒤 1/05는 안 셈
    expect(onlyOf(8705).total.grpSpan).toBe(0) // to 뒤 1/10을 빼면 묶음 날 하나
    // 신환 하나의 줄 = 병원 전체, 다른 칸 일곱은 treat-cohort 그대로
    expect(onlyOf(8701)).toEqual({
      to: '2026-12-31',
      last: '2026-12-31',
      doctors: [{ name: '가원장', cell: cell({ fresh: 1, back: 1, visits: 4, grpVisits: 3, grpFresh: 1, grpFirst: 1, span: 28, grpSpan: 28, firstBack: 1, firstRepeat: 2, firstGap: 14 }) }],
      total: cell({ fresh: 1, back: 1, visits: 4, grpVisits: 3, grpFresh: 1, grpFirst: 1, span: 28, grpSpan: 28, firstBack: 1, firstRepeat: 2, firstGap: 14 }),
    })
    expect(onlyOf(8704).doctors).toEqual([
      { name: '나원장', cell: cell({ fresh: 1, back: 1, visits: 2, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 40, grpSpan: 40, firstBack: 1, firstRepeat: 1, firstGap: 40 }) },
    ])
  })

  it('AC-2581.1: 첫날의 원장님 줄과 병원 전체에 더한다(뒤 날 원장님은 안 봄) — 손으로 센 다섯 신환', () => {
    expect(injWeekMore(REVISIT).cohort).toEqual({
      to: '2026-12-31',
      last: '2026-12-31',
      doctors: [
        { name: '가원장', cell: RV_KA },
        { name: '나원장', cell: RV_NA },
      ],
      total: cell({ fresh: 5, back: 5, visits: 15, grpVisits: 9, grpFresh: 5, grpFirst: 3, span: 117, grpSpan: 82, firstBack: 2, firstRepeat: 3, firstGap: 54 }),
    })
  })

  it('AC-2581.1: to가 앞당겨지면(12/10까지 불러옴) to 뒤 묶음 날을 빼고 다시 센다 — 8704는 묶음 날 하나 → 0', () => {
    expect(onlyOf(8704, { range: { from: '2026-10-01', to: '2026-12-10' } }).total.grpSpan).toBe(0)
    const { cohort } = injWeekMore({ ...REVISIT, range: { from: '2026-10-01', to: '2026-12-10' } })
    expect(cohort.to).toBe('2026-12-10')
    expect(cohort.doctors.map(({ name, cell }) => [name, cell.grpSpan])).toEqual([
      ['가원장', 28],
      ['나원장', 14],
    ])
    expect(cohort.total.grpSpan).toBe(42)
  })
})

describe('AC-2581.2 injWeekMore: grpSpan 관계', () => {
  it('AC-2581.2: 손 자료 여럿에서 모든 칸(빈 칸·신환 없는 total도)에 grpSpan이 있고 grpVisits − grpFresh ≤ grpSpan ≤ span, grpSpan ≤ 61 × grpFresh, total = 줄 합', () => {
    const cases: InjMoreInput[] = [
      REVISIT,
      ...['2026-11-16', '2026-11-30', '2026-12-10', '2026-12-20', '2026-12-31'].map((to) => ({ ...REVISIT, range: { from: '2026-10-01', to } })),
      { ...REVISIT, range: { from: '2026-11-06', to: '2027-01-31' } },
      { ...REVISIT, group: { id: 'g-man', codes: ['MAN1'] } },
      { ...REVISIT, days: [] },
      COHORT,
      { ...COHORT, range: { from: '2026-10-01', to: '2026-11-16' } },
      { ...COHORT, days: [] },
      ...['2026-11-26', '2026-12-10', '2027-01-31'].map((to) => ({ ...NEXT, range: { from: '2026-10-01', to } })),
    ]
    for (const one of cases) {
      const { cohort } = injWeekMore({ ...one, order: orderOf(one) })
      expectSane(cohort)
      expect(cohort.total).toHaveProperty('grpSpan')
      expect(cohort.total.grpSpan).toBe(cohort.doctors.reduce((sum, row) => sum + row.cell.grpSpan!, 0))
    }
    expect(injWeekMore({ ...REVISIT, days: [] }).cohort.total).toEqual(cell())
    expect(injWeekMore({ ...REVISIT, days: [] }).cohort.total).toHaveProperty('grpSpan', 0)
  })

  it('AC-2581.2: 가장 긴 묶음 간격(12/1 신환 묶음 → 1/31 묶음)은 grpSpan = span = 61 × grpFresh', () => {
    const longest = input({
      month: '2026-12',
      range: { from: '2026-12-01', to: '2027-01-31' },
      ...clinic([
        [8801, '2026-12-01', 'DA', 'INJ1'],
        [8801, '2027-01-31', 'DA', 'INJ2'],
      ]),
      days: [fresh(8801, '2026-12-01')],
    })
    const { cohort } = injWeekMore({ ...longest, order: orderOf(longest) })
    expect(cohort.total).toEqual(cell({ fresh: 1, back: 1, visits: 2, grpVisits: 2, grpFresh: 1, grpFirst: 1, span: 61, grpSpan: 61, firstBack: 1, firstRepeat: 1, firstGap: 61 }))
    expectSane(cohort)
  })
})

// ── 첫날 묶음 신환 칸 셋(cohort-repeat REQ-2591): 첫날 그 묶음을 받은 신환(grpFirst에 센 사람)마다 첫날 뒤 to까지 묶음 날 수 r —
// firstRepeat += r, firstBack += (r ≥ 1), firstGap += (두 번째 묶음 날 − 첫날). 첫날 원장님 줄과 병원 전체에 더한다.
// 11월 신환, 1/31까지 불러옴 → to = last = 12/31, 묶음 = INJ(빼는 처방 XOUT) ──
// 8901 가원장: 11/02 INJ1 · 11/09 INJ2 + 같은 날 INJ1(나원장, 날 하나) · 11/23 MAN1 · 11/30 INJ1 → 첫날 뒤 묶음 날 11/09·11/30 → r 2, 7일
// 8902 가원장(DD): 11/04 INJ1 · 11/18 MAN1 · 11/25 inj1+XOUT(빼는 처방) → r 0
// 8903 나원장: 11/05 MAN1 · 11/12 INJ1 · 11/19 INJ2 → 첫날엔 안 받음 → 세 칸에 안 더함(나중에 받아도)
// 8904 나원장: 11/10 INJ1 · 12/15 INJ2(다음 달) · 1/03 INJ1(to 뒤) → r 1, 35일
// 8905 나원장: 11/20 INJ1 · 1/05 INJ1(to 뒤) → r 0
const REPEAT = input({
  range: { from: '2026-10-01', to: '2027-01-31' },
  ...clinic([
    [8901, '2026-11-02', 'DA', 'INJ1'],
    [8901, '2026-11-09', 'DB', 'INJ2'],
    [8901, '2026-11-09', 'DB', 'INJ1'],
    [8901, '2026-11-23', 'DA', 'MAN1'],
    [8901, '2026-11-30', 'DA', 'INJ1'],
    [8902, '2026-11-04', 'DD', 'INJ1'],
    [8902, '2026-11-18', 'DA', 'MAN1'],
    [8902, '2026-11-25', 'DA', 'inj1', 'XOUT'],
    [8903, '2026-11-05', 'DB', 'MAN1'],
    [8903, '2026-11-12', 'DB', 'INJ1'],
    [8903, '2026-11-19', 'DB', 'INJ2'],
    [8904, '2026-11-10', 'DB', 'INJ1'],
    [8904, '2026-12-15', 'DA', 'INJ2'],
    [8904, '2027-01-03', 'DB', 'INJ1'],
    [8905, '2026-11-20', 'DB', 'INJ1'],
    [8905, '2027-01-05', 'DB', 'INJ1'],
  ]),
  days: [fresh(8901, '2026-11-02'), fresh(8902, '2026-11-04'), fresh(8903, '2026-11-05'), fresh(8904, '2026-11-10'), fresh(8905, '2026-11-20')],
  order: ['가원장', '나원장'],
})
// 가원장 = 8901(4날, 28일, 묶음 날 셋, grpSpan 28, r 2, 7일) + 8902(3날, 21일, 첫날 묶음 하나, r 0)
// 나원장 = 8903(3날, 14일, 나중 묶음 둘, grpSpan 7) + 8904(2날, 35일, grpSpan 35, r 1, 35일) + 8905(1날, 묶음 하나, r 0)
const RP_KA = cell({ fresh: 2, back: 2, visits: 7, grpVisits: 4, grpFresh: 2, grpFirst: 2, span: 49, grpSpan: 28, firstBack: 1, firstRepeat: 2, firstGap: 7 })
const RP_NA = cell({ fresh: 3, back: 2, visits: 6, grpVisits: 5, grpFresh: 3, grpFirst: 2, span: 49, grpSpan: 42, firstBack: 1, firstRepeat: 1, firstGap: 35 })
const repeatOf = (p: number, over: Partial<InjMoreInput> = {}) => {
  const { total } = injWeekMore({ ...REPEAT, days: REPEAT.days.filter((day) => day.patient === p), ...over }).cohort
  return { grpFirst: total.grpFirst, firstBack: total.firstBack, firstRepeat: total.firstRepeat, firstGap: total.firstGap }
}

describe('AC-2591.1 injWeekMore: 첫날 묶음 신환 칸 셋', () => {
  it('AC-2591.1: 첫날 묶음 신환마다 첫날 뒤 to까지 묶음 날 r — firstRepeat +r, firstBack +(r ≥ 1), firstGap +(두 번째 묶음 날 − 첫날). 하루 여러 번이어도 1, 다음 달 날은 세고 to 뒤 날은 안 센다', () => {
    // 첫날 받고 두 번 더(11/09·11/30) → r 2, 간격은 두 번째 묶음 날 11/09까지 7일
    expect(repeatOf(8901)).toEqual({ grpFirst: 1, firstBack: 1, firstRepeat: 2, firstGap: 7 })
    // 첫날 받고 다시 안 받음(빼는 처방 날은 묶음 아님) → 0
    expect(repeatOf(8902)).toEqual({ grpFirst: 1, firstBack: 0, firstRepeat: 0, firstGap: 0 })
    // 첫날엔 안 받고 나중에 둘 → 세 칸에 안 더함
    expect(repeatOf(8903)).toEqual({ grpFirst: 0, firstBack: 0, firstRepeat: 0, firstGap: 0 })
    // 다음 달 12/15는 세고 to(12/31) 뒤 1/03은 안 셈 → r 1, 35일
    expect(repeatOf(8904)).toEqual({ grpFirst: 1, firstBack: 1, firstRepeat: 1, firstGap: 35 })
    // to 뒤 1/05만 → 0
    expect(repeatOf(8905)).toEqual({ grpFirst: 1, firstBack: 0, firstRepeat: 0, firstGap: 0 })
  })

  it('AC-2591.1: to가 앞당겨지면(12/10까지 불러옴) to 뒤 묶음 날(8904 12/15)은 안 센다, 다음 달 말일 뒤까지 불러와도(1/05) to = 12/31이라 1/03은 안 센다', () => {
    expect(repeatOf(8904, { range: { from: '2026-10-01', to: '2026-12-10' } })).toEqual({ grpFirst: 1, firstBack: 0, firstRepeat: 0, firstGap: 0 })
    expect(repeatOf(8904, { range: { from: '2026-10-01', to: '2027-01-05' } })).toEqual({ grpFirst: 1, firstBack: 1, firstRepeat: 1, firstGap: 35 })
    // 11/16까지면 8901은 11/09 하나 → r 1, 7일
    expect(repeatOf(8901, { range: { from: '2026-10-01', to: '2026-11-16' } })).toEqual({ grpFirst: 1, firstBack: 1, firstRepeat: 1, firstGap: 7 })
  })

  it('AC-2591.1: 첫날의 원장님 줄과 병원 전체에 같이 더한다(뒤 날 원장님은 안 봄), 다른 칸 여덟은 그대로 — 두 원장님 손으로 센 다섯 신환', () => {
    expect(injWeekMore(REPEAT).cohort).toEqual({
      to: '2026-12-31',
      last: '2026-12-31',
      doctors: [
        { name: '가원장', cell: RP_KA },
        { name: '나원장', cell: RP_NA },
      ],
      total: cell({ fresh: 5, back: 4, visits: 13, grpVisits: 9, grpFresh: 5, grpFirst: 4, span: 98, grpSpan: 70, firstBack: 2, firstRepeat: 3, firstGap: 42 }),
    })
  })

  it('AC-2591.1: 첫날 묶음 신환이 없거나 신환이 없으면 세 칸은 0(빈 칸에도 있다)', () => {
    const man = injWeekMore({ ...REPEAT, group: { id: 'g-man', codes: ['MAN1'] } }).cohort
    // MAN1 묶음: 첫날 MAN1은 8903 하나(다시 MAN1 안 받음)
    expect(man.total.grpFirst).toBe(1)
    expect([man.total.firstBack, man.total.firstRepeat, man.total.firstGap]).toEqual([0, 0, 0])
    const empty = injWeekMore({ ...REPEAT, days: [] }).cohort
    expect(empty.total).toEqual(cell())
    expect(empty.total).toHaveProperty('firstBack', 0)
    expect(empty.total).toHaveProperty('firstRepeat', 0)
    expect(empty.total).toHaveProperty('firstGap', 0)
  })
})

describe('AC-2591.2 injWeekMore: 첫날 묶음 신환 칸 관계', () => {
  it('AC-2591.2: 손 자료 여럿에서 모든 칸에 세 칸이 있고 firstBack ≤ grpFirst·back, firstBack ≤ firstRepeat ≤ grpVisits − grpFresh, (firstBack = 0) ⇔ (firstRepeat = 0), firstBack ≤ firstGap ≤ 61 × firstBack, firstGap ≤ grpSpan, total = 줄 합', () => {
    const cases: InjMoreInput[] = [
      REPEAT,
      ...['2026-11-09', '2026-11-16', '2026-11-30', '2026-12-10', '2026-12-31'].map((to) => ({ ...REPEAT, range: { from: '2026-10-01', to } })),
      { ...REPEAT, range: { from: '2026-11-06', to: '2027-01-31' } },
      { ...REPEAT, group: { id: 'g-man', codes: ['MAN1'] } },
      { ...REPEAT, days: [] },
      REVISIT,
      { ...REVISIT, range: { from: '2026-10-01', to: '2026-12-10' } },
      COHORT,
      { ...COHORT, range: { from: '2026-10-01', to: '2026-11-16' } },
      ...['2026-11-26', '2026-12-10', '2027-01-31'].map((to) => ({ ...NEXT, range: { from: '2026-10-01', to } })),
    ]
    let seen = 0
    for (const one of cases) {
      const { cohort } = injWeekMore({ ...one, order: orderOf(one) })
      expectSane(cohort)
      for (const c of [...cohort.doctors.map((row) => row.cell), cohort.total]) {
        expect(c).toHaveProperty('firstBack')
        expect(c).toHaveProperty('firstRepeat')
        expect(c).toHaveProperty('firstGap')
      }
      for (const key of ['firstBack', 'firstRepeat', 'firstGap'] as const) {
        expect(cohort.total[key]).toBe(cohort.doctors.reduce((sum, row) => sum + row.cell[key]!, 0))
      }
      seen += cohort.total.firstBack!
    }
    // 관계가 빈 칸에서만 맞는 것이 아니다 — 다시 받은 첫날 묶음 신환이 있는 자료가 여럿
    expect(seen).toBeGreaterThan(5)
  })

  it('AC-2591.2: 가장 긴 다음 묶음(12/1 신환 묶음 → 1/31 묶음)은 firstGap = 61 × firstBack = grpSpan', () => {
    const longest = input({
      month: '2026-12',
      range: { from: '2026-12-01', to: '2027-01-31' },
      ...clinic([
        [8951, '2026-12-01', 'DA', 'INJ1'],
        [8951, '2027-01-31', 'DA', 'INJ2'],
      ]),
      days: [fresh(8951, '2026-12-01')],
    })
    const { cohort } = injWeekMore({ ...longest, order: orderOf(longest) })
    expect(cohort.total).toMatchObject({ grpSpan: 61, firstBack: 1, firstRepeat: 1, firstGap: 61 })
    expectSane(cohort)
  })
})
