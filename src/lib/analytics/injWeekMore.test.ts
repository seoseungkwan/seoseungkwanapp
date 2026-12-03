import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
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

  it('AC-8401.10: 답에는 원장님 이름·숫자만 있다(환자 번호·날짜·환자별 금액 없음)', () => {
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
    expect([...keys].sort()).toEqual(['amount', 'cohort', 'fates', 'fees', 'inj', 'n', 'name', 'none', 'other', 'plain', 'same', 'waiting'])
    const json = JSON.stringify(view)
    expect(json).not.toMatch(/76\d\d|2026-|30000|35000/)
  })
})
