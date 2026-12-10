import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { ClaimMonth, History, RxLine, Visit } from '@/types/precheck'
import { buildFirst } from './autoBuild'
import { setAt } from './autoFields'
import { evidenceVisits, type AutoEngine } from './autoMeasure'
import { emptyState } from './autoState'
import { createMemoEngine, neutralPhrases } from './index'
import { applyLearned, slotWords } from './learn'
import type { LineFact, Phrases } from './types'

const TODAY = '2026-12-10'
const rx = (code: string, name = code): RxLine => ({ code, name, qty: 1, benefit: true, pay: '급여' })

// ── 지어낸 진료 ─────────────

type Row = { key: string; chart: string; date: string; lines: string[]; rx: RxLine[]; bit: string }
type Make = (i: number) => Pick<Row, 'lines' | 'rx' | 'bit'>

/** 같은 묶음 진료 n번: 차트 charts명이 돌아가며 온다. 같은 환자는 (사흘 × charts)일 뒤에 와 주사 간격 사유가 붙지 않는다 */
function rows(prefix: string, n: number, charts: number, make: Make): Row[] {
  return Array.from({ length: n }, (_, i) => ({ key: `${prefix}${String(i).padStart(2, '0')}`, chart: `${prefix.toUpperCase()}${i % charts}`, date: addDays('2026-09-01', i * 3), ...make(i) }))
}

/** 두 병원이 손으로 정해 둔 칸(연골주사약 · 시술별 약 · 무릎 세트 IA 줄 · 2부위 규칙) — 'hand' 칸이라 저절로 만들기가 건드리지 않는다 */
function clinic(): Phrases {
  let p = neutralPhrases()
  p = setAt(p, '/CODEMAP/X89', { n: '하이알', k: 'drug', rg: 'knee', cartilage: true })
  p = setAt(p, '/procedureDrugs', { KK090: { 하이알: { use: 'include', place: 'afterProc' } }, LA274: { 하이알: { use: 'exclude' } }, LA272: { 하이알: { use: 'exclude' } } })
  p = setAt(p, '/TPL/kneeSetSkipIa', false)
  // 엔진도 좌우 · 붙임표 레벨 · 영어 연골 좌우를 써야 학습 줄에 값이 글자로 남지 않는다(AC-10717.2)
  p = setAt(p, '/TPL/levelSep', 'dash')
  p = setAt(p, '/TPL/cartilageSideLang', 'en')
  p = setAt(p, '/TPL/sideByCode', { LA357: 'keep' })
  return setAt(p, '/TPL/twoSiteRules', 'KK090 = LA274, LA272, LA357\nKK061 = LA358, LA357\nKK062')
}

function monthOf(list: Row[]): ClaimMonth {
  const visits: Visit[] = list.map((row) => ({ key: row.key, chart: row.chart, date: row.date, month: row.date.slice(0, 7), name: `가상${row.chart}`, lines: row.lines, hints: row.lines.map(() => null), rx: row.rx, dx: [], memosInBit: [row.bit] }))
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  const history: History = new Map()
  for (const v of visits) {
    rxByDay.set(v.chart, (rxByDay.get(v.chart) ?? new Map<string, RxLine[]>()).set(v.date, v.rx))
    history.set(v.chart, (history.get(v.chart) ?? new Map<string, { codes: string[]; memo: string }>()).set(v.date, { codes: v.rx.map((row) => row.code), memo: v.memosInBit[0] }))
  }
  return { period: { from: '2026-09-01', to: '2026-10-31' }, visits, history, historyRange: { from: '2025-11-01', to: '2026-10-31' }, rxByDay, rxDayOrder: [], hasDx: false } as unknown as ClaimMonth
}

/** 진짜 엔진(createMemoEngine + 학습 덧씌우기)으로 채운 AutoEngine — Worker와 같은 일을 시험 안에서 한다 */
function realEngine(month: ClaimMonth): AutoEngine {
  type Out = { text: string; facts: LineFact[]; origins: ReturnType<typeof applyLearned>['origins'] }
  const cache = new Map<string, Map<string, Out>>()
  const run = (p: Phrases) => {
    const key = JSON.stringify(p)
    const hit = cache.get(key)
    if (hit) return hit
    const engine = createMemoEngine(p, {})
    const out = new Map<string, Out>()
    for (const v of engine.analyzeMonth(month)) {
      const facts = engine.lineFacts(v)
      const ctx = { codes: new Set(v.rx.map((row) => row.code.toUpperCase())), regions: new Set(facts.flatMap((fact) => fact.regions)), chartText: v.lines.join('\n'), doctors: v.doctors ?? [], words: slotWords(p), facts }
      const learned = applyLearned(engine.fullText(v), p.learned ?? [], ctx, p.TPL.lineJoin, 'origins')
      out.set(v.key, { text: learned.text, facts, origins: learned.origins })
    }
    cache.set(key, out)
    return out
  }
  return {
    render: (p) => new Map([...run(p)].map(([key, row]) => [key, row.text])),
    facts: (p, key) => run(p).get(key)?.facts ?? [],
    origins: (p, key) => run(p).get(key)?.origins ?? [],
  }
}

/** 하이튼튼 모양: 한 줄 · 기호 없음, PDNB 줄은 '{시술} {레벨} 시행함'(차트에 레벨이 없어 [레벨 확인]) */
const hiPhrases = () => setAt(setAt(setAt(clinic(), '/TPL/byProc', { PDNB: '{시술} {레벨} 시행함' }), '/TPL/lineJoin', 'oneLine'), '/TPL/mark', '')
/** 허리 MBB 묶음: 차트 시술 줄에 이유 글이 붙고, 비트 메모는 줄여 한 문장(레벨 모양은 엔진 붙임표와 같음) */
const lumbar: Make = (i) => {
  const side = i % 2 ? 'Both' : 'Rt'
  return {
    lines: [`허리 통증 및 압통 호소로 C-arm guide 하에 ${side} MBB L4-5-S1 시행`, '허리 통증 치료를 위해 척수신경후지차단술 시행', '환측 근막통 동반되어 신경간내시행함'],
    rx: [rx('LA358'), rx('LA357'), rx('KK061')],
    bit: `C-arm guide 하에 ${side} MBB L4-5-S1 , PDNB , 신경간내 주사 시행함`,
  }
}
/** 등 MBB 묶음: 비트 메모가 레벨을 4/5/6처럼 엔진(4-5-6)과 다르게 쓴다 — 레벨이 글자로 굳으면 안 된다 */
const thoracic: Make = (i) => {
  const [side, lv] = [i % 2 ? 'Lt' : 'Rt', i % 3 ? '4/5/6' : '7/8/9']
  return {
    lines: [`흉추부 통증 및 압통 호소로 C-arm guide 하에 ${side} T-MBB ${lv} 시행 (p)`, '흉추부 통증 치료를 위해 척수신경후지차단술 시행', '환측 근막통 동반되어 신경간내시행함'],
    rx: [rx('LA358'), rx('LA357'), rx('KK061')],
    bit: `C-arm guide 하에 ${side} T-MBB ${lv} , PDNB , 신경간내 주사 시행함`,
  }
}
/** PDNB만: 차트엔 레벨이 없고 비트 메모에만 'PDNB L5'로 채움 — 값이 학습에 굳으면 안 된다 */
const filled: Make = () => ({ lines: ['허리 통증 치료를 위해 척수신경후지차단술 시행'], rx: [rx('LA357')], bit: 'PDNB L5 시행함' })

describe('AC-10719.4 빈칸이 남은 묶음 병원도 배운다', () => {
  it('AC-10719.4: 우리 메모마다 [레벨 확인]이 있어도 증거가 되고, 처음 만들기가 같음을 0에서 늘리며 값은 굳지 않는다', async () => {
    const month = monthOf([...rows('l', 24, 8, lumbar), ...rows('t', 12, 4, thoracic), ...rows('f', 9, 3, filled)])
    const engine = realEngine(month)
    const phrases = hiPhrases()
    expect([...engine.render(phrases).values()].every((text) => text.includes('[레벨 확인]'))).toBe(true)
    expect(evidenceVisits(month, phrases, [], engine)).toHaveLength(45)
    const result = await buildFirst({ month, phrases, state: emptyState(), since: null, today: TODAY, forbidden: [], stop: () => false }, engine)
    if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
    expect(result.before).toBe(0)
    expect(result.after).toBeGreaterThanOrEqual(24)
    const out = engine.render(result.phrases)
    expect(out.get('l00')).toBe('C-arm guide 하에 Rt MBB L4-5-S1 , PDNB , 신경간내 주사 시행함')
    expect(out.get('l01')).toBe('C-arm guide 하에 Both MBB L4-5-S1 , PDNB , 신경간내 주사 시행함')
    expect((result.phrases.learned ?? []).some((rule) => /\d/.test(rule.to.replace(/\{[^}]+\}/g, '')) && !/\d/.test(rule.from.replace(/\{[^}]+\}/g, '')))).toBe(false)
    expect(out.get('t00')).not.toContain('4/5/6')
    expect(out.get('f00')).toContain('[레벨 확인]')
  })
})
