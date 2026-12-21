import { describe, expect, it } from 'vitest'
import type { BoardData } from '@/components/stats/board/collect'
import type { PatientsSlice } from '@/components/stats/board/collect/patients'
import { PT_TODAY, ptData, ptPeriod, ptSources, type PtSourceOpts } from '@/components/stats/board/fixtures/patients'
import { cardModel } from '@/components/stats/board/models'
import { itemById } from '@/components/stats/board/registry'
import type { PatientsCut, PatientsDoc, PatientsTotals } from '@/lib/analytics/board/patients'
import type { BoardCtx, ItemId } from '@/types/statsBoard'
import { noteWords } from '../period'
import { whyOf } from '../reasons'
import type { CardSpec, CellInput } from '../types'
import { PATIENT_SPECS } from './patients'

// 의원 비교 환자 15장(spec compare-all design.md §7 '환자 15'). 자료는 통계 탭 시험의 지어낸 의원이고, 값이 정해지는 칸만 시험이 지어낸 숫자로 바꾼다
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const WORDS = noteWords({ kind: 'q30d' }, PT_TODAY)
const SRC = ptSources(ptPeriod('q30d'))

const specOf = (id: ItemId): CardSpec => PATIENT_SPECS.find((one) => one.id === id)!
function inputOf(id: ItemId, data: BoardData): CellInput {
  const item = itemById(id)!
  return { item, data, model: cardModel(item, data, CTX), src: SRC, picks: [] }
}
const cellOf = (id: ItemId, data: BoardData) => specOf(id).cell(inputOf(id, data))
const whyIn = (id: ItemId, data: BoardData) => whyOf({ spec: specOf(id), saved: 'ready', hasDays: true, out: cellOf(id, data), model: inputOf(id, data).model })
const textOf = (id: ItemId, data: BoardData) => {
  const out = cellOf(id, data)
  return out?.kind === 'num' ? specOf(id).fmt!(out.value) : null
}

const data30 = (opts: PtSourceOpts = {}) => ptData(ptPeriod('q30d'), opts)
const withSlice = (data: BoardData, over: Partial<PatientsSlice>): BoardData => ({ ...data, slices: { ...data.slices, patients: { ...data.slices.patients, ...over } } })
/** 이 기간 합계의 전체 칸 · 원장님 칸만 바꾼 자료 */
function withTotals(all: Partial<PatientsCut>, doc: Partial<PatientsDoc> = {}): BoardData {
  const data = data30()
  const totals = data.slices.patients.totals!
  const next: PatientsTotals = { ...totals, all: { ...totals.all, ...all }, doc: { ...totals.doc, all: { ...totals.doc.all, ...doc } } }
  return withSlice(data, { totals: next })
}

describe('AC-12509.4 환자 15장의 꼴 · 방향 · 작은 글', () => {
  it('AC-12509.4: 번호 · 꼴 · 방향 · 작은 글 · 저장본 · 옛 달 · 의사랑이 §7 표와 같고 차례도 같다', () => {
    expect(PATIENT_SPECS.map((one) => [one.id, one.shape, one.dir, one.note(WORDS), one.snap, one.old, one.uis])).toEqual([
      ['c18', 'num', 1, '처음 온 환자', false, 'month', true],
      ['c20', 'num', 1, '90일 넘게 안 오다 다시 온 환자', false, 'month', false],
      ['c6', 'num', 1, '신환이 낸 돈 ÷ 신환 수', true, 'no', false],
      ['c23', 'num', 1, '신환 가운데', false, 'month', false],
      ['c25', 'text', 0, '신환이 가장 많이 오는 때', true, 'no', false],
      ['c27', 'num', -1, '11월 광고비 ÷ 신환', false, 'today', true],
      ['c19', 'num', 1, '내원 모두', false, 'month', true],
      ['c22', 'text', 0, '신환이 가장 많이 받는 처방', true, 'no', false],
      ['c21', 'num', 1, '다녀간 환자 · 가장 많은 나이', true, 'no', false],
      ['c79', 'num', 0, '온 환자 가운데 여성', true, 'no', false],
      ['c80', 'text', 0, '30일 안에 가장 잘 다시 오는 나이', true, 'no', false],
      ['c83', 'text', 0, '가장 많이 받는 나이와 치료', true, 'no', false],
      ['c81', 'num', 0, '자보 환자 한 번 평균', true, 'no', false],
      ['c82', 'num', 0, '매출 가운데 자보', true, 'no', false],
      ['c84', 'num', 0, '1년에 21번 넘게 온 환자가 낸 몫', true, 'no', false],
    ])
    for (const one of PATIENT_SPECS) expect(one.fmt !== undefined, one.id).toBe(one.shape === 'num')
    expect(PATIENT_SPECS.some((one) => one.single !== undefined || one.months === true || one.tail === true)).toBe(false)
  })
})

describe('AC-12506.2 모델의 큰 숫자를 그대로 쓰는 카드', () => {
  it('AC-12506.2: c18 · c20 · c6 · c23 · c27 · c19 · c21의 값은 통계 탭 모델 숫자와 같다(세 기간)', () => {
    for (const key of ['q30d', 'm11', 'q12m'] as const) {
      const data = ptData(ptPeriod(key))
      for (const id of ['c18', 'c20', 'c6', 'c23', 'c27', 'c19', 'c21'] as const) {
        const { model } = inputOf(id, data)
        expect(model.kind === 'ok' && model.num !== null, `${key} ${id}`).toBe(true)
        expect(cellOf(id, data), `${key} ${id}`).toMatchObject({ kind: 'num', value: model.kind === 'ok' ? model.num!.value : NaN })
      }
    }
  })
})

describe('AC-12509.4 환자 15장의 값', () => {
  it('AC-12509.4: c18 · c20 · c19는 날 숫자의 명 · 명 · 건이다', () => {
    const days = data30().slices.patients.days!
    const data = withSlice(data30(), { days: { ...days, now: { visits: 1234, newPatients: 271, first90: 118, returning: 845 } } })
    expect([textOf('c18', data), textOf('c20', data), textOf('c19', data)]).toEqual(['271명', '118명', '1,234건'])
  })

  it('AC-12509.4: c6은 만 원 한 자리, c23은 예약 잡은 신환 비율이다', () => {
    const data = withSlice(data30(), { value: { n: 10, average: 246_900, times: 2.1, perVisit: null, lines: null }, rsv: { days: 3, late: 1, first: 9, rsvFirst: 5, d90: 4, rsvD90: 1, notClosed: 0 } })
    expect(textOf('c6', data)).toBe('24.6만 원')
    expect(textOf('c23', data)).toBe('55.5%')
  })

  it('AC-12509.4: c25는 요일과 시각 · 신환 수다(같으면 앞 칸)', () => {
    const heat = Array.from({ length: 6 }, () => Array.from({ length: 9 }, () => 0))
    heat[2]![1] = 7
    heat[4]![8] = 7
    heat[5]![0] = 3
    expect(cellOf('c25', withTotals({ heat }))).toEqual({ kind: 'text', big: '수요일 10시', small: '신환 7명' })
    const empty = withTotals({ heat: heat.map((row) => row.map(() => 0)) })
    expect(cellOf('c25', empty)).toBeNull()
    expect(whyIn('c25', empty)?.why).toBe('셀 것 없음')
  })

  it('AC-12509.4: c22는 신환이 가장 많은 처방 이름과 받은 사람 가운데 신환 비율이다', () => {
    const split: PatientsSlice['split'] = [['code:PT01', '물리치료 기본', 12, 100], ['code:MT01', '도수치료 30분', 20, 80], ['code:IJ01', null, 3, 4]]
    expect(cellOf('c22', withSlice(data30(), { split }))).toEqual({ kind: 'text', big: '도수치료 30분', small: '25.0%가 신환' })
    const none = withSlice(data30(), { split: [['code:PT01', '물리치료 기본', 0, 100]] })
    expect(cellOf('c22', none)).toBeNull()
    expect(whyIn('c22', none)?.why).toBe('셀 것 없음')
  })

  it('AC-12509.4: c21은 다녀간 환자 수와 가장 많은 나이대다(생년월일 없음은 안 고른다)', () => {
    const mix = { people: 1500, age: [['생년월일 없음', 700], ['40대', 300], ['50대', 500]], insurance: [['건강보험', 1500]], town: [] } as NonNullable<PatientsSlice['mix']>['all']
    const data = withSlice(data30(), { mix: { all: mix, new: mix, towns: null, compared: false } })
    expect(cellOf('c21', data)).toEqual({ kind: 'num', value: 1500, small: '50대' })
    expect(textOf('c21', data)).toBe('1,500명')
    const noAge = { ...mix, age: [['생년월일 없음', 1500]] } as typeof mix
    expect(cellOf('c21', withSlice(data30(), { mix: { all: noAge, new: noAge, towns: null, compared: false } }))).toEqual({ kind: 'num', value: 1500 })
  })

  it('AC-12509.4: c79는 여성 ÷ 온 환자 모두(성별 모름까지)를 버리기 전 값으로 낸다', () => {
    const data = withTotals({ sex: { all: [4, 1, 1], new: [1, 0, 0] } })
    expect(cellOf('c79', data)).toEqual({ kind: 'num', value: 400 / 6 })
    expect(textOf('c79', data)).toBe('66.6%')
  })

  it('AC-12509.4: c80은 나이대 가운데 다시 온 비율이 가장 높은 것이다(동네는 안 본다)', () => {
    const revisit: PatientsDoc['revisit'] = {
      from: '2026-10-06',
      to: '2026-11-04',
      age: [['30대', 10, 8, 2, 100], ['60대', 20, 3, 2, 100], ['70대 이상', 9, 0, 0, 100]],
      town: [['중앙동', 10, 5, 5, 100]],
    }
    expect(cellOf('c80', withTotals({}, { revisit }))).toEqual({ kind: 'text', big: '60대', small: '66.6%가 다시 옴' })
    const nobody = withTotals({}, { revisit: { ...revisit, age: [['30대', 10, 8, 0, 100]], town: [] } })
    expect(cellOf('c80', nobody)).toBeNull()
    expect(whyIn('c80', nobody)?.why).toBe('셀 것 없음')
  })

  it('AC-12509.4: c83은 나이대 × 묶음 가운데 가장 큰 칸이다. 묶음이 없으면 묶음 없음이다', () => {
    const [pt, mt] = data30().clinic.groups
    const ageRx: PatientsDoc['ageRx'] = [['30대', 10, 20, { [pt!.key]: 6, [mt!.key]: 2 }], ['40대', 12, 30, { [pt!.key]: 3, [mt!.key]: 14 }]]
    const data = withTotals({}, { ageRx })
    expect(cellOf('c83', data)).toEqual({ kind: 'text', big: '40대 · 도수치료', small: '100번 중 46번' })
    const noGroups = { ...data, clinic: { ...data.clinic, groups: [] } }
    expect(cellOf('c83', noGroups)).toBeNull()
    expect(whyIn('c83', noGroups)?.why).toBe('묶음 없음')
  })

  it('AC-12509.4: c81은 자보 금액 ÷ 자보 내원, 자보 내원이 0이면 셀 것 없음이다', () => {
    const insurance: PatientsDoc['insurance'] = [['건강보험', 40, 100, 3_000_000], ['자동차보험', 3, 7, 1_000_000]]
    const data = withTotals({}, { insurance })
    expect(cellOf('c81', data)).toEqual({ kind: 'num', value: 1_000_000 / 7 })
    expect(textOf('c81', data)).toBe('142,857원')
    const noAuto = withTotals({}, { insurance: [insurance[0]!, ['자동차보험', 0, 0, 0]] })
    expect(cellOf('c81', noAuto)).toBeNull()
    expect(whyIn('c81', noAuto)?.why).toBe('셀 것 없음')
  })

  it('AC-12509.4: c82는 자보 매출 ÷ 모두, c84는 21번 넘게 온 환자 금액 ÷ 모두다', () => {
    const tiers: PatientsDoc['tiers'] = { from: '2026-10-01', to: '2026-12-04', people: 20, amount: 900, cells: [[10, 100], [5, 200], [3, 300], [2, 300]] }
    const data = withTotals({}, { auto: [3, 7, 1_000_000, 8_000_000], tiers })
    expect(textOf('c82', data)).toBe('12.5%')
    expect(cellOf('c84', data)).toEqual({ kind: 'num', value: 100 / 3 })
    expect(textOf('c84', data)).toBe('33.3%')
    const noSales = withTotals({}, { auto: [0, 0, 0, 0], tiers: { ...tiers, amount: 0 } })
    expect([whyIn('c82', noSales)?.why, whyIn('c84', noSales)?.why]).toEqual(['셀 것 없음', '셀 것 없음'])
  })
})

describe('AC-12509.7 c27의 달', () => {
  const ad = (month: string, amount: number | null, newPatients: number | null, partial = false) => ({ month, amount, newPatients, partial })
  const months = [ad('2026-07', 1_000_000, 50), ad('2026-08', null, 40), ad('2026-09', 900_000, 30), ad('2026-10', 800_000, 40), ad('2026-11', 1_500_000, 60), ad('2026-12', 300_000, 6, true)]

  it('AC-12509.7: 지난달 값이면 작은 글이 없고(오늘이 든 달은 안 고른다), 다른 달 값이면 그 달을 적는다', () => {
    const data = withSlice(data30(), { ad: months })
    expect(cellOf('c27', data)).toEqual({ kind: 'num', value: 2.5 })
    expect(textOf('c27', data)).toBe('2.5만 원')
    const noNov = withSlice(data30(), { ad: months.map((one) => (one.month === '2026-11' ? { ...one, amount: null } : one)) })
    expect(cellOf('c27', noNov)).toEqual({ kind: 'num', value: 2, small: '10월' })
    const onlyNow = withSlice(data30(), { ad: months.map((one) => (one.partial ? one : { ...one, amount: null })) })
    expect(cellOf('c27', onlyNow)).toEqual({ kind: 'num', value: 5, small: '12월' })
  })
})

describe('AC-12509.4 값이 없을 때의 까닭', () => {
  it('AC-12509.4: 광고비 · 수납일지 · 옛 도우미 · 저장 안 됨은 모델이 낸 글로 찾는다', () => {
    const noAd = withSlice(data30(), { ad: data30().slices.patients.ad.map((one) => ({ ...one, amount: null })) })
    expect(whyIn('c27', noAd)?.why).toBe('광고비 없음')
    expect(whyIn('c23', data30({ saved: false }))?.why).toBe('수납일지 없음')
    const days = data30().slices.patients.days!
    expect(whyIn('c20', withSlice(data30(), { days: { ...days, now: { ...days.now, first90: null } } }))?.why).toBe('도우미 옛 판')
    expect(whyIn('c79', data30({ v: 6 }))?.why).toBe('도우미 옛 판')
    for (const id of ['c25', 'c79', 'c80', 'c83', 'c81', 'c82', 'c84'] as const) {
      const data = data30({ totals: false })
      expect(cellOf(id, data), id).toBeNull()
      expect(whyIn(id, data)?.why, id).toBe('저장 안 됨')
    }
  })
})
