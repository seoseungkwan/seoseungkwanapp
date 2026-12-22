import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { Ask, MemoAutoState, TuneResult } from '@/types/memoAuto'
import type { ClaimMonth, RxLine, Visit } from '@/types/precheck'
import { blockKey, isLearnPath, setAt, siteWordPath } from './autoFields'
import type { AutoEngine } from './autoMeasure'
import { answerAsk, applyPending, emptyState } from './autoState'
import { templateFieldOf } from './autoTemplate'
import { tuneLoad } from './autoTune'
import { SIDE_STYLES, wordRe } from './chart'
import { FIXED_FALLBACK, SITE_FALLBACK } from './engine'
import { createMemoEngine, neutralPhrases, validatePhrases } from './index'
import { applyLearned, slotWords } from './learn'
import type { LineFact, Phrases } from './types'

// 매번 다듬기 · 물음(specs/memo-auto design.md 5절, REQ-10705 · AC-10715.2). 진료 · 차트 · 이름 · 차트번호 · 메모는 모두 지어낸 것이다

// ── 지어낸 진료와 가짜 엔진(autoBuild.test.ts와 같은 꼴) ─────────────

type Spec = { key: string; chart: string; date?: string; code: string; side?: 'rt' | 'lt' | 'both'; site?: string; level?: string; drug?: [string, string]; lines?: string[]; hole?: boolean; bit: string }

const rx = (code: string, name = code): RxLine => ({ code, name, qty: 1, benefit: true, pay: '급여' })
const rxOf = (s: Spec): RxLine[] => [rx(s.code), ...(s.drug ? [rx(s.drug[0], s.drug[1])] : [])]
const PLAIN: Record<string, string> = { rt: 'Rt', lt: 'Lt', both: 'both' }

function sideWord(p: Phrases, side: Spec['side']): string {
  if (!side) return ''
  const style = p.TPL.sideStyle
  const table = typeof style === 'string' && Object.hasOwn(SIDE_STYLES, style) ? SIDE_STYLES[style] : PLAIN
  return table[side]
}
function siteKey(p: Phrases, s: Spec): string {
  const rows = Array.isArray(p.TPL.siteWords) ? p.TPL.siteWords : []
  const hit = rows.find((row) => row.codes.some((code) => code.toUpperCase() === s.code) && (s.lines ?? []).some((line) => new RegExp(wordRe(row.word), 'i').test(line)))
  return hit ? hit.site : (s.site ?? '')
}
function engineLine(p: Phrases, s: Spec): string {
  const field = templateFieldOf(p, s.code, rxOf(s).map((row) => row.code))
  const tpl = field?.template ?? '{시술}'
  const side = sideWord(p, s.side)
  const site = siteKey(p, s)
  const fixed = Array.isArray(p.TPL.fixedPhrases) ? p.TPL.fixedPhrases : FIXED_FALLBACK
  const vars: Record<string, string> = {
    좌우: side,
    부위: site ? String(p.TPL.siteNames?.[site] ?? SITE_FALLBACK[site] ?? site) : '',
    레벨: s.level ?? '',
    시술: [String(p.CODEMAP[s.code]?.n ?? s.code), s.level ? `L${s.level}` : '', side].filter(Boolean).join(' '),
    약제: s.drug ? `(${s.drug[1]})` : '',
    ...Object.fromEntries(fixed.map((row) => [row.token, row.on === false ? '' : row.text])),
  }
  const body = tpl.replace(/\{([^{}]+)\}/g, (all, name: string) => (Object.hasOwn(vars, name) ? vars[name] : all)).replace(/\s+/g, ' ').trim()
  return `${p.TPL.mark ?? '◈'}${s.hole ? '[좌우 확인] ' : ''}${body}`
}
function fakeEngine(specs: Spec[]): AutoEngine {
  const by = new Map(specs.map((s) => [s.key, s]))
  const run = (p: Phrases, s: Spec) => {
    const line = engineLine(p, s)
    const site = siteKey(p, s)
    const facts: LineFact[] = [{ line, codes: [s.code], regions: site ? [site] : [] }]
    const ctx = { codes: new Set(rxOf(s).map((row) => row.code)), regions: new Set(facts[0].regions), chartText: (s.lines ?? []).join('\n'), doctors: [], words: slotWords(p), facts }
    const out = applyLearned(line, p.learned ?? [], ctx, p.TPL.lineJoin, 'origins')
    return { text: out.text, origins: out.origins, facts }
  }
  return {
    render: (p) => new Map(specs.map((s) => [s.key, run(p, s).text])),
    facts: (p, key) => run(p, by.get(key)!).facts,
    origins: (p, key) => run(p, by.get(key)!).origins,
  }
}
const visitOf = (s: Spec): Visit => {
  const date = s.date ?? '2026-11-10'
  const lines = s.lines ?? ['통증']
  return { key: s.key, chart: s.chart, date, month: date.slice(0, 7), name: `가상${s.chart}`, lines, hints: lines.map(() => null), rx: rxOf(s), dx: [], memosInBit: [s.bit] }
}
const monthOf = (specs: Spec[]): ClaimMonth =>
  ({ period: { from: '2026-10-15', to: '2026-11-30' }, visits: specs.map(visitOf), history: new Map(), historyRange: { from: '2025-12-01', to: '2026-11-30' }, rxByDay: new Map(), rxDayOrder: [], hasDx: false }) as unknown as ClaimMonth

function base(): Phrases {
  return setAt(neutralPhrases(), '/CODEMAP/X19', { n: '덱사', k: 'drug', rg: null })
}
function many(n: number, make: (i: number) => Omit<Spec, 'key' | 'chart'>, prefix: string, charts = ['C1', 'C2', 'C3']): Spec[] {
  return Array.from({ length: n }, (_, i) => ({ key: `${prefix}${i}`, chart: charts[i % charts.length], date: addDays('2026-11-02', i), ...make(i) }))
}
const mbb = (n: number, bit: string, prefix: string, charts?: string[]) => many(n, () => ({ code: 'LA358', side: 'rt', level: '4,5', bit }), prefix, charts)
const ia = (n: number, bit: string, prefix: string, charts?: string[]) => many(n, () => ({ code: 'KK090', side: 'rt', site: 'knee', bit }), prefix, charts)
/** 같은 자리를 둘로 갈라 고친 진료(6 : 4) */
const splitSpecs = () => [...ia(6, '◈IA Rt knee 시행', 'a'), ...ia(4, '◈IA knee Rt 시행', 'b', ['C1', 'C2'])]

async function tune(specs: Spec[], opts: { phrases?: Phrases; state?: MemoAutoState; on?: boolean; forbidden?: string[] } = {}): Promise<TuneResult> {
  return tuneLoad(
    { month: monthOf(specs), phrases: opts.phrases ?? base(), state: opts.state ?? emptyState(), on: opts.on ?? true, today: '2026-12-10', forbidden: opts.forbidden ?? [], stop: () => false },
    fakeEngine(specs),
  )
}

// ── 증거 · 후보 ─────────────

describe('다듬기 후보', () => {
  it('AC-10705.1 같은 진료는 같음으로만 세고, 다른 진료는 줄을 갈라 틀 고침만 배운다(값만 고친 줄은 배우지 않음)', async () => {
    const specs = [...mbb(2, '◈MBB L4,5 Rt', 's'), ...mbb(4, '◈MBB L4,5 Rt 시행함', 'e'), ...mbb(2, '◈MBB L3,4 Rt', 'v')]
    const result = await tune(specs)
    expect(result.eval).toEqual({ at: '2026-12-10', from: '2026-10-15', to: '2026-11-30', visits: 8, same: 2 })
    expect(result.pending).toHaveLength(1)
    const after = 'MBB L{레벨} {좌우} 시행함'
    expect(result.pending[0]).toMatchObject({ who: 'auto', at: '2026-12-10', kind: 'line', label: '처방 문구', what: 'LA358 MBB', before: '{시술}', after, ex: '예: MBB L4,5 Rt 시행함', n: 4, of: 8, p: 3 })
    expect(result.pending[0].group).toBeUndefined()
    expect(result.pending[0].id).toMatch(/^c[0-9a-f]{8}$/)
    expect(result.pending[0].edits).toEqual([{ path: '/TPL/byProc/MBB', after }])
    expect(result.asks).toEqual([])
    expect(result.warns).toEqual([])
  })

  it('AC-10705.2 같은 고침이 진료 3번 · 환자 2명 · 고친 진료의 70% 이상이면 후보', async () => {
    const yes = await tune([...mbb(5, '◈MBB L4,5 Rt 시행함', 'a'), ...mbb(2, '◈MBB L4,5 Rt 확인', 'b', ['C1', 'C2'])])
    expect(yes.pending.map((change) => [change.after, change.n, change.of])).toEqual([['MBB L{레벨} {좌우} 시행함', 5, 7]])
    expect(yes.asks).toEqual([])
    const below = await tune([...mbb(4, '◈MBB L4,5 Rt 시행함', 'a'), ...mbb(2, '◈MBB L4,5 Rt 확인', 'b', ['C1', 'C2']), ...mbb(1, '◈MBB L4,5 Rt 끝', 'c')])
    expect(below.pending).toEqual([])
    expect(below.asks).toEqual([])
    const onePatient = await tune(mbb(5, '◈MBB L4,5 Rt 시행함', 'a', ['Z1']))
    expect(onePatient.pending).toEqual([])
  })

  it('AC-10705.2 후보는 AC-10704.6처럼 거른다(금지어 · 막은 열쇠)', async () => {
    expect((await tune(mbb(5, '◈MBB L4,5 Rt 김가상', 'a'), { forbidden: ['김가상'] })).pending).toEqual([])
    const state = { ...emptyState(), blocked: [blockKey({ path: '/TPL/byProc/MBB', after: 'MBB L{레벨} {좌우} 시행함' })] }
    expect((await tune(mbb(5, '◈MBB L4,5 Rt 시행함', 'a'), { state })).pending).toEqual([])
  })

  it('AC-10705.2 모양 고침: 열쇠 = 칸 경로 + 새 값, 근거에 처방 가짓수 k', async () => {
    const result = await tune(mbb(6, '◈MBB L4,5 우측', 'a'))
    expect(result.pending).toHaveLength(1)
    expect(result.pending[0]).toMatchObject({ kind: 'shape', label: '글 모양', what: '좌우 표기', before: 'Rt / Lt', after: '우측 / 좌측', ex: '예: 우측 무릎', n: 6, of: 6, p: 3, k: 1 })
    expect(result.pending[0].edits).toEqual([{ path: '/TPL/sideStyle', after: 'ko' }])
  })

  it('AC-10705.6 값만 고친 줄은 차트 말 짝이 맞을 때만 차트 말 후보가 된다', async () => {
    const specs = [
      ...many(4, () => ({ code: 'KK090', site: 'knee', lines: ['수근관'], bit: '◈IA injection of - wrist' }), 'w', ['W1', 'W2', 'W3']),
      ...many(3, () => ({ code: 'KK090', site: 'knee', lines: ['knee pain'], bit: '◈IA injection of - knee' }), 'k', ['K1', 'K2', 'K3']),
    ]
    const result = await tune(specs)
    const path = siteWordPath({ codes: ['KK090'], word: '수근관' })
    expect(result.pending).toHaveLength(1)
    expect(result.pending[0]).toMatchObject({ kind: 'word', label: '차트 말', what: '차트에 ‘수근관’', before: '부위 knee', after: '부위 손목(wrist)', n: 4, of: 4, p: 3 })
    expect(result.pending[0].edits).toEqual([{ path, after: { codes: ['KK090'], word: '수근관', site: 'wrist' } }])
    const blank = await tune([
      ...many(4, () => ({ code: 'KK090', lines: ['수근관'], bit: '◈IA injection of - wrist' }), 'w', ['W1', 'W2', 'W3']),
      ...many(3, () => ({ code: 'KK090', site: 'knee', lines: ['knee pain'], bit: '◈IA injection of - knee' }), 'k', ['K1', 'K2', 'K3']),
    ])
    expect(blank.pending.find((change) => change.kind === 'word')?.before).toBe('부위를 빈칸으로 둠')
    const noWord = await tune(many(4, () => ({ code: 'KK090', site: 'knee', lines: ['통증 심함'], bit: '◈IA injection of - wrist' }), 'w', ['W1', 'W2', 'W3']))
    expect(noWord.pending.filter((change) => change.kind === 'word' && change.edits[0].path.includes('통증'))).toEqual([])
  })
})

// ── 물음 ─────────────

describe('물음', () => {
  it("AC-10705.3 'hand' 칸을 바꾸는 후보는 넣지 않고 보기 값으로 채운 hand 물음을 만든다", async () => {
    const phrases = setAt(base(), '/TPL/byProc/MBB', 'MBB L{레벨} {좌우}')
    const result = await tune([...mbb(5, '◈MBB Rt L4,5', 'a'), ...mbb(1, '◈MBB L4,5 Rt', 's')], { phrases })
    expect(result.pending).toEqual([])
    expect(result.asks).toHaveLength(1)
    const ask = result.asks[0]
    expect(ask).toMatchObject({ kind: 'hand', key: 'hand:/TPL/byProc/MBB', label: '처방 문구 · 원장님이 정한 문구', what: 'LA358 MBB', of: 6, at: '2026-12-10' })
    expect(ask.id).toMatch(/^a[0-9a-f]{8}$/)
    expect(ask.a).toEqual({ text: 'MBB L4,5 Rt', n: 1, edits: [{ path: '/TPL/byProc/MBB', before: 'MBB L{레벨} {좌우}', after: 'MBB L{레벨} {좌우}' }] })
    expect(ask.b).toEqual({ text: 'MBB Rt L4,5', n: 5, edits: [{ path: '/TPL/byProc/MBB', before: 'MBB L{레벨} {좌우}', after: 'MBB {좌우} L{레벨}' }] })
  })

  it('AC-10705.4 같은 자리를 다르게 고친 두 고침이 둘 다 30% 이상이면 split 물음(서로 다른 곳만 남긴 보기 글)', async () => {
    const result = await tune([...ia(6, '◈IA Rt knee 시행', 'a'), ...ia(4, '◈IA knee Rt 시행', 'b', ['C1', 'C2'])])
    expect(result.pending).toEqual([])
    expect(result.asks).toHaveLength(1)
    const ask = result.asks[0]
    expect(ask).toMatchObject({ kind: 'split', key: 'split:/TPL/iaEtc', label: '처방 문구', what: 'KK090 IA', of: 10 })
    expect(ask.a).toMatchObject({ text: 'Rt knee', n: 6 })
    expect(ask.b).toMatchObject({ text: 'knee Rt', n: 4 })
    expect(ask.a.edits).toEqual([{ path: '/TPL/iaEtc', before: base().TPL.iaEtc, after: 'IA {좌우} {부위} 시행' }])
    expect(ask.b.edits).toEqual([{ path: '/TPL/iaEtc', before: base().TPL.iaEtc, after: 'IA {부위} {좌우} 시행' }])
  })

  it('AC-18902.3 비트 메모마다 부위 앞에 좌우를 적었어도 부위 표기 · 고정 문구 고침을 만들지 않는다', async () => {
    const noSide = (bit: string) => many(6, () => ({ code: 'KK090', site: 'knee', bit }), 'a')
    const plain = await tune(noSide('◈IA injection of - knee'))
    expect(plain.eval).toMatchObject({ visits: 6, same: 6 })
    const paths = (result: TuneResult) => [...result.pending.flatMap((change) => change.edits), ...result.asks.flatMap((ask) => [...ask.a.edits, ...ask.b.edits])].map((one) => one.path)
    for (const site of ['Lt knee', 'L-knee', '좌무릎', 'knee, ankle']) {
      const result = await tune(noSide(`◈IA injection of - ${site}`))
      expect(paths(result).filter((path) => /siteNames|fixedPhrases/.test(path)), site).toEqual([])
      expect(JSON.stringify([result.pending, result.asks])).not.toContain(site)
    }
    // 고정 문구 자리도 같다: 'C-arm guide 하에' 뒤에 좌우 · 레벨을 붙인 메모가 여럿이어도 만들지 않는다
    const guided = setAt(base(), '/TPL/byProc', { MBB: '{시술} {C-arm}' })
    const arm = (word: string) => tune(mbb(6, `◈MBB L4,5 Rt ${word}`, 'a'), { phrases: guided })
    for (const word of ['Rt C-arm guide 하에', 'C-arm/L5 guide 하에', 'C-arm guide 하에 수부에']) expect(paths(await arm(word)).filter((path) => /fixedPhrases/.test(path)), word).toEqual([])
    expect(paths(await arm('C arm guide 하에'))).toEqual(['/TPL/fixedPhrases'])
    // 같은 진료에 이름만 바꾼 것은 지금처럼 부위 표기 고침이다
    const named = await tune(noSide('◈IA injection of - knee joint'))
    expect(named.pending.flatMap((change) => change.edits).map((one) => one.path)).toEqual(['/TPL/siteNames'])
  })

  it('AC-10705.4 모양 물음은 그 항목의 보기 글이다', async () => {
    const result = await tune([...mbb(6, '◈MBB L4,5 우측', 'a'), ...mbb(4, '◈MBB L4,5 RT', 'b', ['C1', 'C2'])])
    expect(result.pending).toEqual([])
    expect(result.asks).toHaveLength(1)
    expect(result.asks[0]).toMatchObject({ kind: 'split', key: 'split:/TPL/sideStyle', label: '글 모양', what: '좌우 표기', of: 10 })
    expect(result.asks[0].a).toEqual({ text: '우측 무릎', n: 6, edits: [{ path: '/TPL/sideStyle', after: 'ko' }] })
    expect(result.asks[0].b).toEqual({ text: 'RT knee', n: 4, edits: [{ path: '/TPL/sideStyle', after: 'upper' }] })
  })

  const open: Ask = {
    id: 'a00000001',
    at: '2026-12-01',
    kind: 'split',
    key: 'split:/TPL/iaEtc',
    label: '처방 문구',
    what: 'KK090 IA',
    a: { text: '앞 글', n: 1, edits: [] },
    b: { text: '뒤 글', n: 1, edits: [] },
    of: 2,
  }

  it('AC-10705.5 답 안 한 물음과 열쇠가 같으면 수만 새로 한다', async () => {
    const result = await tune(splitSpecs(), { state: { ...emptyState(), asks: [open] } })
    expect(result.asks).toEqual([{ ...open, a: { ...open.a, n: 6 }, b: { ...open.b, n: 4 }, of: 10 }])
  })

  it('AC-10705.5 답한 물음 · 막은 열쇠와 같은 물음은 다시 만들지 않는다', async () => {
    const answered = await tune(splitSpecs(), { state: { ...emptyState(), asks: [{ ...open, answer: 'a', answered: '2026-12-05' }] } })
    expect(answered.asks).toEqual([])
    const blocked = await tune(splitSpecs(), { state: { ...emptyState(), blocked: [blockKey({ path: '/TPL/iaEtc', after: 'IA {부위} {좌우} 시행' })] } })
    expect(blocked.asks).toEqual([])
  })
})

// ── 결과 ─────────────

describe('결과', () => {
  const specs = () => [
    ...mbb(2, '◈MBB L4,5 Rt', 's'),
    ...many(3, () => ({ code: 'LA358', side: 'rt', level: '4,5', date: '2026-10-20', bit: '◈MBB L4,5 Rt 시행함' }), 'o'),
    ...mbb(2, '◈MBB L4,5 Rt 시행함', 'e'),
    ...many(2, () => ({ code: 'LA358', side: 'rt', level: '4,5', hole: true, bit: '◈MBB L4,5 Rt' }), 'h'),
  ]

  it('AC-10705.7 · AC-10719.1 결과는 { pending, asks, eval, months, warns }이고 months는 증거 진료(빈칸 진료 포함)만 진료 달마다 센다', async () => {
    const result = await tune(specs())
    expect(Object.keys(result).sort()).toEqual(['asks', 'eval', 'months', 'pending', 'warns'])
    expect(result.months).toEqual({ '2026-10': { v: 3, e: 3 }, '2026-11': { v: 6, e: 4 } })
    expect(result.eval).toEqual({ at: '2026-12-10', from: '2026-10-15', to: '2026-11-30', visits: 9, same: 2 })
    expect(result.pending).toHaveLength(1)
  })

  it('AC-10705.7 · AC-10719.1 on이 거짓이면 pending · asks · warns는 비고 eval · months만 센다', async () => {
    const result = await tune(specs(), { on: false })
    expect(result).toEqual({
      pending: [],
      asks: [],
      warns: [],
      eval: { at: '2026-12-10', from: '2026-10-15', to: '2026-11-30', visits: 9, same: 2 },
      months: { '2026-10': { v: 3, e: 3 }, '2026-11': { v: 6, e: 4 } },
    })
  })

  it('AC-10715.2 다듬기 결과를 넣거나 물음에 답한 설정도 지금 검사를 지나고 phrases에 새 칸이 없다', async () => {
    const start = base()
    const shape = await tune([...mbb(6, '◈MBB L4,5 우측 시행함', 'a'), ...ia(5, '◈IA Rt knee 시행', 'i')], { phrases: start })
    expect(shape.pending.length).toBeGreaterThan(0)
    const applied = applyPending(start, { ...emptyState(), pending: shape.pending }, '2026-12-10')
    expect(applied.applied.length).toBe(shape.pending.length)
    expect(validatePhrases(applied.phrases).ok).toBe(true)
    const split = await tune(splitSpecs(), { phrases: start })
    const answered = answerAsk(start, { ...emptyState(), asks: split.asks }, split.asks[0].id, 'b', '2026-12-10')
    if (answered === 'done') throw new Error('답하지 못함')
    expect(answered.phrases.TPL.iaEtc).toBe('IA {부위} {좌우} 시행')
    expect(validatePhrases(answered.phrases).ok).toBe(true)
    for (const out of [applied.phrases, answered.phrases]) {
      expect(Object.keys(out).every((key) => ['TPL', 'CODEMAP', 'CODEMAP_DEL', 'procedureDrugs', 'memoRules', 'chartWords', 'learned', 'learnKinds', 'learnWait'].includes(key))).toBe(true)
    }
  })
})

// ── 묶음 한 문장(REQ-10717) · 진짜 엔진 ─────────────

/** 묶음 하나를 한 줄로 쓰는 병원의 진료(PDNB 묶음 18번 · MBB 묶음 12번, 지어낸 것) */
function bundleMonth(): ClaimMonth {
  const visit = (key: string, chart: string, date: string, lines: string[], codes: string[], bit: string): Visit => ({ key, chart, date, month: date.slice(0, 7), name: `가상${chart}`, lines, hints: lines.map(() => null), rx: codes.map((code) => rx(code)), dx: [], memosInBit: [bit] })
  const pdnb = Array.from({ length: 18 }, (_, i) => {
    const level = `L${5 - (i % 2)}`
    return visit(`p${i}`, `P${i % 6}`, addDays('2026-10-15', i * 2), ['Rt knee pain', `Rt PDNB ${level}`, 'Rt FNB', 'Rt SNB', 'Rt knee IA'], ['LA357', 'LA274', 'LA272', 'KK090'], `Rt PDNB ${level} FNB,SNB, 관절강내 주사 시행함`)
  })
  const mbbs = Array.from({ length: 12 }, (_, i) => visit(`m${i}`, `M${i % 4}`, addDays('2026-10-15', i * 3), ['LBP', 'Both MBB L4-5-S1', 'PDNB', '신경간내주사'], ['LA358', 'LA357', 'KK061'], 'C-arm guide하 Both MBB L4-5-S1, PDNB, 신경간내주사 시행함'))
  return { period: { from: '2026-10-15', to: '2026-11-30' }, visits: [...pdnb, ...mbbs], history: new Map(), historyRange: { from: '2025-12-01', to: '2026-11-30' }, rxByDay: new Map(), rxDayOrder: [], hasDx: false } as unknown as ClaimMonth
}
/** 그 병원이 손으로 정해 둔 칸(무릎 세트 IA 줄 · 2부위 규칙) */
/** 엔진도 좌우 · 붙임표 레벨 · 영어 연골 좌우를 써야 학습 줄에 값이 글자로 남지 않는다(AC-10717.2) */
const bundleClinic = () => {
  let p = setAt(setAt(neutralPhrases(), '/TPL/kneeSetSkipIa', false), '/TPL/twoSiteRules', 'KK090 = LA274, LA272, LA357\nKK061 = LA358, LA357\nKK062')
  p = setAt(p, '/TPL/levelSep', 'dash')
  p = setAt(p, '/TPL/cartilageSideLang', 'en')
  return setAt(p, '/TPL/sideByCode', { LA357: 'keep' })
}
/** 진짜 엔진(createMemoEngine + 학습 덧씌우기) */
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
async function tuneBundle(opts: { phrases?: Phrases; state?: MemoAutoState; on?: boolean } = {}): Promise<TuneResult> {
  const month = bundleMonth()
  return tuneLoad({ month, phrases: opts.phrases ?? bundleClinic(), state: opts.state ?? emptyState(), on: opts.on ?? true, today: '2026-12-10', forbidden: [], stop: () => false }, realEngine(month))
}
const isSentence = (what: string) => what.startsWith('한 줄 문장')

describe('묶음 한 문장 다듬기', () => {
  it('AC-10717.5 다듬기도 같은 조건 · 같은 거르기로 틀과 학습 줄을 바뀜 하나로 만들어 다음에 넣을 것에 둔다', async () => {
    const start = bundleClinic()
    const result = await tuneBundle({ phrases: start })
    expect(result.eval).toMatchObject({ visits: 30, same: 0 })
    const sentence = result.pending.filter((change) => isSentence(change.what))
    expect(sentence).toHaveLength(1)
    expect(sentence[0]).toMatchObject({ who: 'auto', at: '2026-12-10', kind: 'shape', label: '글 모양', what: '한 줄 문장 · 묶음 2개', n: 30, of: 30, p: 10 })
    expect(sentence[0].group).toBeUndefined()
    expect(sentence[0].edits[0]).toEqual({ path: '/TPL/sentence', before: '', after: '{좌우} {시술목록} 시행함' })
    expect(sentence[0].edits.length).toBeGreaterThan(1)
    expect(sentence[0].edits.slice(1).every((edit) => isLearnPath(edit.path))).toBe(true)
    const applied = applyPending(start, { ...emptyState(), pending: result.pending }, '2026-12-10')
    expect(applied.applied.map((change) => change.id)).toContain(sentence[0].id)
    expect(applied.phrases.TPL.sentence).toBe('{좌우} {시술목록} 시행함')
    expect(validatePhrases(applied.phrases).ok).toBe(true)
  })

  it("AC-10717.5 틀 칸이 'hand'면 틀도 묶음 학습도 만들지 않는다", async () => {
    const result = await tuneBundle({ state: { ...emptyState(), origin: { '/TPL/sentence': { who: 'hand' } } } })
    expect(result.pending.some((change) => isSentence(change.what) || change.label === '묶음 문장')).toBe(false)
  })

  it('AC-10717.5 on이 거짓이면 묶음 후보도 만들지 않는다(셈만)', async () => {
    const result = await tuneBundle({ on: false })
    expect(result.pending).toEqual([])
    expect(result.eval).toMatchObject({ visits: 30, same: 0 })
  })

  it('AC-10717.5 틀이 이미 있으면 묶음마다 학습 줄 바뀜(묶음 문장)만 다음에 넣을 것에 둔다', async () => {
    const start = setAt(bundleClinic(), '/TPL/sentence', '{좌우} {시술목록} 시행함')
    const result = await tuneBundle({ phrases: start })
    expect(result.pending.some((change) => isSentence(change.what))).toBe(false)
    const bundle = result.pending.filter((change) => change.label === '묶음 문장')
    expect(bundle).toHaveLength(2)
    for (const change of bundle) {
      expect(change).toMatchObject({ kind: 'line', who: 'auto' })
      expect(change.edits).toHaveLength(1)
      expect(isLearnPath(change.edits[0].path)).toBe(true)
    }
    expect(bundle.map((change) => change.what)).toEqual(['KK090 IA 외 3개', 'KK061 신경간내주사 외 2개'])
  })
})
