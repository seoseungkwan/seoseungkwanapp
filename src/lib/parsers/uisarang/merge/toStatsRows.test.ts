import { describe, expect, it } from 'vitest'
import { parseStatsRows } from '@/workers/stats/helperData'
import type { CodeRow, PaidRow, PersonRow, RxlogRow, UisMergedSnapshot, UisOwnedPeople, UisOwnedRx, UisOwner } from '@/types/uisMerge'
import type { UisVisitDay } from '@/types/uisarang'
import { paidRevenueRow } from '../money'
import { FAKE_TEXTS } from '../testBooks'
import { settleMergeBatch } from './batch'
import { emptyUisStore } from './store'
import { derivePatientDays, peopleOf, toStatsRows, type StatsRowsV8, type UisPatientDay } from './toStatsRows'

// 합친 의사랑 자료(창 메모리 snapshot) → 비트 도우미 답과 같은 StatsRowsData v8(specs/uis-merge design.md §3-4 · §4, TASK-7).
// 시험 자료는 손으로 만든 snapshot이고, 결과는 지금 parseStatsRows(고치지 않음)에 그대로 넣어 검사를 지나는지 본다.
// from · to는 YYYY-MM-DD, 줄 안 날짜 칸은 YYYYMMDD

const LOOSE = (drop: number): UisOwner => ({ source: 'loose', drop, made: null })
const HAPBON = (drop: number, made: string): UisOwner => ({ source: 'hapbon', drop, made })
const NOV = { from: '2026-11-01', to: '2026-11-30' }

function rx(chart: string, day: string, code: string, more: Partial<RxlogRow> = {}): RxlogRow {
  return { chart, day, code, name: null, doctor: null, first: null, room: null, patient: null, ...more }
}

function pay(chart: string, day: string, total: number, more: Partial<PaidRow> = {}): PaidRow {
  return {
    chart,
    day,
    insurance: null,
    total,
    covered: null,
    insurer: null,
    copay: null,
    noncovered: null,
    paid: null,
    cash: null,
    card: null,
    cashReceipt: null,
    ...more,
  }
}

function person(chart: string, more: Partial<PersonRow> = {}): PersonRow {
  return { chart, day: null, birth: null, sex: null, area: null, insurance: null, room: null, isNew: false, ...more }
}

function byDay<T extends { day: string }>(rows: readonly T[]): Record<string, T[]> {
  const days: Record<string, T[]> = {}
  for (const row of rows) (days[row.day] ??= []).push(row)
  return days
}

type Parts = {
  rxlog?: RxlogRow[]
  paid?: PaidRow[]
  daysum?: Record<string, UisVisitDay[]>
  paysum?: UisMergedSnapshot['days']['paysum']
  dayppl?: UisOwnedPeople[]
  rxqty?: UisOwnedRx[]
  codes?: CodeRow[]
}

function snapshotOf(parts: Parts): UisMergedSnapshot {
  return {
    days: { rxlog: byDay(parts.rxlog ?? []), paid: byDay(parts.paid ?? []), daysum: parts.daysum ?? {}, paysum: parts.paysum ?? {} },
    dayppl: parts.dayppl ?? [],
    rxqty: parts.rxqty ?? [],
    codes: parts.codes ?? [],
  }
}

function built(snapshot: UisMergedSnapshot): StatsRowsV8 {
  const out = toStatsRows(snapshot)
  if (out === null) throw new Error('합친 범위 없음')
  if (!out.ok) throw new Error(out.code)
  return out.data
}

/** 지금 비트 불러오기와 같은 검사(loadJob이 부르는 그대로) */
const parsed = (data: StatsRowsV8) => parseStatsRows(JSON.stringify(data), { from: data.from, to: data.to })

// ── 11월 기본 snapshot: 처방 기록 · 환자별 수납 · 날 없는 환자 목록 한 달 덩어리(생성기 기본) · 날 합계 하루 · 처방량 한 달 · 처방 목록 ──

const BASE_CODES: CodeRow[] = [
  { code: 'PT01', claimCode: 'MM010', name: '물리치료 표층열', type: '물리', price: 3_000, payKind: '급' },
  { code: 'IN03', claimCode: 'KK010', name: '관절강내주사', type: '주사', price: 15_000, payKind: '급' },
]

const BASE_RXLOG: RxlogRow[] = [
  rx('880077', '2026-11-02', 'PT01', { name: '표층열', doctor: '원장 A', first: true, room: '1진료실', patient: '홍길동' }),
  rx('880077', '2026-11-02', 'IN03', { doctor: '원장 A', first: true, patient: '홍길동' }),
  rx('000881', '2026-11-02', 'MT30', { name: '도수치료 30분', doctor: '원장 B', first: false, patient: '김가짜' }),
  rx('880077', '2026-11-03', 'PT01', { doctor: '원장 A', first: false, patient: '홍길동' }),
  rx('000881', '2026-11-03', 'MT30', { name: '도수치료 30분', doctor: '원장 B', first: true, patient: '김가짜' }),
  rx('880079', '2026-11-03', 'ES1', { doctor: '원장 B', patient: '이가명' }),
  rx('880079', '2026-11-03', 'ZZ1', { doctor: '원장 A', patient: '이가명' }),
]

const BASE_PAID: PaidRow[] = [
  pay('880077', '2026-11-02', 30_000, { insurance: '건강보험', noncovered: 0 }),
  pay('000881', '2026-11-02', 82_900, { insurance: '건강보험', noncovered: 70_000 }),
  pay('880078', '2026-11-02', 5_000, { insurance: '의료급여' }), // 진찰료만 받은 내원(처방 기록 없음)
  pay('880077', '2026-11-03', 10_000), // 보험구분 없음 → 환자 목록
]

const MONTH_PEOPLE: UisOwnedPeople = {
  span: NOV,
  owner: LOOSE(0),
  rows: [
    person('880077', { birth: '1990-01-01', sex: 'M', area: '서울 강남구 역삼동', insurance: '건강보험', room: '원장 A', isNew: true }),
    person('000881', { birth: '1985-05-05', sex: 'F', insurance: '건강보험', room: '원장 B' }),
    person('880078', { area: '부산 해운대구 우동', insurance: '자동차보험', room: '원장 A', isNew: true }),
    person('880079', { birth: '2001-03-04', sex: 'F', area: '서울 서초구 서초동', insurance: '산재', room: '원장 B', isNew: true }),
    person('880090', { birth: '1970-07-07', sex: 'M', area: '경기 성남시 분당구 정자동', insurance: '건강보험', isNew: true }), // 이 달 내원 없음
  ],
}

const MONTH_RX: UisOwnedRx = {
  ...NOV,
  owner: LOOSE(0),
  payload: {
    v: 1,
    rows: [
      { code: 'ES1', name: '체외충격파 1000타', qty: 10, amount: 500_000 },
      { code: 'XR9', name: 'X-ray', qty: 3, amount: 30_000 },
    ],
    total: 530_000,
  },
}

const baseParts = (): Parts => ({
  rxlog: BASE_RXLOG,
  paid: BASE_PAID,
  daysum: { '2026-11-02': [{ day: '2026-11-02', patients: 4, newPatients: 2 }] },
  dayppl: [MONTH_PEOPLE],
  rxqty: [MONTH_RX],
  codes: BASE_CODES,
})

const BASE_PATIENT_DAYS = [
  ['000881', '20261102', 1, null, 0, 0],
  ['880077', '20261102', 1, '20261102', 0, 1],
  ['880078', '20261102', 1, '20261102', 0, 1],
  ['000881', '20261103', 1, null, 1, 0],
  ['880077', '20261103', 1, '20261102', 0, 0],
  ['880079', '20261103', 1, '20261103', 0, 1],
]

describe('AC-11108.1 v8 모양 · parseStatsRows 통과 · from/to', () => {
  it('AC-11108.1: 합친 자료 → v: 8 · 도우미 답과 같은 열쇠(extra는 맨 위에 펼침) · 지금 parseStatsRows를 그대로 지난다', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.v).toBe(8)
    expect(Object.keys(data).sort()).toEqual(
      ['v', 'from', 'to', 'summary', 'days', 'patientDays', 'codes', 'rows', 'report', 'visits', 'people', 'doctors', 'doctorDays', 'pays', 'doses', 'sexes', 'dx', 'nonPays', 'stays'].sort(),
    )
    const read = parsed(data)
    expect(read.v).toBe(8)
    expect(read.patientDays).toEqual(BASE_PATIENT_DAYS)
    expect(read.extra?.stays).toEqual([])
  })

  it('AC-11108.1: from · to는 날을 덮는 모든 종류(날 종류 열쇠 · 환자 목록 덩어리 · 처방량 기간)의 처음 · 끝이고 YYYY-MM-DD다', () => {
    expect(built(snapshotOf(baseParts()))).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })

    const wide = built(
      snapshotOf({
        rxlog: [rx('880077', '2026-11-02', 'PT01')],
        paysum: { '2026-10-31': [paidRevenueRow('2026-10-31', [pay('880001', '2026-10-31', 1_000)])] },
        daysum: { '2026-12-01': [] }, // 합본이 덮은 빈 날도 덮은 날이다
        rxqty: [{ ...MONTH_RX, from: '2026-11-01', to: '2026-11-15' }],
      }),
    )
    expect(wide).toMatchObject({ from: '2026-10-31', to: '2026-12-01' })
    expect(wide.days).toEqual([['20261102', 1, 1, 0]])
    expect(() => parsed(wide)).not.toThrow()
  })

  it('AC-11108.1: 줄 안 날짜 칸(days · patientDays · rows · extra)은 모두 YYYYMMDD다', () => {
    const data = built(snapshotOf(baseParts()))
    const compact = /^\d{8}$/
    expect(data.days.every(([day]) => compact.test(day))).toBe(true)
    expect(data.patientDays.every(([, day, , first]) => compact.test(day) && (first === null || compact.test(first)))).toBe(true)
    expect(data.rows.every(([, day, , first]) => compact.test(day) && (first === null || compact.test(first)))).toBe(true)
    expect(data.visits.every(([, day]) => compact.test(day))).toBe(true)
    expect(data.people.every(([, birth]) => birth === null || compact.test(birth))).toBe(true)
  })

  it('AC-11108.1: 날을 덮는 것이 하나도 없으면(빈 창 · 처방 목록만) 만들지 않는다(null)', () => {
    expect(toStatsRows(snapshotOf({}))).toBeNull()
    expect(toStatsRows(snapshotOf({ codes: BASE_CODES }))).toBeNull()
  })
})

describe('AC-11108.2 · AC-11108.3 patientDays · newMark · first', () => {
  it('AC-11108.2: (차트, 날)은 처방 기록 ∪ 환자별 수납 ∪ 날 정해진 환자 목록 줄마다 한 줄 · receptions 1 · 날 없는 덩어리(생성기 기본)는 덩어리 안 첫 내원 날 하루만 newMark', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.patientDays).toEqual(BASE_PATIENT_DAYS)
  })

  it('AC-11108.2: first90은 처방 기록 초진이면서 그날 newMark가 아닐 때만 1이다', () => {
    const data = built(snapshotOf(baseParts()))
    const first90 = data.patientDays.filter(([, , , , f90]) => f90 === 1).map(([chart, day]) => [chart, day])
    expect(first90).toEqual([['000881', '20261103']]) // 880077 11-02 초진은 newMark 날이라 0
  })

  it('AC-11108.2: 한 달 덩어리(날 없음) + 하루 덩어리(span 하루) 겹침 — 하루 덩어리 줄은 그 날 patientDays가 되고, 신규 후보 둘이면 이른 날만 newMark', () => {
    const day: UisOwnedPeople = {
      span: { from: '2026-11-05', to: '2026-11-05' },
      owner: LOOSE(1),
      rows: [
        person('880077', { area: '서울 강남구 삼성동', insurance: '산재', room: '원장 B', isNew: true }),
        person('880100', { birth: '1999-09-09', sex: 'M', isNew: true }),
      ],
    }
    const data = built(snapshotOf({ ...baseParts(), dayppl: [MONTH_PEOPLE, day] }))
    const on5 = data.patientDays.filter(([, d]) => d === '20261105')
    expect(on5).toEqual([
      ['880077', '20261105', 1, '20261102', 0, 0], // 후보 11-02(한 달 덩어리) · 11-05(하루 덩어리) → 11-02만
      ['880100', '20261105', 1, '20261105', 0, 1],
    ])
    expect(data.patientDays.find(([chart, d]) => chart === '880077' && d === '20261102')?.[5]).toBe(1)
    expect(data.days.find(([d]) => d === '20261105')).toEqual(['20261105', 2, 2, 1])
    expect(() => parsed(data)).not.toThrow()
  })

  it('AC-11108.2 · AC-11108.3: 신규 후보 둘이면 이른 날 하루만 · 그보다 이른 내원이 있으면 first null · 덩어리 기간에 내원이 없으면 후보 없음', () => {
    const month: UisOwnedPeople = { span: NOV, owner: LOOSE(0), rows: [person('880200', { isNew: true })] }
    const late: UisOwnedPeople = {
      span: { from: '2026-11-20', to: '2026-11-20' },
      owner: LOOSE(1),
      rows: [person('880200', { isNew: true }), person('880300', { isNew: true })],
    }
    const october: UisOwnedPeople = { span: { from: '2026-10-01', to: '2026-10-31' }, owner: LOOSE(0), rows: [person('880400', { isNew: true })] }
    const parts: Parts = {
      paid: [pay('880200', '2026-11-10', 1_000), pay('880300', '2026-11-03', 1_000), pay('880400', '2026-11-02', 1_000)],
      dayppl: [month, late, october],
    }
    const data = built(snapshotOf(parts))
    expect(data.patientDays).toEqual([
      ['880400', '20261102', 1, null, 0, 0], // 10월 덩어리 기간에 내원이 없어 후보 없음
      ['880300', '20261103', 1, null, 0, 0], // newMark 11-20보다 이른 내원 → first null
      ['880200', '20261110', 1, '20261110', 0, 1], // 후보 11-10(한 달 덩어리 첫 내원) · 11-20(하루 덩어리) → 11-10만
      ['880200', '20261120', 1, '20261110', 0, 0],
      ['880300', '20261120', 1, null, 0, 1],
    ])
    expect(data.summary.noFirst).toBe(2)
    expect(() => parsed(data)).not.toThrow()

    // 덩어리 차례와 상관없이 같은 값(design.md §3-4)
    expect(built(snapshotOf({ ...parts, dayppl: [october, late, month] }))).toEqual(data)
  })

  it('AC-11108.3: first는 그 환자 newMark 날이고, newMark가 없으면 null · summary.noFirst = first가 null인 환자 수', () => {
    const data = built(snapshotOf(baseParts()))
    const firsts = new Map(data.patientDays.map(([chart, , , first]) => [chart, first]))
    expect(Object.fromEntries(firsts)).toEqual({ '000881': null, '880077': '20261102', '880078': '20261102', '880079': '20261103' })
    expect(data.summary.noFirst).toBe(1)
  })
})

describe('AC-11108.4 rows · codes', () => {
  it('AC-11108.4: rows는 처방 기록 (차트, 날, 사용자코드, first)이고 first는 patientDays와 같다', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.rows).toEqual([
      ['000881', '20261102', 'MT30', null],
      ['880077', '20261102', 'IN03', '20261102'],
      ['880077', '20261102', 'PT01', '20261102'],
      ['000881', '20261103', 'MT30', null],
      ['880077', '20261103', 'PT01', '20261102'],
      ['880079', '20261103', 'ES1', '20261103'],
      ['880079', '20261103', 'ZZ1', '20261103'],
    ])
  })

  it('AC-11108.4: 같은 (차트, 날, 코드)가 두 번 있어도 한 줄이다', () => {
    const twice = [rx('880077', '2026-11-02', 'PT01'), rx('880077', '2026-11-02', 'PT01')]
    expect(built(snapshotOf({ rxlog: twice })).rows).toEqual([['880077', '20261102', 'PT01', null]])
  })

  it('AC-11108.4: codes는 처방 목록 명칭 → 없는 코드는 처방 기록 처방명 → 처방량 처방명칭 → 코드 그대로', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.codes).toEqual([
      ['ES1', '체외충격파 1000타'], // 처방 기록 처방명 없음 → 처방량
      ['IN03', '관절강내주사'],
      ['MT30', '도수치료 30분'], // 처방 목록에 없음 → 처방 기록
      ['PT01', '물리치료 표층열'], // 처방 기록 '표층열'보다 처방 목록
      ['XR9', 'X-ray'],
      ['ZZ1', 'ZZ1'], // 이름이 어디에도 없음
    ])
  })
})

describe('AC-11108.5 days · summary', () => {
  it('AC-11108.5: 날 합계가 있는 날은 그 인원수 · 신규환자(visits = patients), 없는 날은 그날 patientDays 수 · newMark 수', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.days).toEqual([
      ['20261102', 4, 4, 2], // 날 합계
      ['20261103', 3, 3, 1], // patientDays
    ])
  })

  it('AC-11108.5: summary.visits · patients · newPatients = days 합 · noChart 0 · duplicate 0', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.summary).toEqual({ visits: 7, patients: 7, newPatients: 3, noChart: 0, duplicate: 0, noFirst: 1 })
  })

  it('AC-11108.5: 날 합계 인원 0인 날(휴진)은 0줄로 남고, 날 합계 줄이 없는 덮은 날은 patientDays로 센다', () => {
    const data = built(
      snapshotOf({
        paid: [pay('880077', '2026-11-03', 1_000)],
        daysum: { '2026-11-01': [{ day: '2026-11-01', patients: 0, newPatients: 0 }], '2026-11-03': [] },
      }),
    )
    expect(data.days).toEqual([
      ['20261101', 0, 0, 0],
      ['20261103', 1, 1, 0],
    ])
  })
})

describe('AC-11108.6 extra.visits · doctors', () => {
  it('AC-11108.6: (차트, 날)마다 time null · 보험 = 환자별 수납 → 환자 목록 · 진료의 = 그날 처방 기록 진료의(글자 차례 첫째) → 환자 목록 진료실', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.visits).toEqual([
      ['000881', '20261102', null, '건강보험', '원장 B'],
      ['880077', '20261102', null, '건강보험', '원장 A'],
      ['880078', '20261102', null, '의료급여', '원장 A'], // 환자별 수납 보험 · 처방 기록 없음 → 진료실
      ['000881', '20261103', null, '건강보험', '원장 B'], // 수납 없음 → 환자 목록 보험
      ['880077', '20261103', null, '건강보험', '원장 A'],
      ['880079', '20261103', null, '산재', '원장 A'], // 진료의 원장 B · 원장 A → 글자 차례 첫째
    ])
    expect(data.doctors).toEqual([
      ['원장 A', '원장 A'],
      ['원장 B', '원장 B'],
    ])
  })

  it('AC-11108.6: 그 날 날 정해진 환자 목록 줄이 날 없는 줄보다 먼저 · 다 없으면 null · 진료의 이름은 앞 40자', () => {
    const day: UisOwnedPeople = {
      span: { from: '2026-11-05', to: '2026-11-05' },
      owner: LOOSE(1),
      rows: [person('880077', { insurance: '산재', room: '원장 B' })],
    }
    const long = '원'.repeat(45)
    const data = built(
      snapshotOf({
        rxlog: [rx('880500', '2026-11-04', 'PT01', { doctor: long })],
        paid: [pay('880077', '2026-11-03', 1_000), pay('880600', '2026-11-04', 2_000)],
        dayppl: [MONTH_PEOPLE, day],
      }),
    )
    expect(data.visits).toEqual([
      ['880077', '20261103', null, '건강보험', '원장 A'], // 날 없는 줄(한 달 덩어리)
      ['880500', '20261104', null, null, '원'.repeat(40)],
      ['880600', '20261104', null, null, null], // 처방 기록 · 환자 목록 모두 없음
      ['880077', '20261105', null, '산재', '원장 B'], // 그 날 날 정해진 줄(하루 덩어리)
    ])
    expect(data.doctors).toEqual([
      ['원'.repeat(40), '원'.repeat(40)],
      ['원장 A', '원장 A'],
      ['원장 B', '원장 B'],
    ])
    expect(() => parsed(data)).not.toThrow()
  })
})

describe('AC-11108.7 extra.people · sexes', () => {
  it('AC-11108.7: visits에 나온 환자마다 한 줄 [차트, 생년월일 YYYYMMDD | null, 동네 | null] · [차트, M | F | null] — 내원 없는 환자는 없다', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.people).toEqual([
      ['000881', '19850505', null],
      ['880077', '19900101', '서울 강남구 역삼동'],
      ['880078', null, '부산 해운대구 우동'],
      ['880079', '20010304', '서울 서초구 서초동'],
    ])
    expect(data.sexes).toEqual([
      ['000881', 'F'],
      ['880077', 'M'],
      ['880078', null],
      ['880079', 'F'],
    ])
    expect(JSON.stringify(data)).not.toContain('880090')
  })

  it('AC-11108.7: 사람 값은 우선순위 높은 덩어리(원본 > 합본 · drop 큰 쪽 · made 늦은 쪽 · span 끝 늦은 쪽) 값, null은 다음 덩어리 값으로 채운다', () => {
    const chunks: UisOwnedPeople[] = [
      { span: NOV, owner: HAPBON(2, '2026-12-01 10:00'), rows: [person('880077', { birth: '1990-01-01', sex: 'F', area: 'H1동', insurance: '건강보험' })] },
      { span: { from: '2026-11-01', to: '2026-11-15' }, owner: HAPBON(1, '2026-12-05 09:00'), rows: [person('880077', { birth: '1991-02-02', area: 'H2동', insurance: '의료급여' })] },
      { span: { from: '2026-10-01', to: '2026-10-15' }, owner: LOOSE(0), rows: [person('880077', { sex: 'M', area: 'L1동' })] },
      { span: { from: '2026-10-01', to: '2026-10-31' }, owner: LOOSE(0), rows: [person('880077', { area: 'L2동' })] },
    ]
    const snapshot = snapshotOf({ paid: [pay('880077', '2026-11-02', 1_000)], dayppl: chunks })
    // 차례: L2(원본, 끝 10-31) > L1(원본, 끝 10-15) > H2(합본, 만든 때 늦음) > H1
    expect(peopleOf(snapshot).persons.get('880077')).toEqual({ birth: '1991-02-02', sex: 'M', area: 'L2동' })
    expect(peopleOf(snapshot).placeOf('880077', '2026-11-02')).toEqual({ insurance: '의료급여', room: null })
    const data = built(snapshot)
    expect(data.people).toEqual([['880077', '19910202', 'L2동']])
    expect(data.sexes).toEqual([['880077', 'M']])
    expect(built(snapshotOf({ paid: [pay('880077', '2026-11-02', 1_000)], dayppl: [...chunks].reverse() }))).toEqual(data)
  })
})

describe('AC-11108.8 pays · nonPays · doctorDays', () => {
  it('AC-11108.8: pays · nonPays는 (차트, 날)마다 총진료비 · 비급여(비급여 칸이 없으면 줄 없음), 환자별 수납이 없는 날은 줄이 없다', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.pays).toEqual([
      ['000881', '20261102', 82_900],
      ['880077', '20261102', 30_000],
      ['880078', '20261102', 5_000],
      ['880077', '20261103', 10_000],
    ])
    expect(data.nonPays).toEqual([
      ['000881', '20261102', 70_000],
      ['880077', '20261102', 0],
    ])
  })

  it('AC-11108.8: doctorDays = 총진료비를 그 (차트, 날)의 visits.doctor에 더한 (날, 원장님) 합 · doctor null은 더하지 않는다', () => {
    const data = built(snapshotOf({ ...baseParts(), paid: [...BASE_PAID, pay('880700', '2026-11-03', 9_000)] }))
    expect(data.doctorDays).toEqual([
      ['20261102', '원장 A', 35_000],
      ['20261102', '원장 B', 82_900],
      ['20261103', '원장 A', 10_000],
    ])
    expect(data.visits.find(([chart]) => chart === '880700')).toEqual(['880700', '20261103', null, null, null])
  })

  it('AC-11108.8: 같은 (차트, 날) 수납 줄이 둘이면 칸마다 더한다', () => {
    const data = built(snapshotOf({ paid: [pay('880077', '2026-11-02', 1_000, { noncovered: 300 }), pay('880077', '2026-11-02', 2_000)] }))
    expect(data.pays).toEqual([['880077', '20261102', 3_000]])
    expect(data.nonPays).toEqual([['880077', '20261102', 300]])
  })
})

describe('AC-11108.9 1단계 빈 칸 · report', () => {
  it('AC-11108.9: doses · dx · stays는 빈 배열 · report daily [to, to−1] · monthly [달(to), 앞 달]은 history_unsupported', () => {
    const data = built(snapshotOf(baseParts()))
    expect(data.doses).toEqual([])
    expect(data.dx).toEqual([])
    expect(data.stays).toEqual([])
    const no = (period: string) => ({ ok: false, period, reason: 'history_unsupported' })
    expect(data.report).toEqual({ daily: [no('2026-11-30'), no('2026-11-29')], monthly: [no('2026-11'), no('2026-10')] })
  })
})

describe('AC-11108.10 70만 줄 한도', () => {
  it('AC-11108.10: 처방 기록 줄이 70만 줄을 넘으면 만들지 않고 E-UIS-MERGE-BIG', () => {
    const row = rx('880077', '2026-11-02', 'PT01')
    const snapshot = snapshotOf({})
    snapshot.days.rxlog['2026-11-02'] = new Array<RxlogRow>(700_001).fill(row)
    expect(toStatsRows(snapshot)).toEqual({ ok: false, code: 'E-UIS-MERGE-BIG' })
  })

  it('AC-11108.10: (차트, 날)이 70만 줄을 넘어도 E-UIS-MERGE-BIG', { timeout: 30_000 }, () => {
    const rows = Array.from({ length: 700_001 }, (_, i) => pay(String(i), '2026-11-02', 1))
    expect(toStatsRows(snapshotOf({ paid: rows }))).toEqual({ ok: false, code: 'E-UIS-MERGE-BIG' })
  })
})

describe('AC-11103.6 이름 없음', () => {
  it('AC-11103.6: 처방 기록 수진자명은 StatsRowsData 어디에도 없다', () => {
    const text = JSON.stringify(built(snapshotOf(baseParts())))
    for (const name of FAKE_TEXTS.slice(0, 3)) expect(text).not.toContain(name)
  })
})

describe('peopleOf · derivePatientDays (합본 쓰기 · 저장 계획이 같은 셈을 씀)', () => {
  it('AC-11108.2: derivePatientDays는 (차트, 날)마다 first · first90 · newMark · 보험 · 진료의를 날 차례(같은 날은 차트 차례)로 준다', () => {
    const lines = derivePatientDays(snapshotOf(baseParts()))
    const expected: UisPatientDay[] = [
      { chart: '000881', day: '2026-11-02', first: null, first90: false, newMark: false, insurance: '건강보험', doctor: '원장 B' },
      { chart: '880077', day: '2026-11-02', first: '2026-11-02', first90: false, newMark: true, insurance: '건강보험', doctor: '원장 A' },
      { chart: '880078', day: '2026-11-02', first: '2026-11-02', first90: false, newMark: true, insurance: '의료급여', doctor: '원장 A' },
      { chart: '000881', day: '2026-11-03', first: null, first90: true, newMark: false, insurance: '건강보험', doctor: '원장 B' },
      { chart: '880077', day: '2026-11-03', first: '2026-11-02', first90: false, newMark: false, insurance: '건강보험', doctor: '원장 A' },
      { chart: '880079', day: '2026-11-03', first: '2026-11-03', first90: false, newMark: true, insurance: '산재', doctor: '원장 A' },
    ]
    expect(lines).toEqual(expected)
  })

  it('AC-11108.3: peopleOf는 사람 값 · (차트, 날) 보험 · 진료실 · newMark 날 · first를 준다', () => {
    const people = peopleOf(snapshotOf(baseParts()))
    expect(people.persons.get('880090')).toEqual({ birth: '1970-07-07', sex: 'M', area: '경기 성남시 분당구 정자동' })
    expect(people.placeOf('880078', '2026-11-02')).toEqual({ insurance: '자동차보험', room: '원장 A' })
    expect(people.placeOf('999999', '2026-11-02')).toEqual({ insurance: null, room: null })
    expect(Object.fromEntries(people.newMark)).toEqual({ '880077': '2026-11-02', '880078': '2026-11-02', '880079': '2026-11-03' })
    expect(Object.fromEntries(people.first)).toEqual({ '000881': null, '880077': '2026-11-02', '880078': '2026-11-02', '880079': '2026-11-03' })
  })

  it('AC-11108.1: 줄 · 덩어리 · 날 열쇠 차례를 바꿔도 같은 StatsRowsData다', () => {
    const parts = baseParts()
    const day: UisOwnedPeople = { span: { from: '2026-11-05', to: '2026-11-05' }, owner: LOOSE(1), rows: [person('880100', { isNew: true })] }
    const forward = snapshotOf({ ...parts, dayppl: [MONTH_PEOPLE, day] })
    const backward = snapshotOf({
      ...parts,
      rxlog: [...BASE_RXLOG].reverse(),
      paid: [...BASE_PAID].reverse(),
      dayppl: [day, { ...MONTH_PEOPLE, rows: [...MONTH_PEOPLE.rows].reverse() }],
      codes: [...BASE_CODES].reverse(),
    })
    expect(built(backward)).toEqual(built(forward))
  })
})

describe('AC-11108.1 · AC-11109.4 from · to = 창 메모리 합친 범위(한 함수)', () => {
  // 1월에 11월 처방 기록 + 12월 처방량만 넣은 창: Worker 통계 메모리 범위(from · to)와 화면이 받는 coverage().range가 같아야
  // 지난달(12월) 보드를 Worker가 답하는지 화면이 똑같이 안다
  it('AC-11108.1 · AC-11109.4: 11월 처방 기록 + 12월 처방량만 → from · to = coverage().range = 11-01 ~ 12-31', () => {
    const store = emptyUisStore().add(
      settleMergeBatch([
        { status: 'read', read: { kind: 'rxlog', covered: NOV, rows: [rx('880077', '2026-11-02', 'PT01')] } },
        { status: 'read', read: { kind: 'rxqty', span: { from: '2026-12-01', to: '2026-12-31', unit: 'month' }, payload: MONTH_RX.payload } },
      ]).drop,
    )
    const data = built(store.snapshot())
    expect({ from: data.from, to: data.to }).toStrictEqual(store.coverage().range)
    expect(data).toMatchObject({ from: '2026-11-01', to: '2026-12-31' })
  })
})
