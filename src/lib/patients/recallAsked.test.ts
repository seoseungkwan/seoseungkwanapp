import { describe, expect, it } from 'vitest'
import type { InjectionItem, PatientsRange, RecallHistory, RecallRecord } from '@/types/patients'
import { fitStore, mergeRecall, readStore } from '@/workers/patients/jobs'
import { recallPlan } from '@/workers/patients/plan'
import { INJECTION_DEFAULTS, rulesOf } from './injections'
import { RECALL_DEFAULTS, recallCompute, validateHistory, type RecallRule } from './recall'
import { PatientsSourceError } from './sourceError'

// 정기 주사 기록에 '다 읽은 코드와 처음 읽은 날'을 함께 둔다(specs/plan-count AC-14904.3). 코드 · 환자는 지어낸 값이다

const TODAY = '2026-12-14'
const FIRST_DEFAULT = '2026-05-01' // 가장 긴 6달 + 1달 전 달
const THIS_MONTH: PatientsRange = { from: '2026-12-01', to: TODAY }

const conj: InjectionItem = { id: 'inj-1', enabled: true, label: '콘쥬란', codes: [{ code: 'CJ10', name: '' }], words: ['콘쥬란'], times: 1, gapDays: 7, months: 3 }
const withConj = rulesOf([...INJECTION_DEFAULTS, conj])
const onlyConj = rulesOf([conj])

const record = (chart: string, date: string, code: string): RecallRecord => ({ chart, name: `가상환자${chart}`, date, codes: [code], text: '3차', phone: '' })
const history = (over: Partial<RecallHistory> = {}): RecallHistory => ({ from: FIRST_DEFAULT, readThrough: '2026-12-10', records: [], ...over })

type Given = [chart: string, date: string, code: string]
// 도우미 답(표 둘) 하나
const pieceOf = (range: PatientsRange, ...given: Given[]) => ({
  range,
  chart: [['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...given.map(([chart, date]) => [`V${chart}${date}`, chart, `가상환자${chart}`, '3차', date])],
  rx: [['처방코드', '차트번호', '처방일자', '휴대폰'], ...given.map(([chart, date, code]) => [code, chart, date, ''])],
})
// 계획한 조각 모두에 답이 온 것
const read = (before: RecallHistory, rules: readonly RecallRule[], given: Given[] = [], today = TODAY) =>
  mergeRecall(before, recallPlan(before, rules, today).map((range) => pieceOf(range, ...given.filter(([, date]) => date >= range.from && date <= range.to))), rules, today)
const from = (before: RecallHistory, rules: readonly RecallRule[], today = TODAY) => recallPlan(before, rules, today)[0]?.from

describe('AC-14904.3 어디서부터 읽을지', () => {
  it('AC-14904.3 이 기능 전의 저장(asked 없음)은 A49 · A32를 모은 것으로 보고 이어 읽는다', () => {
    expect(recallPlan(history(), RECALL_DEFAULTS, TODAY)).toEqual([THIS_MONTH])
    expect(recallPlan(history(), rulesOf(INJECTION_DEFAULTS), TODAY)).toEqual([THIS_MONTH])
    expect(from(history(), withConj)).toBe(FIRST_DEFAULT)
  })

  it('AC-14904.3 모은 적 없는 코드가 생기면(끈 주사의 코드도) 처음부터 다시 읽는다', () => {
    const asked = { codes: ['A32', 'A49'], from: FIRST_DEFAULT }
    expect(from(history({ asked }), RECALL_DEFAULTS)).toBe('2026-12-01')
    expect(from(history({ asked }), withConj)).toBe(FIRST_DEFAULT)
    expect(from(history({ asked }), rulesOf([...INJECTION_DEFAULTS, { ...conj, enabled: false }]))).toBe(FIRST_DEFAULT)
    expect(from(history({ asked }), onlyConj)).toBe('2026-08-01') // 3달 + 1달 전 달
  })

  it('AC-14904.3 달을 늘려 더 앞 기록이 있어야 하면 처음부터, 줄이면 이어 읽는다', () => {
    const months = (n: number) => rulesOf(INJECTION_DEFAULTS.map((item) => (item.id === 'vitamin-d' ? { ...item, months: n } : item)))
    expect(from(history(), months(12))).toBe('2025-11-01')
    expect(from(history(), months(6))).toBe('2026-12-01')
    expect(from(history(), months(1))).toBe('2026-12-01')
    expect(from(history({ from: '2025-01-01' }), months(12))).toBe('2026-12-01')
  })

  it('AC-14904.3 다 읽은 뒤에는 다시 이어 읽기다. 다음 달에도 그렇다', () => {
    const after = read(history(), withConj)
    expect(after.asked).toEqual({ codes: ['A32', 'A49', 'CJ10'], from: FIRST_DEFAULT })
    expect(recallPlan(after, withConj, TODAY)).toEqual([THIS_MONTH])
    expect(recallPlan(after, withConj, '2027-01-05').map((range) => range.from)).toEqual(['2026-12-01', '2027-01-01'])
    const later = read(after, withConj, [], '2027-01-05')
    expect(later.asked).toEqual(after.asked)
    expect(recallPlan(later, withConj, '2027-01-06').map((range) => range.from)).toEqual(['2027-01-01'])
  })

  it('AC-14904.3 처음 읽는 병원도 다 읽으면 적는다', () => {
    const empty: RecallHistory = { from: null, readThrough: null, records: [] }
    expect(read(empty, RECALL_DEFAULTS).asked).toEqual({ codes: ['A32', 'A49'], from: FIRST_DEFAULT })
  })

  it('AC-14904.3 뺐다가 다시 넣은 코드는 처음부터 다시 읽는다(그 사이 맞은 분이 빠지지 않게)', () => {
    const without = read(history(), rulesOf(INJECTION_DEFAULTS.slice(0, 1)))
    expect(without.asked).toEqual({ codes: ['A49'], from: FIRST_DEFAULT })
    expect(from(without, RECALL_DEFAULTS)).toBe(FIRST_DEFAULT)
  })

  it('AC-14904.3 처음부터 읽은 날이 앞 기록의 처음보다 뒤면 새로 읽은 날을 적는다(그 앞에는 새 코드가 없다)', () => {
    const before = history({ from: '2025-01-01' })
    const after = read(before, withConj)
    expect(after.asked).toEqual({ codes: ['A32', 'A49', 'CJ10'], from: FIRST_DEFAULT })
    expect(after.from).toBe('2025-01-01')
    const longer = rulesOf([...INJECTION_DEFAULTS, { ...conj, months: 12 }])
    expect(from(after, longer)).toBe('2025-11-01')
  })

  it('AC-14904.3 용량 때문에 오래된 기록을 뺐어도 매번 처음부터 읽지 않는다', () => {
    const after = read(history(), withConj)
    const trimmed = { ...after, from: '2026-11-03' } // fitStore가 from을 늦춘 모양
    expect(from(trimmed, withConj)).toBe('2026-12-01')
    expect(fitStore({ v: 1, marks: {}, recall: after }).store.recall.asked).toEqual(after.asked)
  })

  it('AC-14904.3 정한 주사가 하나도 없으면 읽지 않는다: 모은 기록과 읽은 날이 그대로라 다시 정하면 이어진다', () => {
    const before = history({ records: [record('900001', '2026-12-02', 'A49')], asked: { codes: ['A32', 'A49'], from: FIRST_DEFAULT } })
    expect(recallPlan(before, [], TODAY)).toEqual([])
    expect(read(before, [])).toEqual(before)
    expect(from(before, RECALL_DEFAULTS)).toBe('2026-12-01')
  })

  it('AC-14904.3 켠 주사가 없고 모은 적 없는 코드뿐이면 켤 때까지 읽지 않는다', () => {
    const off = rulesOf([{ ...conj, enabled: false }])
    expect(recallPlan(history(), off, TODAY)).toEqual([])
    expect(from(history(), onlyConj)).toBe('2026-08-01')
  })
})

describe('AC-14904.3 다시 읽어도 모은 기록이 남는다', () => {
  const old = [record('900001', '2025-03-02', 'A49'), record('900002', '2026-06-01', 'A49'), record('900003', '2026-12-02', 'A32')]

  it('AC-14904.3 코드를 더해 처음부터 읽으면 앞 코드의 기록도 함께 다시 모이고, 읽지 않은 앞 달은 그대로다', () => {
    const given: Given[] = [['900002', '2026-06-01', 'A49'], ['900003', '2026-12-02', 'A32'], ['900004', '2026-07-10', 'CJ10'], ['900005', '2026-07-11', 'ZZZ']]
    const after = read(history({ from: '2025-01-01', records: old }), withConj, given)
    expect(after.records.map((r) => [r.chart, r.date, r.codes])).toEqual([
      ['900001', '2025-03-02', ['A49']],
      ['900002', '2026-06-01', ['A49']],
      ['900004', '2026-07-10', ['CJ10']],
      ['900003', '2026-12-02', ['A32']],
    ])
    expect(recallCompute(after.records, withConj).map((item) => [item.chart, item.label, item.due])).toContainEqual(['900004', '콘쥬란', '2026-10-10'])
  })

  it('AC-14904.3 조각이 틀려 합치다 멈추면 앞 기록은 그대로다', () => {
    const before = history({ records: old })
    const copy = structuredClone(before)
    const pieces = recallPlan(before, withConj, TODAY).map((range) => pieceOf(range))
    pieces[3] = { ...pieces[3], rx: [['없는칸']] }
    expect(() => mergeRecall(before, pieces, withConj, TODAY)).toThrow(PatientsSourceError)
    expect(before).toEqual(copy)
  })
})

describe('AC-14904.3 저장 모양', () => {
  const saved = (asked: unknown) => ({ ...history(), asked })

  it('AC-14904.3 asked를 그대로 옮기고, 없으면 없는 대로 둔다', () => {
    const asked = { codes: ['A49', 'CJ10'], from: '2026-05-01' }
    expect(validateHistory(saved(asked))).toEqual({ ...history(), asked })
    expect('asked' in validateHistory(history())).toBe(false)
    const after = read(history(), withConj)
    expect(validateHistory(JSON.parse(JSON.stringify(after)))).toEqual(after)
    expect(JSON.stringify(validateHistory(JSON.parse(JSON.stringify(after))))).toBe(JSON.stringify(after))
  })

  it.each([
    ['줄이 아님', 'A49'],
    ['null', null],
    ['코드가 목록이 아님', { codes: 'A49', from: '2026-05-01' }],
    ['코드 모양', { codes: ['a 1'], from: '2026-05-01' }],
    ['코드가 글자가 아님', { codes: [1], from: '2026-05-01' }],
    ['날짜가 아님', { codes: ['A49'], from: '2026-13-01' }],
    ['날짜 없음', { codes: ['A49'] }],
    ['코드가 너무 많음', { codes: Array.from({ length: 201 }, (_, i) => `C${i}`), from: '2026-05-01' }],
  ])('AC-14904.3 asked 모양이 틀리면 그 기록을 쓰지 않는다(이어 읽어 빠뜨리지 않게): %s', (_why, asked) => {
    expect(() => validateHistory(saved(asked))).toThrow(PatientsSourceError)
    expect(() => readStore({ v: 1, marks: {}, recall: saved(asked) })).toThrow('E-STORE-BROKEN')
  })
})
