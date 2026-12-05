import { describe, expect, it } from 'vitest'
import type { DoctorRow, DoctorsView } from '@/types/stats'
import { NO_DOCTOR, doctorAmountsKnown, doctorShareText, doctorStats, formatDoctors, type DoctorInput } from './doctorStats'

// 접수 줄·금액·원장님 이름은 모두 지어낸 값이다. p = 메모리 번호(차트번호 없으면 -1)
const FROM = '2026-11-01'
const TO = '2026-11-30'
const at = (p: number, d: string, doc: string | null) => ({ p, d, doc })
// 환자·날 진료비 총액(도우미 pays, d = 수납일)
const pay = (p: number, d: string, amount: number) => ({ p, d, amount })

function input(over: Partial<DoctorInput>): DoctorInput {
  return { from: FROM, to: TO, visits: [], first: new Map(), doctors: new Map(), pays: [], ...over }
}

function tableOf(view: DoctorsView) {
  if (view.kind !== 'table') throw new Error('표가 아니에요')
  return view
}

// 원장님 둘(김가상 D1 · 이름 없는 D2, 접수가 없는 박가상 D3는 표에 없다)과 진료의 없는 접수.
// 매출은 환자·날 진료비를 그날 그 환자 접수 원장님에게 더한다(AC-10009.2)
const CLINIC = input({
  visits: [
    at(1, '2026-11-02', 'D1'), // 1번 첫 내원 → D1 신환
    at(1, '2026-11-09', 'D1'),
    at(2, '2026-11-03', 'D1'), // 2번은 첫 내원이 D2에게 받은 날이라 D1 신환이 아니다
    at(2, '2026-11-05', 'D2'),
    at(3, '2026-11-06', 'D2'), // 옛 환자
    at(4, '2026-11-07', 'D2'), // D2 신환
    at(-1, '2026-11-04', 'D1'), // 차트번호 없는 접수도 내원에 든다
    at(5, '2026-11-08', null), // 진료의 미지정
    at(1, '2026-10-30', 'D1'), // 기간 밖
  ],
  first: new Map([
    [1, '2026-11-02'],
    [2, '2026-11-05'],
    [3, '2025-01-01'],
    [4, '2026-11-07'],
  ]),
  doctors: new Map([
    ['D1', '김가상'],
    ['D2', null],
    ['D3', '박가상'],
  ]),
  pays: [
    pay(1, '2026-11-02', 100_000), // 1번 11/2 접수 D1
    pay(2, '2026-11-03', 50_001), // 2번 11/3 접수 D1
    pay(2, '2026-11-05', 70_000), // 2번 11/5 접수 D2
    pay(3, '2026-11-06', -5_000), // 환불도 그대로 더한다(3번 11/6 접수 D2)
    pay(6, '2026-11-04', 30_000), // 그날 접수 줄이 없는 환자 → 진료의 미지정
    pay(1, '2026-10-31', 99_999), // 기간 밖
  ],
})

const pick = (row: DoctorRow) => [row.label, row.patients, row.newPatients, row.visits, row.amount, row.perVisit]

describe('AC-2705.1 진료의마다 실환자·신환·내원', () => {
  it('AC-2705.1: 실환자 = 서로 다른 환자, 신환 = 첫 내원일이 그 진료의 접수 날 중 하루, 내원 = 접수 건수(차트번호 없는 접수 포함), 진료의 없는 접수는 진료의 미지정', () => {
    const { rows } = tableOf(doctorStats(CLINIC))
    expect(rows.map((row) => [row.label, row.patients, row.newPatients, row.visits])).toEqual([
      ['D2', 3, 2, 3],
      ['김가상', 2, 1, 4],
      [NO_DOCTOR, 1, 0, 1],
    ])
    expect(NO_DOCTOR).toBe('진료의 미지정')
  })
})

describe('AC-2705.2 매출과 비중', () => {
  it('AC-2705.2·AC-10009.2: 매출은 기간 안 환자·날 진료비를 그날 접수 원장님에게 더한 합이고 비중은 진료의 매출 ÷ 합계 매출이다', () => {
    const { rows, total } = tableOf(doctorStats(CLINIC))
    expect(rows.map((row) => [row.label, row.amount])).toEqual([
      ['D2', 65_000],
      ['김가상', 150_001],
      [NO_DOCTOR, 30_000],
    ])
    expect(total.amount).toBe(245_001)
    expect(rows[0].share).toBeCloseTo(65_000 / 245_001, 12)
    expect(rows.map((row) => doctorShareText(row.share))).toEqual(['26.5%', '61.2%', '12.2%'])
  })

  it.each<[number | null, string]>([
    [null, '–'],
    [0, '0.0%'],
    [1 / 3, '33.3%'],
    [2 / 3, '66.7%'],
    [0.5485, '54.9%'],
    [1, '100.0%'],
  ])('AC-2705.2: 비중 %d → %s', (share, text) => {
    expect(doctorShareText(share)).toBe(text)
  })

  it('AC-2705.2: 합계 매출이 0이면 비중은 없다(–)', () => {
    const view = tableOf(
      doctorStats(input({ visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', 'D2')], doctors: new Map([['D1', '김가상'], ['D2', '이가상']]) })),
    )
    expect(view.rows.every((row) => row.share === null)).toBe(true)
    expect(view.total.share).toBeNull()
  })
})

describe('AC-10009.2 원장님별 매출은 접수 원장님 기준', () => {
  const DOCTORS = new Map<string, string | null>([
    ['D1', '김가상'],
    ['D2', '이가상'],
  ])

  it('AC-10009.2: 같은 환자·같은 날 접수 줄이 둘이면 진료비는 null이 아닌 가장 작은 진료의 코드 한 분에게만 더한다(내원은 줄마다 센다)', () => {
    const view = tableOf(
      doctorStats(
        input({
          doctors: DOCTORS,
          visits: [
            at(1, '2026-11-02', 'D2'),
            at(1, '2026-11-02', 'D1'), // 같은 날 D2·D1 → D1
            at(2, '2026-11-03', null),
            at(2, '2026-11-03', 'D2'), // null은 건너뛰고 D2
          ],
          pays: [pay(1, '2026-11-02', 10_000), pay(2, '2026-11-03', 4_000)],
        }),
      ),
    )
    expect(view.rows.map(pick)).toEqual([
      ['이가상', 2, 0, 2, 4_000, 2_000],
      ['김가상', 1, 0, 1, 10_000, 10_000],
      [NO_DOCTOR, 1, 0, 1, 0, 0],
    ])
    expect(pick(view.total)).toEqual(['합계', 2, 0, 4, 14_000, 3_500])
  })

  it('AC-10009.2: 건당 진료비 = 그 원장님 매출 ÷ 그 원장님 접수 건수(원 미만 버림)', () => {
    const view = tableOf(
      doctorStats(
        input({
          doctors: DOCTORS,
          visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', 'D1'), at(3, '2026-11-02', 'D1'), at(4, '2026-11-03', 'D2')],
          pays: [pay(1, '2026-11-02', 10_000), pay(2, '2026-11-02', 10_000), pay(3, '2026-11-02', 10_001), pay(4, '2026-11-03', 7_000)],
        }),
      ),
    )
    expect(view.rows.map((row) => [row.label, row.amount, row.perVisit])).toEqual([
      ['김가상', 30_001, 10_000],
      ['이가상', 7_000, 7_000],
    ])
  })

  it('AC-10009.2: 진료비는 같은 날(수납일 = 접수일)의 그 환자 접수 줄만 본다 — 다른 날 접수·차트번호 없는 접수의 원장님은 쓰지 않는다', () => {
    const view = tableOf(
      doctorStats(
        input({
          doctors: DOCTORS,
          visits: [at(1, '2026-11-02', 'D2'), at(1, '2026-11-03', 'D1'), at(-1, '2026-11-04', 'D1')],
          pays: [pay(1, '2026-11-03', 9_000), pay(1, '2026-11-04', 1_000)], // 11/4는 1번 접수 줄이 없다 → 미지정
        }),
      ),
    )
    expect(view.rows.map((row) => [row.label, row.amount])).toEqual([
      ['김가상', 9_000],
      ['이가상', 0],
      [NO_DOCTOR, 1_000],
    ])
  })

  it('AC-10009.2: 금액 줄이 없는 답(pays null, 도우미 0.11.0 미만)이면 매출은 0, 건당 진료비·비중은 null(모름)이고 doctorAmountsKnown이 false다', () => {
    const view = tableOf(doctorStats({ ...CLINIC, pays: null }))
    expect(view.rows.map((row) => [row.label, row.visits, row.amount, row.perVisit, row.share])).toEqual([
      ['D2', 3, 0, null, null],
      ['김가상', 4, 0, null, null],
      [NO_DOCTOR, 1, 0, null, null],
    ])
    expect(pick(view.total)).toEqual(['합계', 5, 3, 8, 0, null])
    expect(view.total.share).toBeNull()
    expect(doctorAmountsKnown(view)).toBe(false)
  })

  it('AC-10009.2: 금액 줄이 있으면 doctorAmountsKnown이 true다(매출 합이 0이어도, 옛 저장본의 표도)', () => {
    expect(doctorAmountsKnown(tableOf(doctorStats(CLINIC)))).toBe(true)
    const zero = tableOf(doctorStats(input({ visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', 'D2')], pays: [] })))
    expect(doctorAmountsKnown(zero)).toBe(true)
    // 옛 셈(수납 진료의)으로 저장된 표: 매출만 있는 원장님 줄(내원 0)은 건당 진료비가 null이어도 합계 내원이 있어 매출을 안다
    const row = (label: string, visits: number, amount: number, perVisit: number | null): DoctorRow => ({ label, patients: visits, newPatients: 0, visits, amount, perVisit, share: null })
    expect(doctorAmountsKnown({ kind: 'table', rows: [row('김가상', 2, 2_000, 1_000), row('박가상', 0, 1_000, null)], total: row('합계', 2, 3_000, 1_500) })).toBe(true)
  })
})

describe('AC-2705.3 진료의 이름과 줄 차례', () => {
  it('AC-2705.3: 이름은 doctors의 이름, 없으면 코드, 코드도 없으면 진료의 미지정. 실환자가 큰 차례(같으면 이름 차례), 접수 없이 매출만 있는 줄은 진료의 미지정이다', () => {
    const view = tableOf(
      doctorStats(
        input({
          visits: [at(1, '2026-11-02', 'D9'), at(2, '2026-11-02', 'D1'), at(3, '2026-11-02', null)],
          doctors: new Map([
            ['D1', '이가상'],
            ['D9', ''],
            ['D4', '김가상'],
          ]),
          pays: [pay(2, '2026-11-02', 2_000), pay(4, '2026-11-02', 1_000)],
        }),
      ),
    )
    expect(view.rows.map(pick)).toEqual([
      ['D9', 1, 0, 1, 0, 0],
      ['이가상', 1, 0, 1, 2_000, 2_000],
      [NO_DOCTOR, 1, 0, 1, 1_000, 1_000],
    ])
  })
})

describe('AC-2705.4 합계 줄', () => {
  it('AC-2705.4: 실환자·신환은 기간 전체의 서로 다른 환자(두 진료의에게 받은 분은 한 번), 내원·매출은 줄의 합', () => {
    const { rows, total } = tableOf(doctorStats(CLINIC))
    expect(pick(total)).toEqual(['합계', 5, 3, 8, 245_001, 30_625])
    expect(rows.reduce((sum, row) => sum + row.patients, 0)).toBe(6) // 2번 환자가 두 줄에 든다
    expect(total.share).toBe(1)
  })
})

describe('AC-2705.5 진료의가 하나 이하', () => {
  it.each<[string, Partial<DoctorInput>, DoctorsView['kind']]>([
    ['접수·매출 모두 한 분', { visits: [at(1, '2026-11-02', 'D1')], pays: [pay(1, '2026-11-02', 1_000)] }, 'single'],
    ['한 분 + 진료의 없는 접수', { visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', null)] }, 'single'],
    ['접수도 매출도 없음', {}, 'single'],
    ['접수 없는 환자의 매출(진료의 미지정)', { visits: [at(1, '2026-11-02', 'D1')], pays: [pay(2, '2026-11-02', 1_000)] }, 'single'],
    ['금액 줄이 없는 답(pays null)', { visits: [at(1, '2026-11-02', 'D1')], pays: null }, 'single'],
    ['접수만 두 분', { visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', 'D2')] }, 'table'],
    ['금액 줄이 없어도 접수가 두 분', { visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', 'D2')], pays: null }, 'table'],
  ])('AC-2705.5: %s → %s', (_name, over, kind) => {
    expect(doctorStats(input(over)).kind).toBe(kind)
  })
})

describe('AC-2705.6 1인당 진료비', () => {
  it('AC-2705.6: 매출 ÷ 내원 건수의 원 미만을 버리고 합계 줄은 합계 매출 ÷ 합계 내원', () => {
    const { rows, total } = tableOf(doctorStats(CLINIC))
    expect(rows.map((row) => row.perVisit)).toEqual([21_666, 37_500, 30_000]) // 65,000 ÷ 3 = 21,666.6… · 150,001 ÷ 4 = 37,500.25
    expect(total.perVisit).toBe(30_625) // 245,001 ÷ 8 = 30,625.125
  })

  it('AC-2705.6: 환불로 매출이 음수여도 원 미만만 버린다(0 쪽으로)', () => {
    const { rows } = tableOf(
      doctorStats(
        input({
          visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', 'D1'), at(3, '2026-11-02', 'D2'), at(4, '2026-11-02', 'D2')],
          doctors: new Map([
            ['D1', '김가상'],
            ['D2', '이가상'],
          ]),
          pays: [pay(1, '2026-11-02', 1_001), pay(3, '2026-11-02', -1_001)],
        }),
      ),
    )
    expect(rows.map((row) => [row.label, row.perVisit])).toEqual([
      ['김가상', 500],
      ['이가상', -500],
    ])
  })
})

describe('AC-2707.2 원장님별 표 복사 글', () => {
  it('AC-2707.2·AC-4109.2: 첫 줄·빈 줄·머리 줄(건당 진료비), 줄마다 같은 칸(천 단위 쉼표, 단위 글자 없음), 마지막 합계 줄', () => {
    const text = formatDoctors('가상정형외과', '최근 30일', tableOf(doctorStats(CLINIC)))
    expect(text.split('\n')).toEqual([
      '가상정형외과 원장님별 (최근 30일)',
      '',
      '원장님\t실환자\t신환\t내원\t매출\t건당 진료비\t비중',
      'D2\t3\t2\t3\t65,000\t21,666\t26.5%',
      '김가상\t2\t1\t4\t150,001\t37,500\t61.2%',
      '진료의 미지정\t1\t0\t1\t30,000\t30,000\t12.2%',
      '합계\t5\t3\t8\t245,001\t30,625\t100%',
    ])
  })

  it('AC-2707.2: 합계 매출이 0이면 비중 칸은 –다', () => {
    const view = tableOf(
      doctorStats(input({ visits: [at(1, '2026-11-02', 'D1'), at(2, '2026-11-02', 'D2')], doctors: new Map([['D1', '김가상'], ['D2', '이가상']]) })),
    )
    const lines = formatDoctors('가상정형외과', '최근 7일', view).split('\n')
    expect(lines.slice(3)).toEqual(['김가상\t1\t0\t1\t0\t0\t–', '이가상\t1\t0\t1\t0\t0\t–', '합계\t2\t0\t2\t0\t0\t–'])
  })

  it('AC-2707.2·AC-10009.2: 금액 줄이 없는 답이면 매출·건당 진료비·비중 칸이 모두 –다(0원으로 적지 않는다)', () => {
    const lines = formatDoctors('가상정형외과', '최근 30일', tableOf(doctorStats({ ...CLINIC, pays: null }))).split('\n')
    expect(lines.slice(3)).toEqual(['D2\t3\t2\t3\t–\t–\t–', '김가상\t2\t1\t4\t–\t–\t–', '진료의 미지정\t1\t0\t1\t–\t–\t–', '합계\t5\t3\t8\t–\t–\t–'])
  })
})
