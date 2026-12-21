import { describe, expect, it } from 'vitest'
import { collectAll, type BoardData, type BoardSources } from '@/components/stats/board/collect'
import type { PeopleInjGroup, PeopleSlice } from '@/components/stats/board/collect/people'
import { PEOPLE_PERIODS, PEOPLE_TODAY, peopleSources } from '@/components/stats/board/fixtures/people'
import { cardModel } from '@/components/stats/board/models'
import { itemById } from '@/components/stats/board/registry'
import type { InjCell } from '@/types/injWeek'
import type { DoctorRow } from '@/types/stats'
import type { BoardCtx, ItemId } from '@/types/statsBoard'
import { noteWords } from '../period'
import { whyOf } from '../reasons'
import type { CardSpec, CellInput } from '../types'
import { PEOPLE_SPECS } from './people'

// 의원 비교 원장님 15장(spec compare-all design.md §7 '원장님 15'). 자료는 통계 탭 시험의 지어낸 의원(원장님 둘 · 11월)이고,
// 값이 정해지는 칸만 시험이 지어낸 숫자로 바꾼다
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const WORDS = noteWords({ kind: 'month', month: '2026-11' }, PEOPLE_TODAY)
const SHOWN = ['c24', 'c56', 'c58', 'c51', 'c52', 'c60', 'c55', 'c54'] as const
const BLANK = ['c59', 'c50', 'c53a', 'c53b', 'c53c', 'c53d', 'c57'] as const

const specOf = (id: ItemId): CardSpec => PEOPLE_SPECS.find((one) => one.id === id)!
type Case = { src: BoardSources; data: BoardData }
function inputOf(id: ItemId, { src, data }: Case): CellInput {
  const item = itemById(id)!
  return { item, data, model: cardModel(item, data, CTX), src, picks: [] }
}
const cellOf = (id: ItemId, one: Case) => specOf(id).cell(inputOf(id, one))
const whyIn = (id: ItemId, one: Case) => whyOf({ spec: specOf(id), saved: 'ready', hasDays: true, out: cellOf(id, one), model: inputOf(id, one).model })
const viewOf = (id: ItemId, one: Case) => (specOf(id).view ?? ((input: CellInput) => input.model))(inputOf(id, one))
const textOf = (id: ItemId, one: Case) => {
  const out = cellOf(id, one)
  return out?.kind === 'num' ? specOf(id).fmt!(out.value) : null
}

const SRC = peopleSources(PEOPLE_PERIODS.last)
const caseOf = (src: BoardSources): Case => ({ src, data: collectAll(src) })
const TWO = caseOf(SRC)
const withPeople = (one: Case, over: Partial<PeopleSlice>): Case => ({ ...one, data: { ...one.data, slices: { ...one.data.slices, people: { ...one.data.slices.people, ...over } } } })
const two = (over: Partial<PeopleSlice>) => withPeople(TWO, over)

/** 같은 의원을 원장님 한 분으로(비트 원장님 표 없음 · 원장님별 수납 합계 없음 · 원장님별 진료 없음, 합계의 원장님 줄은 한 분) */
const ONE_SRC: BoardSources = {
  ...SRC,
  bit: { ...SRC.bit!, doctors: { kind: 'single' }, sunapDoctors: null },
  doctorRx: { kind: 'one' },
  totals: { ...SRC.totals!, people: { ...SRC.totals!.people!, docs: SRC.totals!.people!.docs.filter((doc) => doc.name === '원장 A') } },
}
const ONE = caseOf(ONE_SRC)

const docRow = (label: string, newPatients: number, amount: number): DoctorRow => ({ label, patients: 100, newPatients, visits: 200, amount, perVisit: 1, share: 0.5 })
const docTotal = (name: string, days: number, amount: number, nonPay: number) => ({ name, patients: 1, newPatients: 1, visits: 1, days, amount, nonPay })
const cell = (fresh: number, freshInj: number, again: number, againInj: number): InjCell => ({ days: 5, fresh, freshInj, again, againInj, amount: 0 })

describe('AC-12509.6 원장님 15장의 꼴 · 방향 · 작은 글', () => {
  it('AC-12509.6: 번호 · 꼴 · 방향 · 작은 글 · 원장님 한 분이 §7 표와 같고 차례도 같다(모두 저장본 · 의사랑과 옛 달은 안 됨)', () => {
    expect(PEOPLE_SPECS.map((one) => [one.id, one.shape, one.dir, one.note(WORDS), one.single])).toEqual([
      ['c24', 'num', 1, '원장님 한 분당 신환', 'show'],
      ['c56', 'num', 1, '원장님 한 분 하루 평균', 'show'],
      ['c58', 'num', 1, '6달 넘게 꾸준히 오는 환자', 'show'],
      ['c59', 'text', 0, '비급여가 가장 높은 원장님', 'blank'],
      ['c50', 'text', 0, '매출이 가장 많은 원장님', 'blank'],
      ['c51', 'num', 1, '신환 가운데 Block 받은', 'show'],
      ['c52', 'num', -1, '10월 신환 가운데 한 번만', 'show'],
      ['c60', 'text', 0, '매출 목표를 채운 원장님', 'show'],
      ['c53a', 'num', 1, '치료 받은 환자 가운데', 'blank'],
      ['c53b', 'num', 1, '30일 안 · 원장님들 평균', 'blank'],
      ['c53c', 'text', 0, '원장님끼리 차이가 가장 큰 치료', 'blank'],
      ['c53d', 'open', 0, '의원마다 골라 둔 약의 총 투여량', 'blank'],
      ['c55', 'num', 1, '신환 가운데 그날 치료 받은', 'show'],
      ['c54', 'num', 1, '지난주에 주사 받은 환자', 'show'],
      ['c57', 'text', 0, '가장 바쁜 원장님과 시각', 'blank'],
    ])
    for (const one of PEOPLE_SPECS) {
      expect(one.fmt !== undefined, one.id).toBe(one.shape === 'num')
      expect([one.snap, one.old, one.uis, one.months, one.tail], one.id).toEqual([true, 'no', false, undefined, undefined])
    }
  })
})

describe('AC-12509.6 원장님이 여러 분인 의원의 값', () => {
  const table = { kind: 'table' as const, rows: [docRow('원장 A', 150, 90_000_000), docRow('원장 B', 120, 123_450_000), docRow('진료의 미지정', 1, 200_000_000)], total: docRow('합계', 271, 413_450_000) }

  it('AC-12509.6: c24는 신환 합 ÷ 원장님 수(진료의 미지정은 원장님이 아님), c50은 매출이 가장 많은 원장님이다', () => {
    const one = two({ doctors: table })
    expect(cellOf('c24', one)).toEqual({ kind: 'num', value: 135.5 })
    expect(textOf('c24', one)).toBe('135명')
    expect(cellOf('c50', one)).toEqual({ kind: 'text', big: '원장 B', small: '1억 2,345만 원' })
  })

  it('AC-12509.6: c56은 원장님들 매출 합 ÷ 진료일 합, c59는 비급여 비율이 가장 높은 원장님이다', () => {
    const one = two({ docs: [docTotal('원장 A', 20, 90_000_000, 30_000_000), docTotal('원장 B', 10, 45_000_000, 20_000_000), docTotal('진료의 미지정', 5, 99_000_000, 99_000_000)] })
    expect(cellOf('c56', one)).toEqual({ kind: 'num', value: 450 })
    expect(textOf('c56', one)).toBe('450만 원')
    expect(cellOf('c59', one)).toEqual({ kind: 'text', big: '원장 B', small: '44.4%' })
  })

  it('AC-12506.2: c58은 통계 탭 모델의 큰 숫자 그대로다', () => {
    const { model } = inputOf('c58', TWO)
    expect(cellOf('c58', TWO)).toEqual({ kind: 'num', value: model.kind === 'ok' ? model.num!.value : NaN })
    expect(textOf('c58', two({ long: { n: 1048, docs: [{ name: '원장 A', n: 1048 }] } }))).toBe('1,048명')
  })

  it('AC-12509.6: c51은 합계 줄의 신환 중 Block으로, 펼친 표의 합계 칸과 같은 숫자다', () => {
    expect(textOf('c51', TWO)).toBe('33.3%')
    const { sunap } = TWO.data.slices.people
    if (sunap.state !== 'ready') throw new Error('시험 자료에 수납일지 합계가 있어야 한다')
    const one = two({ sunap: { ...sunap, total: { ...sunap.total, first_n: 3, first_block: 2 } } })
    expect(textOf('c51', one)).toBe('66.7%')
    const { model } = inputOf('c51', one)
    expect(model.kind === 'ok' && model.table.rows.at(-1)).toContain('2 (66.7%)')
    expect(whyIn('c51', two({ sunap: { ...sunap, total: { ...sunap.total, first_n: 0, first_block: 0 } } }))?.why).toBe('셀 것 없음')
  })

  it('AC-12509.6: c60은 매출 목표가 있는 원장님 가운데 채운 분 수다(만 원으로 견줌)', () => {
    const goal = (name: string, revenue: number | null, amount: number | null) => ({ name, goal: { visits: 10, newPatients: null, revenue }, cur: { visits: 5, newPatients: 1, amount } })
    const rows = [goal('원장 A', 3_000_000, 3_000_000), goal('원장 B', 2_500_000, 2_499_999), goal('원장 C', 2_505_000, 2_500_001), goal('원장 D', null, 9_000_000)]
    expect(cellOf('c60', two({ goals: { month: '2026-11', rows } }))).toEqual({ kind: 'text', big: '3분 중 2분' })
    const noRevenue = two({ goals: { month: '2026-11', rows: [goal('원장 D', null, 9_000_000)] } })
    expect(whyIn('c60', noRevenue)?.why).toBe('목표 없음')
  })

  const rx = TWO.data.slices.people.doctorRx!
  const rxView = (over: Partial<typeof rx.view>) => two({ doctorRx: { ...rx, view: { ...rx.view, ...over } } })

  it('AC-12509.6: c53a는 첫 묶음의 마지막 다 찬 달 합, c53b는 모든 신환 줄의 30일 합이다', () => {
    const [base] = rx.view.bases
    const month = (key: string, counted: number[], d30: number[]) => ({ key, value: { counted, d7: [0, 0], d14: [0, 0], d30, days: [0, 0] } })
    const basesOf = (...months: ReturnType<typeof month>[]) => [{ ...base!, interval: { ...base!.interval, visit: { ...base!.interval.visit, month: months } } }]
    expect(cellOf('c53a', rxView({ bases: basesOf(month('2026-10', [10, 20], [4, 11]), month('2026-11', [10, 10], [5, 1])) }))).toEqual({ kind: 'num', value: 30 })
    // 11월은 30일이 지난 날이 아직 없으면 10월, 12월처럼 덜 지난 달은 안 쓴다
    expect(cellOf('c53a', rxView({ bases: basesOf(month('2026-10', [10, 20], [4, 11]), month('2026-11', [0, 0], [0, 0]), month('2026-12', [5, 5], [5, 5])) }))).toEqual({ kind: 'num', value: 50 })
    const per = (sum: number[]) => ({ sum, week: [], month: [] })
    const window = (cohort: number[], within: number[]) => ({ cohort: per(cohort), within: per(within) })
    const fresh = [0, null].map((line) => ({ line, d7: window([10, 15], [1, 1]), d14: window([10, 15], [2, 2]), d30: line === null ? window([10, 15], [3, 4]) : window([5, 5], [5, 5]) }))
    expect(cellOf('c53b', rxView({ fresh }))).toEqual({ kind: 'num', value: 28 })
  })

  it('AC-12509.6 · AC-17708.5: c53c는 원장님끼리 100건당 차이가 가장 큰 묶음과 가장 많은 · 적은 건수다(그림 자리가 나눠 보기 부품이라 묶음 탭 그림에서 읽음)', () => {
    const per = (sum: number[]) => ({ sum, week: [], month: [] })
    const [dosu, inj] = TWO.data.clinic.groups
    const compare = [{ key: inj!.key, counts: per([5, 40]), codes: [] }, { key: dosu!.key, counts: per([30, 21]), codes: [] }]
    const one = rxView({ visits: per([100, 200]), compare })
    expect(inputOf('c53c', one).model).toMatchObject({ kind: 'ok', viz: { kind: 'custom', key: 'c53c:split' }, alt: { kind: 'tabs' } })
    expect(cellOf('c53c', one)).toEqual({ kind: 'text', big: dosu!.name, small: '100건에 30건 · 10건' })
  })

  it('AC-12509.6: c53d는 펼쳐 보기이고, 0.17.0 앞 도우미면 도우미 옛 판, 골라 둔 약이 없으면 셀 것 없음이다', () => {
    const dosed = rxView({ hasDose: true })
    expect(cellOf('c53d', dosed)).toBeNull()
    expect(whyIn('c53d', dosed)).toBeNull()
    expect(whyIn('c53d', rxView({ hasDose: false }))?.why).toBe('도우미 옛 판')
    expect(whyIn('c53d', rxView({ hasDose: true, dose: [] }))?.why).toBe('셀 것 없음')
  })

  it('AC-12509.6: c57은 하루 평균 접수가 가장 많은 원장님과 시각이다', () => {
    const cells = (at: number, n: number) => Array.from({ length: 10 }, (_, i) => (i === at ? n : 3))
    const one = two({ hours: { docs: [{ name: '원장 A', days: 10, cells: cells(1, 44) }, { name: '원장 B', days: 5, cells: cells(5, 31) }], rx: {} } })
    expect(cellOf('c57', one)).toEqual({ kind: 'text', big: '원장 B · 14시', small: '하루 6.2건' })
  })
})

describe('AC-12509.7 · AC-12509.6 달과 묶음이 든 칸', () => {
  const row = (month: string, settled: boolean, docs: [string, number, number][]) => ({ month, settled, docs: docs.map(([name, newPatients, once]) => ({ name, newPatients, once })) })
  const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']

  it('AC-12509.7: c52는 줄 작은 글의 달(지지난달)의 합이고, 그 달을 못 세면 마지막 다 찬 달을 세어 그 달을 적는다', () => {
    const oct = row('2026-10', true, [['원장 A', 20, 8], ['원장 B', 30, 7]])
    expect(cellOf('c52', two({ once: { months, all: [oct, row('2026-11', false, [['원장 A', 10, 9]])], byRx: {} } }))).toEqual({ kind: 'num', value: 30 })
    expect(cellOf('c52', two({ once: { months, all: [oct, row('2026-11', true, [['원장 A', 10, 4], ['원장 B', 6, 0]])], byRx: {} } }))).toEqual({ kind: 'num', value: 30 })
    expect(cellOf('c52', two({ once: { months, all: [row('2026-10', true, []), row('2026-11', true, [['원장 A', 10, 4], ['원장 B', 6, 0]])], byRx: {} } }))).toEqual({ kind: 'num', value: 25, small: '11월' })
    expect(whyIn('c52', two({ once: { months, all: [row('2026-11', false, [['원장 A', 10, 9]])], byRx: {} } }))?.why).toBe('셀 것 없음')
  })

  const inj = TWO.data.slices.people.inj!
  const withInj = (over: (group: PeopleInjGroup) => Partial<PeopleInjGroup>) => two({ inj: inj.map((group) => (group.name === '주사' ? { ...group, ...over(group) } : group)) })

  it('AC-12509.6: c55는 첫 묶음의 병원 전체 신환 비율로 펼친 표와 같은 숫자이고, title은 그 묶음 이름이다', () => {
    const one = withInj((group) => ({ sum: { ...group.sum, total: cell(3, 2, 10, 5) } }))
    expect(cellOf('c55', one)).toEqual({ kind: 'num', value: 66.7, title: '주사' })
    expect(textOf('c55', one)).toBe('66.7%')
  })

  it('AC-12509.6: c54는 첫 묶음의 마지막 끝난 주(환자가 온 주)를 원장님 모두 더해 나누고, title에 묶음과 주 날짜를 적는다', () => {
    const week = (from: string, to: string, loaded = true) => ({ from, to, loaded })
    const month = (group: PeopleInjGroup) => ({
      ...group.sum,
      month: '2026-11',
      weeks: [week('2026-11-15', '2026-11-21'), week('2026-11-22', '2026-11-28'), week('2026-11-29', '2026-11-30')],
      doctors: [
        { name: '원장 A', weeks: [cell(9, 9, 9, 9), cell(2, 1, 8, 2), cell(0, 0, 0, 0)], total: cell(0, 0, 0, 0) },
        { name: '원장 B', weeks: [null, cell(5, 3, 5, 1), null], total: cell(0, 0, 0, 0) },
      ],
    })
    expect(cellOf('c54', withInj((group) => ({ weeks: [month(group)] })))).toEqual({ kind: 'num', value: 35, title: '주사 · 11/22–11/28' })
    // 아직 안 끝난 주(오늘이 든 주)와 안 불러온 주는 쓰지 않는다
    const now = (group: PeopleInjGroup) => ({
      ...group.sum,
      month: '2026-12',
      weeks: [week('2026-12-01', PEOPLE_TODAY), week('2026-12-06', '2026-12-12', false)],
      doctors: [{ name: '원장 A', weeks: [cell(5, 5, 5, 5), null], total: cell(0, 0, 0, 0) }],
    })
    expect(cellOf('c54', withInj((group) => ({ weeks: [month(group), now(group)] })))).toMatchObject({ value: 35 })
    expect(whyIn('c54', withInj((group) => ({ weeks: [now(group)] })))?.why).toBe('셀 것 없음')
  })
})

describe('AC-12509.6 값이 없을 때의 까닭', () => {
  const groupless = (one: Case) => withPeople(one, { inj: [] })

  it('AC-12509.6: 옛 도우미 · 목표 없음 · 묶음 없음 · 수납일지 없음 · 저장 안 됨', () => {
    expect(whyIn('c59', caseOf(peopleSources(PEOPLE_PERIODS.last, { noNonPay: true })))?.why).toBe('도우미 옛 판')
    expect(whyIn('c60', caseOf({ ...SRC, server: { ...SRC.server, doctorGoals: [] } }))?.why).toBe('목표 없음')
    const rx = TWO.data.slices.people.doctorRx!
    const noRx = two({ doctorRx: { ...rx, view: { ...rx.view, bases: [], compare: [] } } })
    expect([whyIn('c53a', noRx)?.why, whyIn('c53c', noRx)?.why]).toEqual(['묶음 없음', '묶음 없음'])
    expect([whyIn('c55', groupless(TWO))?.why, whyIn('c54', groupless(TWO))?.why]).toEqual(['묶음 없음', '묶음 없음'])
    expect(whyIn('c51', two({ sunap: { state: 'nogroups' } }))?.why).toBe('수납일지 없음')
    const empty = two({ doctors: null, docs: null, hours: null, once: null, doctorRx: null, inj: null, sunap: { state: 'none' } })
    for (const id of ['c24', 'c56', 'c58', 'c59', 'c50', 'c51', 'c52', 'c53a', 'c53b', 'c53c', 'c53d', 'c55', 'c54', 'c57'] as const) {
      expect(cellOf(id, empty), id).toBeNull()
      expect(whyIn(id, empty)?.why, id).toBe('저장 안 됨')
    }
  })

  it('AC-12511.1: 원장님이 한 분이어도 보이는 카드에 값이 없으면 까닭은 원장님 한 분이 아니라 진짜 까닭이다', () => {
    expect([whyIn('c55', groupless(ONE))?.why, whyIn('c54', groupless(ONE))?.why]).toEqual(['묶음 없음', '묶음 없음'])
    expect(whyIn('c60', caseOf({ ...ONE_SRC, server: { ...SRC.server, doctorGoals: [] } }))?.why).toBe('목표 없음')
    expect(whyIn('c51', withPeople(ONE, { sunap: { state: 'nogroups' } }))?.why).toBe('수납일지 없음')
    expect(whyIn('c58', withPeople(ONE, { long: null }))?.why).toBe('저장 안 됨')
    expect(whyIn('c24', caseOf({ ...ONE_SRC, days: null }))?.why).toBe('저장 안 됨')
  })
})

describe('AC-12511 원장님이 한 분인 의원', () => {
  it('AC-12511.1: 여덟 장은 값이 나오고, 펼칠 그림도 원장님 한 분 글이 아니다', () => {
    for (const id of SHOWN) {
      expect(['num', 'text'], id).toContain(cellOf(id, ONE)?.kind)
      expect(whyIn(id, ONE), id).toBeNull()
      const view = viewOf(id, ONE)
      expect(view.kind === 'ok' && view.phrase !== '원장님 한 분', id).toBe(true)
    }
  })

  it('AC-12511.1: c24는 그 기간 신환(c18 값)이고 펼칠 그림이 없다', () => {
    const days = ONE.data.slices.patients.days!
    const one: Case = { ...ONE, data: { ...ONE.data, slices: { ...ONE.data.slices, patients: { ...ONE.data.slices.patients, days: { ...days, now: { ...days.now, newPatients: 271 } } } } } }
    expect(textOf('c24', one)).toBe('271명')
    expect(viewOf('c24', one)).toMatchObject({ kind: 'ok', num: { value: 271, unit: '명' }, viz: null })
  })

  it('AC-17706.3 · AC-12511.1: c51은 통계 탭 모델(병원 전체 Block 다섯 줄) 그대로 펼치고, 칸 값은 그 모델의 신환+Block 숫자다', () => {
    const { model } = inputOf('c51', ONE)
    expect(model).toMatchObject({ kind: 'ok', phrase: '병원 전체 · 신환 중 Block 받은 비율 33.3%', viz: { kind: 'custom', key: 'c51:block' } })
    expect(viewOf('c51', ONE)).toEqual(model)
    expect(textOf('c51', ONE)).toBe('33.3%')
    // 통계 탭은 소수 첫째 자리 아래를 버린다(2/3 → 66.6%) — 칸도 같은 숫자(반올림 66.7%가 아님)
    const cut = caseOf({ ...ONE_SRC, bit: { ...ONE_SRC.bit!, sunap: { ...ONE_SRC.bit!.sunap!, first_n: 3, first_block: 2 } } })
    expect(inputOf('c51', cut).model).toMatchObject({ phrase: '병원 전체 · 신환 중 Block 받은 비율 66.6%' })
    expect(textOf('c51', cut)).toBe('66.6%')
    // 병원 전체 Block 전환 수가 없으면 통계 탭은 원장님 한 분 글 그대로이고, 칸 까닭은 원장님 한 분이 아니라 진짜 까닭이다
    const none = caseOf({ ...ONE_SRC, bit: { ...ONE_SRC.bit!, sunap: null } })
    expect(inputOf('c51', none).model).toMatchObject({ kind: 'ok', phrase: '원장님 한 분' })
    expect(cellOf('c51', none)).toMatchObject({ kind: 'why', why: '수납일지 없음' })
  })

  it('AC-12511.1: 나머지 여섯은 통계 탭 모델을 원장님 한 분 표시만 빼고 다시 부른 값과 그림이다', () => {
    const doc = ONE_SRC.totals!.people!.docs[0]!
    expect(cellOf('c56', ONE)).toEqual({ kind: 'num', value: doc.amount! / doc.days / 10_000 })
    expect(cellOf('c58', ONE)).toEqual({ kind: 'num', value: ONE_SRC.totals!.people!.long!.n })
    expect(cellOf('c60', ONE)).toMatchObject({ kind: 'text', big: expect.stringMatching(/^2분 중 \d분$/) })
    for (const id of ['c56', 'c58', 'c52', 'c60', 'c55', 'c54'] as const) {
      const opened = withPeople(ONE, { single: false })
      expect(cellOf(id, ONE), id).toEqual(cellOf(id, opened))
      expect(viewOf(id, ONE), id).toEqual(inputOf(id, opened).model)
    }
  })

  it('AC-12511.2: 나머지 일곱 장은 빈칸이고 까닭은 원장님 한 분이다', () => {
    for (const id of BLANK) {
      expect(cellOf(id, ONE), id).toBeNull()
      expect(whyIn(id, ONE)?.why, id).toBe('원장님 한 분')
    }
  })

  it('AC-12511.3: 통계 탭 모델은 같은 자료에서 지금처럼 원장님 한 분이고, 비교가 자료를 바꾸지 않는다', () => {
    const before = structuredClone(ONE.data.slices.people)
    for (const spec of PEOPLE_SPECS) {
      spec.cell(inputOf(spec.id, ONE))
      viewOf(spec.id, ONE)
    }
    expect(ONE.data.slices.people).toEqual(before)
    expect(ONE.data.slices.people.single).toBe(true)
    // c60은 통계 탭에서도 원장님 수를 보지 않는다(목표 막대), c51은 통계 탭이 병원 전체 Block으로 그린다(AC-17706.3)
    for (const { id } of PEOPLE_SPECS) if (id !== 'c60' && id !== 'c51') expect(inputOf(id, ONE).model, id).toMatchObject({ kind: 'ok', phrase: '원장님 한 분' })
  })

  it('AC-12511.3: 여러 분인 의원은 펼칠 그림이 통계 탭 모델 그대로다', () => {
    for (const { id } of PEOPLE_SPECS) {
      const input = inputOf(id, TWO)
      expect(specOf(id).view?.(input) ?? input.model, id).toBe(input.model)
    }
  })
})
