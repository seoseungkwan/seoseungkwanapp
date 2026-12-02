import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
import type { DoctorLines, DoctorRxView, DoseLine, Per, RxInterval } from '@/types/stats'
import { doctorRx, type DoctorRxInput } from './doctorRx'

// 환자 번호·날짜·진료의 코드·이름·처방 코드·양은 모두 지어낸 값이다. p = 메모리 환자 번호(차트번호 없으면 -1).
// 2026-11-01은 일요일, 2026-11-02는 월요일이다(week 칸: 0 = 월 … 6 = 일)
const FROM = '2026-11-01'
const TO = '2026-11-30'
const END = '2027-03-31'
const DOCTORS = new Map<string, string | null>([
  ['DA', '가원장'],
  ['DB', '나원장'],
  ['DC', null],
])
const INJ: RxGroupDef = { id: 'g-inj', codes: ['inj1', 'INJ2'] }
const MAN: RxGroupDef = { id: 'g-man', codes: ['MAN1', 'MAN2'] }
const SHK: RxGroupDef = { id: 'g-shk', codes: ['SHK1'], out: ['XOUT'] }
const NO_LINES: DoctorLines = { fresh: [], dose: [] }

const at = (p: number, d: string, doc: string | null) => ({ p, d, doc })
const rx = (patient: number, date: string, ...codes: string[]) => codes.map((rxCode) => ({ patient, date, rxCode }))
const fresh = (patient: number, date: string, firstVisit = true) => ({ patient, date, firstVisit })
const dose = (p: number, d: string, code: string, qty: number): DoseLine => ({ p, d, code, qty })

// [환자, 날, 진료의(undefined = 접수 줄 없음), ...그날 처방]
type Seen = [number, string, string | null | undefined, ...string[]]
function clinic(seen: Seen[]): Pick<DoctorRxInput, 'visits' | 'rows'> {
  const visits: DoctorRxInput['visits'][number][] = []
  const rows: DoctorRxInput['rows'][number][] = []
  for (const [p, d, doc, ...codes] of seen) {
    if (doc !== undefined) visits.push(at(p, d, doc))
    rows.push(...rx(p, d, ...codes))
  }
  return { visits, rows }
}

function input(over: Partial<DoctorRxInput>): DoctorRxInput {
  return {
    from: FROM,
    to: TO,
    end: END,
    rows: [],
    visits: [],
    days: [],
    doctors: DOCTORS,
    groups: [INJ, MAN, SHK],
    doses: null,
    lines: NO_LINES,
    ...over,
  }
}

function ready(view: DoctorRxView) {
  if (view.kind !== 'ready') throw new Error('ready가 아니에요')
  return view
}

// 원장님 이름 → 값(차례와 상관없이 견주려고)
const named = <T>(view: { doctors: string[] }, per: readonly T[]) => Object.fromEntries(view.doctors.map((name, i) => [name, per[i]]))
const intervalOf = (view: { doctors: string[] }, cell: RxInterval) => ({
  counted: named(view, cell.counted),
  d7: named(view, cell.d7),
  d14: named(view, cell.d14),
  d30: named(view, cell.d30),
  days: named(view, cell.days),
})
const zeros = (n: number): Per => new Array<number>(n).fill(0)

describe('AC-9901.1 환자·날마다 원장님', () => {
  it('AC-9901.1: 같은 날 접수 줄 둘이면 null 아닌 가장 작은 코드, 진료의 없거나 접수 줄 없는 날은 진료의 미지정, p = -1 접수는 쓰지 않는다', () => {
    const view = ready(
      doctorRx(
        input({
          visits: [
            at(1, '2026-11-03', 'DB'),
            at(1, '2026-11-03', 'DA'), // 같은 날 DB·DA → DA
            at(2, '2026-11-04', 'DB'),
            at(3, '2026-11-05', null),
            at(3, '2026-11-05', 'DB'), // null은 건너뛰고 DB
            at(4, '2026-11-06', null), // 진료의 없음 → 미지정
            at(-1, '2026-11-03', 'DC'), // 차트번호 없는 접수는 어디에도 안 쓴다
            at(-1, '2026-11-07', 'DA'),
          ],
          rows: [...rx(1, '2026-11-03', 'INJ1'), ...rx(5, '2026-11-07', 'MAN1'), ...rx(-1, '2026-11-08', 'INJ1')], // 5번은 진료 줄만 → 미지정
        }),
      ),
    )
    expect(view.doctors).toEqual(['나원장', '진료의 미지정', '가원장'])
    expect(view.visits.sum).toEqual([2, 2, 1])
  })

  it('AC-9901.1: 차트번호 없는 접수의 다른 진료의 코드는 원장님 수에 들지 않는다', () => {
    const view = doctorRx(input({ visits: [at(1, '2026-11-03', 'DA'), at(-1, '2026-11-04', 'DB')] }))
    expect(view).toEqual({ kind: 'one' })
  })
})

describe('AC-9901.2 맞은 묶음·맞은 줄', () => {
  it('AC-9901.2: 묶음은 groupMatches(대소문자 무시·빼는 처방·조건 처방)이고 같은 열쇠 묶음은 앞 것만 쓴다', () => {
    const cond: RxGroupDef = { id: 'g-cond', codes: ['C1', 'C2'], cond: [{ code: 'C1', unless: ['C9'] }] }
    const view = ready(
      doctorRx(
        input({
          groups: [INJ, cond, SHK, { id: 'g-inj', codes: ['ZZZ'] }],
          ...clinic([
            [1, '2026-11-03', 'DA', 'INJ1'], // 정의는 inj1 → 맞음
            [2, '2026-11-03', 'DA', 'zzz'], // 뒤 g-inj 정의는 쓰지 않는다
            [3, '2026-11-04', 'DB', 'SHK1', 'XOUT'], // 빼는 처방
            [4, '2026-11-04', 'DB', 'shk1'],
            [5, '2026-11-05', 'DB', 'C1', 'C9'], // 조건 처방으로 막힘
            [6, '2026-11-05', 'DB', 'C1'],
            [7, '2026-11-06', 'DA', 'C2', 'C9'], // C2는 조건 없음
          ]),
        }),
      ),
    )
    expect(view.compare.map((group) => group.key)).toEqual(['g-inj', 'g-cond', 'g-shk'])
    expect(view.bases.map((base) => base.key)).toEqual(['g-inj', 'g-cond', 'g-shk'])
    expect(view.compare.map((group) => named(view, group.counts.sum))).toEqual([
      { 가원장: 1, 나원장: 0 },
      { 가원장: 1, 나원장: 1 },
      { 가원장: 0, 나원장: 1 },
    ])
  })

  it('AC-9901.2: 만든 줄은 그날 처방 코드 중 줄 코드가 하나라도 있으면(대소문자 무시) 맞은 줄이다', () => {
    const view = ready(
      doctorRx(
        input({
          lines: { fresh: [], dose: [{ name: '줄', codes: ['abc', 'DEF'] }] },
          doses: [],
          ...clinic([
            [1, '2026-11-03', 'DA', 'ABC'],
            [2, '2026-11-03', 'DA', 'def', 'XYZ'],
            [3, '2026-11-04', 'DB', 'XYZ'],
            [4, '2026-11-04', 'DB', 'ABC', 'DEF'], // 둘 다 있어도 한 건
          ]),
        }),
      ),
    )
    expect(named(view, view.dose[0]!.n.sum)).toEqual({ 가원장: 2, 나원장: 1 })
  })
})

describe('AC-9901.3 원장님 차례와 진료 건', () => {
  it('AC-9901.3: 진료 건 = 기간 안(끝 날 포함) 접수 줄 또는 진료 줄이 있는 환자·날 수, 많은 차례·같으면 이름 차례, 이름이 없으면 코드', () => {
    const view = ready(
      doctorRx(
        input({
          ...clinic([
            [1, '2026-11-01', 'DA', 'INJ1', 'MAN1'], // 기간 첫날, 처방 둘이어도 한 건
            [2, '2026-11-30', 'DA'], // 기간 끝 날도 든다
            [3, '2026-11-15', 'DA'],
            [3, '2026-11-15', 'DA'], // 같은 날 접수 줄 둘 → 한 건
            [4, '2026-11-10', 'DC'],
            [5, '2026-11-11', 'DC'],
            [6, '2026-11-12', 'DB'],
            [7, '2026-11-13', 'DB'],
            [1, '2026-10-31', 'DA', 'INJ1'], // 기간 앞
            [1, '2026-12-01', 'DA', 'INJ1'], // 기간 뒤
          ]),
        }),
      ),
    )
    expect(view.doctors).toEqual(['가원장', 'DC', '나원장'])
    expect(view.visits.sum).toEqual([3, 2, 2])
  })
})

describe('AC-9901.4 원장님이 한 분이면 one', () => {
  it('AC-9901.4: 기간 안 접수 줄의 null 아닌 진료의 코드가 하나 이하면 { kind: one }', () => {
    const view = doctorRx(
      input({
        ...clinic([
          [1, '2026-11-03', 'DA', 'INJ1'],
          [2, '2026-11-04', null, 'INJ1'],
          [3, '2026-10-31', 'DB', 'INJ1'], // 기간 밖 다른 원장님은 세지 않는다
          [4, '2026-12-01', 'DB'],
        ]),
      }),
    )
    expect(view).toEqual({ kind: 'one' })
    expect(doctorRx(input({}))).toEqual({ kind: 'one' })
  })

  it('AC-9901.4: 둘 이상이면 ready', () => {
    const view = doctorRx(input({ visits: [at(1, '2026-11-03', 'DA'), at(2, '2026-11-04', 'DB')] }))
    expect(view.kind).toBe('ready')
  })
})

describe('AC-9901.5 칸 셋: 기간 합·요일·달', () => {
  it('AC-9901.5: week는 월~일 일곱 칸, month는 기간에 걸친 달마다(가운데 빈 달도) YYYY-MM 열쇠', () => {
    const view = ready(
      doctorRx(
        input({
          from: '2026-10-30',
          to: '2026-12-02',
          ...clinic([
            [1, '2026-10-30', 'DA', 'INJ1'], // 금요일
            [2, '2026-12-01', 'DB', 'INJ1'], // 화요일
          ]),
        }),
      ),
    )
    expect(view.doctors).toEqual(['가원장', '나원장'])
    const week = Array.from({ length: 7 }, () => zeros(2))
    week[4] = [1, 0]
    week[1] = [0, 1]
    expect(view.visits).toEqual({
      sum: [1, 1],
      week,
      month: [
        { key: '2026-10', value: [1, 0] },
        { key: '2026-11', value: [0, 0] },
        { key: '2026-12', value: [0, 1] },
      ],
    })
    // 기준 날 칸도 같은 날로 나눈다
    expect(view.bases[0]!.base).toEqual(view.visits)
  })

  it('AC-9901.5: 한 달 안 기간이면 달 칸은 하나', () => {
    const view = ready(doctorRx(input({ visits: [at(1, '2026-11-03', 'DA'), at(2, '2026-11-04', 'DB')] })))
    expect(view.visits.month.map((cell) => cell.key)).toEqual(['2026-11'])
    expect(view.visits.week).toHaveLength(7)
  })
})

describe('AC-9901.6 기준 묶음 받은 날 함께 받은 치료', () => {
  const view = ready(
    doctorRx(
      input({
        ...clinic([
          [1, '2026-11-03', 'DA', 'INJ1', 'MAN1'],
          [2, '2026-11-03', 'DA', 'INJ1', 'MAN2', 'SHK1'], // 두 묶음 함께 → 두 칸
          [3, '2026-11-04', 'DB', 'INJ2'],
          [4, '2026-11-05', 'DB', 'INJ1', 'SHK1', 'XOUT'], // SHK는 빼는 처방으로 안 맞음 → 주사만
          [5, '2026-11-05', 'DB', 'MAN1'],
        ]),
      }),
    ),
  )

  it('AC-9901.6: 기준 묶음마다 base·함께(불러온 차례, 기준 뺌)·only', () => {
    expect(view.bases.map((base) => [base.key, base.with])).toEqual([
      ['g-inj', ['g-man', 'g-shk']],
      ['g-man', ['g-inj', 'g-shk']],
      ['g-shk', ['g-inj', 'g-man']],
    ])
    const inj = view.bases[0]!
    expect(named(view, inj.base.sum)).toEqual({ 가원장: 2, 나원장: 2 })
    expect(inj.withCounts.map((split) => named(view, split.sum))).toEqual([
      { 가원장: 2, 나원장: 0 },
      { 가원장: 1, 나원장: 0 },
    ])
    expect(named(view, inj.only.sum)).toEqual({ 가원장: 0, 나원장: 2 })

    const man = view.bases[1]!
    expect(named(view, man.base.sum)).toEqual({ 가원장: 2, 나원장: 1 })
    expect(man.withCounts.map((split) => named(view, split.sum))).toEqual([
      { 가원장: 2, 나원장: 0 },
      { 가원장: 1, 나원장: 0 },
    ])
    expect(named(view, man.only.sum)).toEqual({ 가원장: 0, 나원장: 1 })
  })

  it('AC-9901.6: 칸은 기준 날의 요일·달', () => {
    const inj = view.bases[0]!
    expect(named(view, inj.base.week[1]!)).toEqual({ 가원장: 2, 나원장: 0 }) // 11-03 화
    expect(named(view, inj.base.week[2]!)).toEqual({ 가원장: 0, 나원장: 1 }) // 11-04 수
    expect(named(view, inj.only.week[3]!)).toEqual({ 가원장: 0, 나원장: 1 }) // 11-05 목
    expect(named(view, inj.base.month[0]!.value)).toEqual({ 가원장: 2, 나원장: 2 })
  })
})

describe('AC-9901.7 다시 온 간격', () => {
  it('AC-9901.7: d + 30 = end인 날은 세고 d + 31 > end인 날은 waiting', () => {
    const seen = clinic([
      [1, '2026-11-10', 'DA', 'INJ1'],
      [1, '2026-11-20', 'DA'], // 10일 뒤 접수만
      [2, '2026-11-11', 'DB', 'INJ1'],
      [3, '2026-11-25', 'DB', 'INJ1'],
    ])
    const view = ready(doctorRx(input({ end: '2026-12-10', ...seen })))
    expect(intervalOf(view, view.bases[0]!.interval.visit.sum)).toEqual({
      counted: { 가원장: 1, 나원장: 0 },
      d7: { 가원장: 0, 나원장: 0 },
      d14: { 가원장: 1, 나원장: 0 },
      d30: { 가원장: 1, 나원장: 0 },
      days: { 가원장: 10, 나원장: 0 },
    })
    expect(view.bases[0]!.waiting).toBe(2)

    const later = ready(doctorRx(input({ end: '2026-12-11', ...seen })))
    expect(named(later, later.bases[0]!.interval.visit.sum.counted)).toEqual({ 가원장: 1, 나원장: 1 })
    expect(later.bases[0]!.waiting).toBe(1)
  })

  it('AC-9901.7: 7·14·30일 경계, 방문 기준은 접수 또는 진료 줄 날, 기준 묶음 기준은 그 묶음 날, 다음 날은 불러온 범위 전체에서 찾는다', () => {
    const view = ready(
      doctorRx(
        input({
          from: '2026-11-02',
          to: '2026-11-04',
          ...clinic([
            [1, '2026-11-02', 'DA', 'INJ1'],
            [1, '2026-11-09', 'DA'], // 방문 7일
            [1, '2026-11-16', 'DA', 'INJ2'], // 주사 14일
            [2, '2026-11-02', 'DA', 'INJ1'],
            [2, '2026-11-10', undefined, 'MAN1'], // 진료 줄만 있는 날도 방문, 8일
            [2, '2026-12-02', 'DA', 'INJ1'], // 주사 30일
            [3, '2026-11-03', 'DB', 'INJ1'],
            [3, '2026-11-18', 'DB', 'INJ1'], // 15일
            [4, '2026-11-03', 'DB', 'INJ1'],
            [4, '2026-12-04', 'DB', 'INJ1'], // 31일 → 30일 안 아님
            [5, '2026-11-04', 'DB', 'INJ2'], // 다시 안 옴
          ]),
        }),
      ),
    )
    const inj = view.bases[0]!
    expect(intervalOf(view, inj.interval.visit.sum)).toEqual({
      counted: { 가원장: 2, 나원장: 3 },
      d7: { 가원장: 1, 나원장: 0 },
      d14: { 가원장: 2, 나원장: 0 },
      d30: { 가원장: 2, 나원장: 1 },
      days: { 가원장: 15, 나원장: 15 },
    })
    expect(intervalOf(view, inj.interval.base.sum)).toEqual({
      counted: { 가원장: 2, 나원장: 3 },
      d7: { 가원장: 0, 나원장: 0 },
      d14: { 가원장: 1, 나원장: 0 },
      d30: { 가원장: 2, 나원장: 1 },
      days: { 가원장: 44, 나원장: 15 },
    })
    expect(inj.waiting).toBe(0)
    // 칸은 기준 날의 요일: 11-02 월 · 11-03 화 · 11-04 수
    expect(named(view, inj.interval.visit.week[0]!.counted)).toEqual({ 가원장: 2, 나원장: 0 })
    expect(named(view, inj.interval.visit.week[1]!.counted)).toEqual({ 가원장: 0, 나원장: 2 })
    expect(named(view, inj.interval.base.week[2]!.counted)).toEqual({ 가원장: 0, 나원장: 1 })
    expect(inj.interval.visit.month).toEqual([{ key: '2026-11', value: inj.interval.visit.sum }])
  })
})

describe('AC-9901.8 몇 번 왔나', () => {
  it('AC-9901.8: 원장님은 기간 안 첫 기준 날의 원장님, 방문 기준은 기간 안 접수·진료 날 수, 기준 묶음 기준은 기간 안 기준 날 수, 1·2·3·4회 이상', () => {
    const view = ready(
      doctorRx(
        input({
          ...clinic([
            [1, '2026-11-03', 'DA', 'INJ1'], // 첫 주사 날 → 가원장
            [1, '2026-11-10', 'DB', 'INJ2'],
            [1, '2026-11-12', 'DB'],
            [1, '2026-12-05', 'DA', 'INJ1'], // 기간 밖
            [2, '2026-11-01', 'DB'],
            [2, '2026-11-04', 'DB', 'INJ1'],
            [3, '2026-11-05', 'DB', 'INJ1'],
            [3, '2026-11-06', 'DB', 'INJ1'],
            [3, '2026-11-07', 'DB', 'INJ1'],
            [3, '2026-11-08', 'DB', 'INJ1'],
            [4, '2026-11-09', 'DA', 'MAN1'], // 주사 안 받음
            [5, '2026-10-30', 'DA', 'INJ1'], // 기간 앞 주사는 첫 날이 아니다
            [5, '2026-11-20', 'DB', 'INJ1'],
          ]),
        }),
      ),
    )
    expect(view.doctors).toEqual(['나원장', '가원장'])
    const { visit, base } = view.bases[0]!.times
    expect(visit).toEqual({
      patients: [3, 1],
      times: [
        [1, 0],
        [1, 0],
        [0, 1],
        [1, 0],
      ],
      sum: [7, 3],
    })
    expect(base).toEqual({
      patients: [3, 1],
      times: [
        [2, 0],
        [0, 1],
        [0, 0],
        [1, 0],
      ],
      sum: [6, 2],
    })
  })
})

describe('AC-9901.9 신환 재방문', () => {
  const view = ready(
    doctorRx(
      input({
        end: '2026-12-01',
        lines: {
          fresh: [
            { name: '주사', codes: ['inj1'] },
            { name: '묶음', codes: ['man1', 'SHK1'] },
          ],
          dose: [],
        },
        ...clinic([
          [1, '2026-11-01', 'DA', 'INJ1'],
          [1, '2026-11-08', 'DA'], // 7일 뒤
          [2, '2026-11-02', 'DA', 'MAN1'],
          [2, '2026-11-10', 'DA'], // 8일 뒤
          [3, '2026-11-20', 'DB', 'SHK1'],
          [3, '2026-11-21', undefined, 'MAN1'], // 진료 줄만, 1일 뒤
          [4, '2026-11-24', 'DB'], // 다시 안 옴, d + 7 = end
          [5, '2026-11-05', 'DA', 'INJ1'], // 신환 아님
          [6, '2026-10-31', 'DA'], // 기간 앞 신환
          [6, '2026-11-03', 'DA'],
        ]),
        days: [
          fresh(1, '2026-11-01'),
          fresh(2, '2026-11-02'),
          fresh(3, '2026-11-20'),
          fresh(4, '2026-11-24'),
          fresh(5, '2026-11-05', false),
          fresh(6, '2026-10-31'),
          fresh(6, '2026-11-03', false),
        ],
      }),
    ),
  )
  const windowOf = (row: (typeof view.fresh)[number], key: 'd7' | 'd14' | 'd30') => ({
    cohort: named(view, row[key].cohort.sum),
    within: named(view, row[key].within.sum),
  })
  const per = (a: number, b: number) => ({ 가원장: a, 나원장: b, '진료의 미지정': 0 })

  it('AC-9901.9: 모든 신환 — d + N ≤ end인 신환 날이 cohort, 다음 날부터 d + N일 안에 접수·진료 줄이 있으면 within', () => {
    expect(view.fresh.map((row) => row.line)).toEqual([null, 0, 1])
    const all = view.fresh[0]!
    expect(windowOf(all, 'd7')).toEqual({ cohort: per(2, 2), within: per(1, 1) })
    expect(windowOf(all, 'd14')).toEqual({ cohort: per(2, 0), within: per(2, 0) })
    expect(windowOf(all, 'd30')).toEqual({ cohort: per(1, 0), within: per(1, 0) })
  })

  it('AC-9901.9: 만든 신환 줄은 그 줄이 그날 맞은 신환 날만(코드 하나·묶음)', () => {
    const [, inj, bundle] = view.fresh
    expect(windowOf(inj!, 'd7')).toEqual({ cohort: per(1, 0), within: per(1, 0) })
    expect(windowOf(inj!, 'd30')).toEqual({ cohort: per(1, 0), within: per(1, 0) })
    expect(windowOf(bundle!, 'd7')).toEqual({ cohort: per(1, 1), within: per(0, 1) })
    expect(windowOf(bundle!, 'd14')).toEqual({ cohort: per(1, 0), within: per(1, 0) })
    expect(windowOf(bundle!, 'd30')).toEqual({ cohort: per(0, 0), within: per(0, 0) })
  })

  it('AC-9901.9: 칸은 신환 첫날의 요일', () => {
    const cohort = view.fresh[0]!.d7.cohort
    expect(named(view, cohort.week[6]!)).toEqual(per(1, 0)) // 11-01 일
    expect(named(view, cohort.week[0]!)).toEqual(per(1, 0)) // 11-02 월
    expect(named(view, cohort.week[4]!)).toEqual(per(0, 1)) // 11-20 금
    expect(named(view, cohort.week[1]!)).toEqual(per(0, 1)) // 11-24 화
  })
})

describe('AC-9901.10 처방별 비교', () => {
  const view = ready(
    doctorRx(
      input({
        groups: [{ id: 'g-inj', codes: ['inj1', 'INJ2', 'INJ1'] }, MAN, SHK],
        ...clinic([
          [1, '2026-11-03', 'DA', 'INJ1'],
          [2, '2026-11-03', 'DA', 'inj2'],
          [3, '2026-11-04', 'DA'], // 진료 건이지만 묶음 없음
          [4, '2026-11-04', 'DB', 'INJ1', 'INJ2'], // 묶음은 한 건, 코드는 둘 다
          [5, '2026-11-05', 'DB', 'MAN1'],
          [6, '2026-11-06', 'DB', 'SHK1', 'XOUT'], // 빼는 처방 → 안 맞음
        ]),
      }),
    ),
  )

  it('AC-9901.10: 칸·원장님마다 진료 건과 묶음이 맞은 진료 건 수', () => {
    expect(view.doctors).toEqual(['가원장', '나원장'])
    expect(view.visits.sum).toEqual([3, 3])
    expect(view.compare.map((group) => [group.key, group.counts.sum])).toEqual([
      ['g-inj', [2, 1]],
      ['g-man', [0, 1]],
      ['g-shk', [0, 0]],
    ])
    expect(view.compare[0]!.counts.week[1]).toEqual([2, 0]) // 11-03 화
    expect(view.compare[0]!.counts.week[2]).toEqual([0, 1]) // 11-04 수
  })

  it('AC-9901.10: 기간 합에서만 묶음 코드마다(대문자로 한 번씩) 건수, 합이 0인 코드는 뺀다', () => {
    expect(view.compare.map((group) => group.codes)).toEqual([
      [
        { code: 'INJ1', counts: [1, 1] },
        { code: 'INJ2', counts: [1, 1] },
      ],
      [{ code: 'MAN1', counts: [0, 1] }],
      [],
    ])
  })
})

describe('AC-9901.11 총투여량', () => {
  const lines: DoctorLines = {
    fresh: [],
    dose: [
      { name: 'A', codes: ['INJ1'] },
      { name: 'B', codes: ['inj2', 'SHK1'] },
    ],
  }
  const seen = clinic([
    [1, '2026-11-03', 'DA', 'INJ1', 'INJ2'],
    [2, '2026-11-04', 'DA', 'INJ2'],
    [3, '2026-11-05', 'DB', 'SHK1'],
    [4, '2026-11-06', 'DB', 'MAN1'], // 줄에 안 맞음
    [5, '2026-12-01', 'DA', 'INJ1'], // 기간 밖
  ])
  const doses = [
    dose(1, '2026-11-03', 'INJ1', 1.5),
    dose(1, '2026-11-03', 'INJ2', 0.1),
    dose(2, '2026-11-04', 'INJ2', 0.2),
    dose(3, '2026-11-05', 'SHK1', 1.0005),
    dose(4, '2026-11-06', 'MAN1', 9),
    dose(5, '2026-12-01', 'INJ1', 100),
  ]

  it('AC-9901.11: 줄·칸·원장님마다 맞은 진료 건 수 n과 줄 코드 양 합 q(소수 셋째 자리 반올림)', () => {
    const view = ready(doctorRx(input({ lines, doses, ...seen })))
    expect(view.doctors).toEqual(['가원장', '나원장'])
    expect(view.hasDose).toBe(true)
    expect(view.dose.map((row) => [row.line, row.n.sum, row.q.sum])).toEqual([
      [0, [1, 0], [1.5, 0]],
      [1, [2, 1], [0.3, 1.001]],
    ])
    expect(view.dose[1]!.q.week[1]).toEqual([0.1, 0]) // 11-03 화
    expect(view.dose[1]!.q.week[2]).toEqual([0.2, 0]) // 11-04 수
    expect(view.dose[1]!.q.week[3]).toEqual([0, 1.001]) // 11-05 목
    expect(view.dose[1]!.q.month).toEqual([{ key: '2026-11', value: [0.3, 1.001] }])
  })

  it('AC-9901.11: 양 자료가 없으면(v5 이하) q는 모두 null이고 n은 그대로', () => {
    const view = ready(doctorRx(input({ lines, doses: null, ...seen })))
    expect(view.hasDose).toBe(false)
    const row = view.dose[1]!
    expect(row.n.sum).toEqual([2, 1])
    expect(row.q.sum).toEqual([null, null])
    expect(row.q.week.every((cell) => cell.every((value) => value === null))).toBe(true)
    expect(row.q.month).toEqual([{ key: '2026-11', value: [null, null] }])
  })
})

describe('AC-9901.12 결과에는 이름·열쇠·번호·코드·숫자만', () => {
  it('AC-9901.12: 차트번호·환자 번호·환자별 날짜·진료의 코드가 없다', () => {
    const view = doctorRx(
      input({
        doctors: new Map([
          ['DOC-AAA', '가원장'],
          ['DOC-BBB', '나원장'],
        ]),
        lines: { fresh: [{ name: '주사', codes: ['INJ1'] }], dose: [{ name: '양', codes: ['INJ2'] }] },
        doses: [dose(90417, '2026-11-03', 'INJ2', 2)],
        ...clinic([
          [90417, '2026-11-03', 'DOC-AAA', 'INJ1', 'INJ2', 'MAN1'],
          [90417, '2026-11-12', 'DOC-AAA', 'INJ1'],
          [80321, '2026-11-04', 'DOC-BBB', 'SHK1'],
          [70555, '2026-11-05', 'DOC-BBB', 'INJ1'],
        ]),
        days: [fresh(90417, '2026-11-03'), fresh(80321, '2026-11-04')],
      }),
    )
    const text = JSON.stringify(view)
    for (const secret of ['DOC-AAA', 'DOC-BBB', '90417', '80321', '70555']) expect(text).not.toContain(secret)
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)

    const keys = new Set<string>()
    const strings = new Set<string>()
    const walk = (value: unknown) => {
      if (typeof value === 'string') strings.add(value)
      else if (Array.isArray(value)) value.forEach(walk)
      else if (value !== null && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          keys.add(key)
          walk(inner)
        }
      }
    }
    walk(view)
    const allowedKeys = [
      'kind', 'doctors', 'visits', 'sum', 'week', 'month', 'key', 'value', 'bases', 'with', 'base', 'withCounts', 'only',
      'interval', 'visit', 'counted', 'd7', 'd14', 'd30', 'days', 'waiting', 'times', 'patients', 'fresh', 'line', 'cohort',
      'within', 'compare', 'counts', 'codes', 'code', 'dose', 'n', 'q', 'hasDose',
    ]
    expect([...keys].filter((key) => !allowedKeys.includes(key))).toEqual([])
    const allowedStrings = ['ready', '가원장', '나원장', 'g-inj', 'g-man', 'g-shk', 'INJ1', 'INJ2', 'MAN1', 'SHK1', '2026-11']
    expect([...strings].filter((value) => !allowedStrings.includes(value))).toEqual([])
  })
})
