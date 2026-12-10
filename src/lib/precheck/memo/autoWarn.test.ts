import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { History, RulesFile, RxLine, Visit } from '@/types/precheck'
import type { AutoEngine, Evidence } from './autoMeasure'
import { MEMO_MUSTS, groupCodes, memoWarns, type MustMatch } from './autoWarn'
import { neutralPhrases } from './index'

// 청구 기준 경고(specs/memo-auto design.md 6절, REQ-10706). 규칙표는 진짜 rules.json을 읽는다. 진료 · 메모는 지어낸 것이다

const RULES = JSON.parse(readFileSync(fileURLToPath(new URL('../data/rules.json', import.meta.url)), 'utf-8')) as RulesFile

const rx = (code: string): RxLine => ({ code, name: code, qty: 1, benefit: true, pay: '급여' })
function evidence(rows: { key: string; codes: string[] }[]): Evidence[] {
  return rows.map(({ key, codes }) => {
    const visit: Visit = { key, chart: `9${key}`, date: '2026-11-10', month: '2026-11', name: '가상', lines: [], hints: [], rx: codes.map(rx), dx: [], memosInBit: ['비트'] }
    return { visit, bit: '비트' }
  })
}
const engineOf = (texts: Record<string, string>): AutoEngine => ({ render: () => new Map(Object.entries(texts)), facts: () => [], origins: () => [] })
function historyOf(rows: { chart: string; date: string; codes: string[]; memo: string }[]): History {
  const out: History = new Map()
  for (const row of rows) {
    const days = out.get(row.chart) ?? new Map<string, { codes: string[]; memo: string }>()
    days.set(row.date, { codes: row.codes, memo: row.memo })
    out.set(row.chart, days)
  }
  return out
}
const codesOf = (match: MustMatch): string[] => ('group' in match ? groupCodes(RULES, match.group) : ['X88'])

describe('MEMO_MUSTS', () => {
  it('AC-10706.1 줄마다 rules.json에 있는 documentation 규칙이고 꼴은 { ruleId, target, need, match, exclude?, test }다', () => {
    expect(MEMO_MUSTS.length).toBeGreaterThanOrEqual(2)
    for (const must of MEMO_MUSTS) {
      const rule = RULES.rules.find((row) => row.id === must.ruleId)
      expect(rule?.type).toBe('documentation')
      expect(Object.keys(must).every((key) => ['ruleId', 'target', 'need', 'match', 'exclude', 'test'].includes(key))).toBe(true)
      expect(must.test).toBeInstanceOf(RegExp)
      expect(typeof must.target === 'string' && typeof must.need === 'string').toBe(true)
      if ('group' in must.match) expect(groupCodes(RULES, must.match.group).length).toBeGreaterThan(0)
    }
  })

  it('AC-10706.1 연골주사 K-L 등급(HY-11)과 신경차단술 좌우(LA-21, 중심부 차단은 뺌)가 꼭 있다', () => {
    const hy = MEMO_MUSTS.find((must) => must.ruleId === 'HY-11')!
    expect(hy).toMatchObject({ target: '연골주사', need: 'K-L 등급', match: { role: 'cartilage' } })
    expect(hy.test.test('Rt knee K-L grade 3/3')).toBe(true)
    expect(hy.test.test('KL 등급 2')).toBe(true)
    expect(hy.test.test('Rt knee 하이알 2차')).toBe(false)
    const la = MEMO_MUSTS.find((must) => must.ruleId === 'LA-21')!
    expect(la).toMatchObject({ target: '신경차단술', need: '좌우', match: { group: 'la_all' }, exclude: ['LA321', 'LA322', 'LA357'] })
    expect(la.test.test('◈SSNB Rt')).toBe(true)
    expect(la.test.test('◈우측 견관절 SSNB')).toBe(true)
    expect(la.test.test('◈SSNB 시행')).toBe(false)
    expect(groupCodes(RULES, 'la_all')).toEqual(expect.arrayContaining(['LA247', 'LA358', 'LA321']))
    expect(groupCodes(RULES, '없는묶음')).toEqual([])
  })
})

describe('memoWarns', () => {
  const titleOf = (id: string) => RULES.rules.find((row) => row.id === id)!.title
  const history = historyOf([
    { chart: 'h1', date: '2026-05-01', codes: ['LA247'], memo: '◈SSNB Rt' },
    { chart: 'h2', date: '2026-05-02', codes: ['LA247'], memo: '◈SSNB' },
    { chart: 'h3', date: '2026-05-03', codes: ['LA247'], memo: '◈SSNB 시행' },
    { chart: 'h4', date: '2026-05-04', codes: ['LA247'], memo: '◈SSNB Lt' },
    { chart: 'h5', date: '2026-05-05', codes: ['LA247'], memo: '◈SSNB' },
    { chart: 'h6', date: '2026-05-06', codes: ['LA247'], memo: '  ' },
    { chart: 'h7', date: '2026-05-07', codes: ['LA358'], memo: '◈MBB L4,5 Rt' },
  ])

  it('AC-10706.2 맞는 진료 3번 이상 · 우리 메모 절반 미만이 test에 맞으면 경고(n · k는 12개월 이력의 그 코드 메모 수 · 맞는 수)', () => {
    const rows = evidence([
      { key: '1', codes: ['LA247'] },
      { key: '2', codes: ['LA247'] },
      { key: '3', codes: ['LA247', 'X19'] },
      { key: '4', codes: ['LA358'] },
    ])
    const phrases = neutralPhrases()
    const snapshot = structuredClone(phrases)
    const warns = memoWarns({ evidence: rows, engine: engineOf({ '1': '◈SSNB', '2': '◈SSNB 시행', '3': '◈SSNB', '4': '◈MBB L4,5 Rt' }), phrases, history, codesOf, rules: RULES.rules })
    expect(warns).toEqual([{ ruleId: 'LA-21', title: titleOf('LA-21'), target: '신경차단술', need: '좌우', code: 'LA247', n: 5, k: 2 }])
    expect(phrases).toEqual(snapshot)
  })

  it('AC-10706.2 절반 이상 맞거나 맞는 진료가 3번 미만이면 경고가 없다', () => {
    const half = evidence([
      { key: '1', codes: ['LA247'] },
      { key: '2', codes: ['LA247'] },
      { key: '3', codes: ['LA247'] },
      { key: '4', codes: ['LA247'] },
    ])
    expect(memoWarns({ evidence: half, engine: engineOf({ '1': '◈SSNB Rt', '2': '◈SSNB Lt', '3': '◈SSNB', '4': '◈SSNB' }), phrases: neutralPhrases(), history, codesOf, rules: RULES.rules })).toEqual([])
    const two = evidence([
      { key: '1', codes: ['LA247'] },
      { key: '2', codes: ['LA247'] },
    ])
    expect(memoWarns({ evidence: two, engine: engineOf({ '1': '◈SSNB', '2': '◈SSNB' }), phrases: neutralPhrases(), history, codesOf, rules: RULES.rules })).toEqual([])
  })

  it('AC-10706.2 뺄 코드(LA321 중심부 차단)만 든 진료는 세지 않는다', () => {
    const central = evidence([
      { key: '1', codes: ['LA321'] },
      { key: '2', codes: ['LA321'] },
      { key: '3', codes: ['LA357'] },
      { key: '4', codes: ['LA321', 'LA247'] },
    ])
    expect(memoWarns({ evidence: central, engine: engineOf({ '1': '◈경막외', '2': '◈경막외', '3': '◈PDNB', '4': '◈SSNB' }), phrases: neutralPhrases(), history, codesOf, rules: RULES.rules })).toEqual([])
  })

  it('AC-10706.2 약 역할로 고르는 줄(연골주사 K-L 등급)도 같은 규칙으로 경고한다', () => {
    const rows = evidence([
      { key: '1', codes: ['KK090', 'X88'] },
      { key: '2', codes: ['KK090', 'X88'] },
      { key: '3', codes: ['KK090', 'X88'] },
    ])
    const kneeHistory = historyOf([
      { chart: 'k1', date: '2026-05-01', codes: ['KK090', 'X88'], memo: '◈Rt knee 하이알 1차 K-L grade 3/3' },
      { chart: 'k2', date: '2026-05-02', codes: ['KK090', 'X88'], memo: '◈Rt knee 하이알 2차' },
    ])
    const warns = memoWarns({ evidence: rows, engine: engineOf({ '1': '◈우측 슬관절 연골주사 1회차', '2': '◈우측 슬관절 연골주사 2회차', '3': '◈좌측 슬관절 연골주사 1회차' }), phrases: neutralPhrases(), history: kneeHistory, codesOf, rules: RULES.rules })
    expect(warns).toEqual([{ ruleId: 'HY-11', title: titleOf('HY-11'), target: '연골주사', need: 'K-L 등급', code: 'X88', n: 2, k: 1 }])
  })
})
