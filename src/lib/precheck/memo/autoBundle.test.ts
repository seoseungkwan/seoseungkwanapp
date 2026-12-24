import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { BuildResult, MemoAutoState } from '@/types/memoAuto'
import type { ClaimMonth, History, RxLine, Visit } from '@/types/precheck'
import { buildFirst, readEvidence, type Draft, type FieldSet } from './autoBuild'
import { BUNDLE_RULES, bundleDrafts } from './autoBundle'
import { autoLearnId, blockKey, isLearnPath, learnPath, setAt } from './autoFields'
import { evidenceVisits, measure, type AutoEngine } from './autoMeasure'
import { applyPending, emptyState, revertChange } from './autoState'
import { tuneLoad } from './autoTune'
import { createMemoEngine, neutralPhrases, validatePhrases } from './index'
import { applyLearned, autoLearn, leftValues, lineSlots, slotWords } from './learn'
import type { LearnRule, LineFact, Phrases } from './types'

// 묶음 한 문장(specs/memo-auto design.md 4-3절, REQ-10717). 진짜 엔진(createMemoEngine + 학습 덧씌우기)으로 잰다.
// 진료 · 차트 · 이름 · 차트번호 · 메모는 모두 지어낸 것이다

const TODAY = '2026-12-10'
const rx = (code: string, name = code): RxLine => ({ code, name, qty: 1, benefit: true, pay: '급여' })

// ── 지어낸 진료 ─────────────

type Row = { key: string; chart: string; date: string; lines: string[]; rx: RxLine[]; bit: string }
type Make = (i: number) => Pick<Row, 'lines' | 'rx' | 'bit'>

/** 같은 묶음 진료 n번: 차트 charts명이 돌아가며 온다. 같은 환자는 (사흘 × charts)일 뒤에 와 주사 간격 사유가 붙지 않는다 */
function rows(prefix: string, n: number, charts: number, make: Make): Row[] {
  return Array.from({ length: n }, (_, i) => ({ key: `${prefix}${String(i).padStart(2, '0')}`, chart: `${prefix.toUpperCase()}${i % charts}`, date: addDays('2026-09-01', i * 3), ...make(i) }))
}

const PDNB_CODES = ['KK090', 'LA272', 'LA274', 'LA357']
const MBB_CODES = ['KK061', 'LA357', 'LA358']
const CART_CODES = ['KK090', 'LA272', 'LA274']

/** 무릎 세트 + PDNB(레벨 L4 · L5): 'Rt PDNB L5 FNB,SNB, 관절강내 주사 시행함' */
const pdnb: Make = (i) => {
  const level = `L${5 - (i % 2)}`
  return { lines: ['Rt knee pain', `Rt PDNB ${level}`, 'Rt FNB', 'Rt SNB', 'Rt knee IA'], rx: [rx('LA357'), rx('LA274'), rx('LA272'), rx('KK090')], bit: `Rt PDNB ${level} FNB,SNB, 관절강내 주사 시행함` }
}
/** 'C-arm guide하 Both MBB L4-5-S1, PDNB, 신경간내주사 시행함' */
const mbb: Make = () => ({ lines: ['LBP', 'Both MBB L4-5-S1', 'PDNB', '신경간내주사'], rx: [rx('LA358'), rx('LA357'), rx('KK061')], bit: 'C-arm guide하 Both MBB L4-5-S1, PDNB, 신경간내주사 시행함' })
/** 'Rt 슬관절 연골주사 N회차 , FNB, SNB 시행함' + K-L 줄. 회차(1 · 2 · 3)가 진료마다 다르다 */
const cartilage =
  (kl: string, end = '시행함'): Make =>
  (i) => {
    const round = (i % 3) + 1
    return {
      lines: ['Rt knee OA', 'KLG 2/2', `하이알 Rt knee ${round}차`, 'Rt FNB', 'Rt SNB'],
      rx: [rx('KK090'), rx('X89', '하이알주'), rx('LA274'), rx('LA272')],
      bit: `Rt 슬관절 연골주사 ${round}회차 , FNB, SNB ${end}\n${kl}`,
    }
  }
/** (가) 묶음 하나를 한 줄로 쓰는 병원: 묶음 진료 40번 · 환자 15명 */
const sentenceClinic = (kl = 'X-ray 12/05') => [...rows('p', 16, 6, pdnb), ...rows('m', 12, 4, mbb), ...rows('k', 12, 5, cartilage(kl))]
/** (나) 시술마다 줄을 쓰는 병원(같은 묶음 진료 40번 · 줄 앞에 좌우를 적음) */
const lineClinic = () => [
  ...rows('p', 16, 6, (i) => ({ ...pdnb(i), bit: `◈Rt PDNB L${5 - (i % 2)}\n◈Rt FNB\n◈Rt SNB\n◈Rt IA injection of - knee` })),
  ...rows('m', 12, 4, (i) => ({ ...mbb(i), bit: '◈Both MBB L4,5,S1\n◈PDNB\n◈신경간내주사' })),
  ...rows('k', 12, 5, (i) => ({ ...cartilage('')(i), bit: `◈우측 슬관절 강내 연골주사 ${(i % 3) + 1}회차\n◈Rt FNB\n◈Rt SNB\n◈K-L grade (2)/(2)` })),
]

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
const handOf = (p: Phrases) => [p.CODEMAP.X89, p.procedureDrugs, p.TPL.kneeSetSkipIa, p.TPL.twoSiteRules, p.TPL.levelSep, p.TPL.cartilageSideLang, p.TPL.sideByCode]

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

function draftsOf(list: Row[], phrases: Phrases, state: MemoAutoState = emptyState()): Draft[] {
  const month = monthOf(list)
  const engine = realEngine(month)
  const evidence = evidenceVisits(month, phrases, state.changes, engine)
  return bundleDrafts({ reads: readEvidence(evidence, phrases, engine, []), phrases, state, engine, forbidden: [], today: TODAY })
}
async function build(list: Row[], phrases = clinic(), state = emptyState()) {
  const month = monthOf(list)
  const engine = realEngine(month)
  const result = await buildFirst({ month, phrases, state, since: null, today: TODAY, forbidden: [], stop: () => false }, engine)
  return { result, month, engine }
}
function asMade(result: BuildResult) {
  if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
  return result
}
const setsOf = (draft: Draft) => draft.sets as readonly FieldSet[]
const rulesOf = (draft: Draft) => setsOf(draft).flatMap((set) => (isLearnPath(set.path) ? [set.after as LearnRule] : []))
const covers = (rule: LearnRule, codes: readonly string[]) => codes.every((code) => rule.when.codes.some((item) => item.toUpperCase() === code))
const isSentence = (what: string) => what.startsWith('한 줄 문장')

// ── 틀 만들기 조건 ─────────────

describe('AC-10717.1 한 줄 문장 틀', () => {
  it('AC-10717.1 묶음 진료 30번 이상 · 줄을 묶어 쓴 진료 60% 이상 · 틀 칸이 비었으면 틀 하나를 만들고 끝 낱말 1등(60% 이상)을 붙인다', () => {
    expect(BUNDLE_RULES).toMatchObject({ visits: 30, share: 60, ending: 60, gain: 3 })
    const drafts = draftsOf(sentenceClinic(), clinic())
    expect(drafts).toHaveLength(1)
    expect(setsOf(drafts[0])[0]).toEqual({ path: '/TPL/sentence', after: '{좌우} {시술목록} 시행함' })
    // 경계: 묶음 진료가 딱 30번이어도 만든다
    expect(draftsOf([...rows('p', 18, 6, pdnb), ...rows('m', 12, 4, mbb)], clinic())).toHaveLength(1)
  })

  it('AC-10717.1 끝 낱말 1등이 60% 미만이면 {좌우} {시술목록}만', () => {
    const list = [...rows('p', 16, 6, pdnb), ...rows('m', 12, 4, (i) => ({ ...mbb(i), bit: mbb(i).bit.replace(/시행함$/, '시행') })), ...rows('k', 12, 5, cartilage('K-L grade (2)/(2)', '마침'))]
    const drafts = draftsOf(list, clinic())
    expect(drafts).toHaveLength(1)
    expect(setsOf(drafts[0])[0]).toEqual({ path: '/TPL/sentence', after: '{좌우} {시술목록}' })
  })

  it("AC-10717.1 묶음 진료 30번 미만 · 줄마다 쓴 진료가 많음 · 틀 칸이 'hand' — 하나라도 안 맞으면 틀도 묶음 학습도 없다", () => {
    expect(draftsOf([...rows('p', 17, 6, pdnb), ...rows('m', 12, 4, mbb)], clinic())).toEqual([])
    expect(draftsOf(lineClinic(), clinic())).toEqual([])
    const hand: MemoAutoState = { ...emptyState(), origin: { '/TPL/sentence': { who: 'hand' } } }
    expect(draftsOf(sentenceClinic(), clinic(), hand)).toEqual([])
  })
})

// ── 묶음 학습 ─────────────

describe('AC-10717.2 묶음 학습', () => {
  it('AC-10717.2 묶음마다 대표 진료 하나로 autoLearn — 학습 줄은 그 묶음 코드를 모두 담고 on · left 0 · 오늘 · autoLearnId 번호다', () => {
    const [draft] = draftsOf(sentenceClinic('K-L grade (2)/(2)'), clinic())
    const rules = rulesOf(draft)
    // PDNB 묶음 1 · MBB 묶음 1 · 연골주사 묶음은 회차마다 1
    expect(rules).toHaveLength(5)
    expect(setsOf(draft).slice(1).map((set) => set.path)).toEqual(rules.map((rule) => learnPath(rule.id)))
    for (const rule of rules) {
      expect(rule).toMatchObject({ on: true, left: 0, made: TODAY })
      expect(rule.id).toMatch(/^l[0-9a-f]{8}$/)
      expect([PDNB_CODES, MBB_CODES, CART_CODES].some((codes) => covers(rule, codes))).toBe(true)
    }
    // 진료 수가 많은 묶음부터
    expect(rules[0]).toMatchObject({ kind: 'replace', from: '{좌우} PDNB {레벨}, FNB, SNB, IA injection of - {부위} 시행함', to: '{좌우} PDNB {레벨} FNB,SNB, 관절강내 주사 시행함', after: '' })
    expect(covers(rules[0], PDNB_CODES)).toBe(true)
    expect(rules[0].id).toBe(autoLearnId(rules[0], []))
    expect(rules[1]).toMatchObject({ kind: 'replace', from: '{좌우} MBB {레벨}, PDNB, 신경간내주사 시행함', to: 'C-arm guide하 {좌우} MBB {레벨}, PDNB, 신경간내주사 시행함' })
    expect(covers(rules[1], MBB_CODES)).toBe(true)
  })

  it('AC-10717.2 회차처럼 학습 칸이 아닌 값이 다르면 우리 메모 모양이 달라 다른 묶음이 된다(회차마다 학습 한 줄)', () => {
    const [draft] = draftsOf(sentenceClinic('K-L grade (2)/(2)'), clinic())
    const rounds = rulesOf(draft).filter((rule) => rule.from.includes('연골주사'))
    expect(rounds.map((rule) => rule.from).sort()).toEqual([1, 2, 3].map((round) => `{좌우} {부위} 강내 연골주사 ${round}회차, FNB, SNB 시행함`))
    expect(rounds.map((rule) => rule.to).sort()).toEqual([1, 2, 3].map((round) => `{좌우} {부위} 연골주사 ${round}회차 , FNB, SNB 시행함`))
    for (const rule of rounds) expect(covers(rule, CART_CODES)).toBe(true)
  })

  it('AC-10717.2 날짜 모양 줄(X-ray 12/05)처럼 걸러진 줄이 있어 대표 진료를 그대로 만들지 못하는 묶음은 그 묶음 학습을 모두 버린다', () => {
    const [draft] = draftsOf(sentenceClinic(), clinic())
    const rules = rulesOf(draft)
    expect(rules).toHaveLength(2)
    expect(rules.some((rule) => /연골주사|12\/05/.test(JSON.stringify(rule)))).toBe(false)
  })

  it('AC-10717.2 바탕 학습 줄 수 + 넣을 줄 수가 학습 한도를 넘게 되면 그 뒤 묶음(진료가 적은 묶음)은 이번에 만들지 않는다', () => {
    const filler: LearnRule[] = Array.from({ length: 299 }, (_, i) => ({
      id: `l${i.toString(16).padStart(8, '0')}`,
      name: 'ZZ999',
      kind: 'replace',
      from: `옛 줄 ${i}`,
      to: `새 줄 ${i}`,
      after: '',
      when: { codes: ['ZZ999'], regions: [], chartWords: [], withCodes: [], doctors: [] },
      on: false,
      left: 0,
      made: '2026-01-01',
    }))
    const phrases: Phrases = { ...clinic(), learned: filler }
    expect(validatePhrases(phrases).ok).toBe(true)
    const [draft] = draftsOf(sentenceClinic(), phrases)
    const rules = rulesOf(draft)
    expect(rules).toHaveLength(1)
    expect(covers(rules[0], PDNB_CODES)).toBe(true)
    expect(draft.what).toBe('한 줄 문장 · 묶음 1개')
  })
})

// ── 바뀜 하나 · 재기 · 되돌리기 ─────────────

describe('AC-10717.3 틀과 학습 줄을 바뀜 하나로', () => {
  it('AC-10717.3 틀과 학습 줄 모두가 바뀜 하나 — 글 모양 · 한 줄 문장 · 묶음 수 · 보기 값으로만 채운 글 · 근거 수 · 늘어야 할 같음 수 3', () => {
    const [draft] = draftsOf(sentenceClinic(), clinic())
    expect(draft).toMatchObject({
      kind: 'shape',
      label: '글 모양',
      what: '한 줄 문장 · 묶음 2개',
      before: '줄마다 따로',
      after: 'Rt IA, FNB, SNB 시행함',
      n: 28,
      of: 40,
      p: 15,
      touches: 'all',
      minGain: 3,
    })
    // 자리 증거는 학습을 만든 묶음의 코드가 든 진료로 센다('한 줄 문장 틀' 글은 우리 메모에 나오지 않아 칸 글로는 셀 수 없다)
    expect(draft.place).toEqual({ kind: 'code', codes: [...new Set([...PDNB_CODES, ...MBB_CODES])].sort() })
    // 같은 보기 글이 두 번 보이지 않게 ex는 없다(AC-10717.3, 2026-12-10 화면 사진)
    expect(draft.ex).toBeUndefined()
    expect(draft.learn).toBeUndefined()
  })

  it('AC-10717.2 엔진 메모에 좌우가 없어 학습 줄이 대표 진료의 Rt를 글자 그대로 쓰게 되는 병원(Rt 2번 + Lt 28번)은 묶음 학습도 틀도 넣지 않는다', async () => {
    const toLeft = (row: ReturnType<Make>) => ({ ...row, lines: row.lines.map((line) => line.replace(/\bRt\b/g, 'Lt')), bit: row.bit.replace(/\bRt\b/g, 'Lt') })
    const list = rows('p', 30, 6, (i) => (i < 2 ? pdnb(i) : toLeft(pdnb(i))))
    const noSide = setAt(clinic(), '/TPL/sideByCode', {})
    expect(draftsOf(list, noSide)).toEqual([])
    const { result } = await build(list, noSide)
    const changes = result.kind === 'made' ? result.changes : []
    expect(changes.some((change) => isSentence(change.what))).toBe(false)
  })

  it('AC-10717.3 묶음 학습 후보가 하나도 없으면 틀도 넣지 않는다', () => {
    expect(draftsOf(rows('k', 30, 10, cartilage('X-ray 12/05')), clinic())).toEqual([])
  })

  it('AC-10717.3 되돌리면 틀과 학습 줄이 함께 빠지고(바뀜 하나), 막은 열쇠로 다시 만들지 않는다', async () => {
    const { result, month, engine } = await build(sentenceClinic())
    const made = asMade(result)
    const change = made.changes.find((row) => isSentence(row.what))!
    const learned = change.edits.filter((edit) => isLearnPath(edit.path))
    expect(learned.length).toBeGreaterThan(0)
    const back = revertChange(made.phrases, { ...emptyState(), origin: made.origin, changes: made.changes }, change.id, '2026-12-11')
    if (typeof back === 'string') throw new Error(back)
    expect(back.phrases.TPL.sentence).toBe('')
    for (const edit of learned) expect((back.phrases.learned ?? []).some((rule) => learnPath(rule.id) === edit.path)).toBe(false)
    for (const edit of change.edits) expect(back.state.blocked).toContain(blockKey(edit))
    const again = await buildFirst({ month, phrases: back.phrases, state: back.state, since: null, today: '2026-12-11', forbidden: [], stop: () => false }, engine)
    const changes = again.kind === 'made' ? again.changes : []
    expect(changes.some((row) => isSentence(row.what) || row.label === '묶음 문장')).toBe(false)
    expect((again.kind === 'made' ? again.phrases : back.phrases).TPL.sentence).toBe('')
  })
})

// ── 지금 틀이 있을 때 ─────────────

describe('AC-10717.4 지금 틀로 학습 후보만', () => {
  const withSentence = () => setAt(clinic(), '/TPL/sentence', '{좌우} {시술목록} 시행함')

  it('AC-10717.4 TPL.sentence가 이미 있으면(사람이 정한 칸이어도) 틀은 만들지 않고 묶음마다 학습 줄 바뀜 하나씩(묶음 문장)', () => {
    const drafts = draftsOf(sentenceClinic('K-L grade (2)/(2)'), withSentence())
    expect(drafts).toHaveLength(5)
    for (const draft of drafts) {
      expect(setsOf(draft)).toHaveLength(1)
      expect(setsOf(draft)[0]).toEqual({ path: learnPath(draft.learn!.id), after: draft.learn })
      expect(draft).toMatchObject({ kind: 'line', label: '묶음 문장' })
      expect(draft.ex).toBeUndefined()
      expect(draft.minGain).toBeUndefined()
    }
    expect(drafts[0]).toMatchObject({
      what: 'KK090 IA 외 3개',
      before: 'Rt PDNB L4,5, FNB, SNB, IA injection of - knee 시행함',
      after: 'Rt PDNB L4,5 FNB,SNB, 관절강내 주사 시행함',
      n: 16,
      of: 16,
      p: 6,
      touches: PDNB_CODES,
      place: { kind: 'code', codes: PDNB_CODES },
    })
    expect(drafts[1]).toMatchObject({ what: 'KK061 신경간내주사 외 2개', n: 12, of: 12, p: 4, touches: MBB_CODES })
    expect(drafts.slice(2).map((draft) => [draft.what, draft.n, draft.of, draft.p])).toEqual([1, 2, 3].map(() => ['KK090 IA 외 2개', 4, 4, 4]))
  })

  it('AC-10717.4 처음 만들기는 그 학습 줄을 넣고, 사람이 정한 틀은 그대로다', async () => {
    const start = withSentence()
    const made = asMade((await build(sentenceClinic(), start)).result)
    const bundle = made.changes.filter((change) => change.label === '묶음 문장')
    expect(bundle.length).toBeGreaterThanOrEqual(2)
    for (const change of bundle) expect(change).toMatchObject({ kind: 'line', group: 'first', who: 'auto' })
    expect(made.changes.some((change) => isSentence(change.what))).toBe(false)
    expect(made.phrases.TPL.sentence).toBe('{좌우} {시술목록} 시행함')
    expect(made.after).toBeGreaterThan(made.before)
  })
})

// ── 지어낸 병원 둘 ─────────────

describe('AC-10717.6 지어낸 병원 둘(진짜 엔진)', () => {
  it("AC-10717.6 (가) 묶음 하나를 한 줄로 쓰는 병원: 바뀜에 '한 줄 문장'이 있고 묶음 진료 같음 수가 늘며 학습 줄은 모두 그 묶음 코드를 담는다", async () => {
    const start = clinic()
    const { result, month, engine } = await build(sentenceClinic(), start)
    const made = asMade(result)
    expect(made.changes.filter((change) => isSentence(change.what))).toHaveLength(1)
    expect(made.phrases.TPL.sentence).toBe('{좌우} {시술목록} 시행함')
    // 증거는 모두 묶음 진료다
    const evidence = evidenceVisits(month, start, [], engine)
    expect(evidence).toHaveLength(40)
    expect(made.visits).toBe(40)
    expect(made.before).toBe(measure(start, evidence, engine).same)
    expect(made.after).toBe(measure(made.phrases, evidence, engine).same)
    expect(made.after - made.before).toBeGreaterThanOrEqual(BUNDLE_RULES.gain)
    expect(made).toMatchObject({ before: 0, after: 28 })
    const rules = made.phrases.learned ?? []
    expect(rules.length).toBeGreaterThan(0)
    for (const rule of rules) expect([PDNB_CODES, MBB_CODES, CART_CODES].some((codes) => covers(rule, codes))).toBe(true)
    // 연골주사 묶음은 K-L 줄을 지우지 않는다
    const ours = engine.render(made.phrases)
    for (const row of evidence.filter((item) => item.visit.key.startsWith('k'))) expect(ours.get(row.visit.key)).toContain('K-L grade')
    expect(validatePhrases(made.phrases).ok).toBe(true)
    expect(handOf(made.phrases)).toEqual(handOf(start))
  })

  it('AC-10717.6 (나) 시술마다 줄을 쓰는 병원: 한 줄 문장도 묶음 학습도 생기지 않는다', async () => {
    const start = clinic()
    const { result } = await build(lineClinic(), start)
    const out = result.kind === 'made' ? result.phrases : start
    const changes = result.kind === 'made' ? result.changes : []
    expect(changes.some((change) => isSentence(change.what) || change.label === '묶음 문장')).toBe(false)
    expect(out.TPL.sentence ?? '').toBe('')
    expect((out.learned ?? []).filter((rule) => rule.when.codes.length > 1)).toEqual([])
    expect(validatePhrases(out).ok).toBe(true)
    expect(handOf(out)).toEqual(handOf(start))
  })
})

describe('AC-10704.12 K-L 등급 줄이 든 연골주사 묶음', () => {
  it("AC-10704.12 'K-L Grade (2/2)' 줄은 날짜가 아니라서 연골주사 묶음도 회차마다 학습 줄이 생기고(K-L 틀이 같으면 K-L 줄은 배우지 않음) 그 코드를 모두 담는다", () => {
    const [draft] = draftsOf(sentenceClinic('K-L Grade (2/2)'), setAt(clinic(), '/TPL/klg', 'K-L Grade ({KL1}/{KL2})'))
    const knee = rulesOf(draft).filter((rule) => /연골주사/.test(rule.to))
    for (const rule of knee) expect(covers(rule, CART_CODES)).toBe(true)
    expect(knee.map((rule) => rule.to).sort()).toEqual([1, 2, 3].map((round) => `{좌우} {부위} 연골주사 ${round}회차 , FNB, SNB 시행함`))
  })
  it("AC-10717.2 K-L 틀이 달라 'K-L Grade (2/2)'가 글자로 남는 학습은 버린다 — 등급이 다른 환자에게 2/2를 쓰지 않는다", () => {
    const [draft] = draftsOf(sentenceClinic('K-L Grade (2/2)'), clinic())
    expect(rulesOf(draft).some((rule) => /연골주사|K-L/.test(rule.to))).toBe(false)
  })
})

describe('AC-10717.2 글자로 남은 좌우 · 레벨 · 부위 값', () => {
  it("AC-10717.2 엔진은 '우측'인데 비트는 'Rt'라 'Rt'가 글자로 남는 묶음은 학습을 모두 버린다 — Lt 진료에 Rt를 쓰지 않는다", () => {
    const [draft] = draftsOf(sentenceClinic('K-L Grade (2/2)'), setAt(clinic(), '/TPL/cartilageSideLang', 'ko'))
    const rules = rulesOf(draft)
    expect(rules.some((rule) => /연골주사/.test(rule.to))).toBe(false)
    expect(rules.every((rule) => !/(^|\s)(Rt|Lt|Both)(\s|$)/i.test(rule.to))).toBe(true)
  })
})

describe('AC-19802.1 묶음 학습에 글자로 남은 부위(memo-learn-value AC-19001.6을 바꿈)', () => {
  const clinicWith = (bit: string) => [...rows('p', 16, 6, pdnb), ...rows('m', 12, 4, (i) => ({ ...mbb(i), bit })), ...rows('k', 12, 5, cartilage('X-ray 12/05'))]
  it("AC-19802.1 비트 글에 '허리'가 더 있는 MBB 묶음은 배우지 않는다 — 묶음 학습에는 부위 조건이 없어 같은 처방의 목 환자 메모에도 '허리'가 나온다", () => {
    const [draft] = draftsOf(clinicWith('C-arm guide하 허리 Both MBB L4-5-S1, PDNB, 신경간내주사 시행함'), clinic())
    expect(rulesOf(draft).some((rule) => covers(rule, PDNB_CODES))).toBe(true)
    expect(rulesOf(draft).some((rule) => covers(rule, MBB_CODES))).toBe(false)
  })
  it("AC-19802.3 허리 레벨 앞의 홀로 선 L('L MBB')은 좌우가 아니라 전처럼 묶음 학습이 생긴다", () => {
    const [draft] = draftsOf(clinicWith('C-arm guide하 L MBB Both L4-5-S1, PDNB, 신경간내주사 시행함'), clinic())
    expect(rulesOf(draft).some((rule) => covers(rule, MBB_CODES) && rule.to.includes('L MBB {좌우} {레벨}'))).toBe(true)
  })
})

// 2026-12-10 독립 검토: 칸이 아닌 숫자(K-L 등급)가 학습 줄에 글자로 굳어 다른 등급 진료에 쓰이던 것
/** 연골주사 묶음: 차트 KLG 2/2 진료 10번 · 3/3 진료 2번, 비트는 'K-L grade {등급}'(숫자 하나) */
const gradeCart: Make = (i) => {
  const grade = i % 5 === 4 ? 3 : 2
  return {
    lines: ['Rt knee OA', `KLG ${grade}/${grade}`, '하이알 Rt knee 1차', 'Rt FNB', 'Rt SNB'],
    rx: [rx('KK090'), rx('X89', '하이알주'), rx('LA274'), rx('LA272')],
    bit: `Rt 슬관절 연골주사 1회차 , FNB, SNB 시행함\nK-L grade ${grade}`,
  }
}
const gradeClinic = () => [...rows('p', 16, 6, pdnb), ...rows('m', 12, 4, mbb), ...rows('k', 12, 5, gradeCart)]
const digitsOf = (text: string) => text.replace(/\{[^}]+\}/g, ' ').match(/\d+/g) ?? []

describe('AC-10717.2 학습 줄에 굳은 숫자', () => {
  it('AC-10717.2 to · after에 from에 없는 숫자(K-L 등급)가 글자로 있는 묶음 학습은 만들지 않는다', () => {
    const drafts = draftsOf(gradeClinic(), setAt(clinic(), '/TPL/klg', 'K-L grade {KL1}/{KL2}'))
    const rules = drafts.flatMap(rulesOf)
    for (const rule of rules) {
      const have = new Set(digitsOf(rule.from))
      expect([...digitsOf(rule.to), ...digitsOf(rule.after)].filter((n) => !have.has(n)), `${rule.from} → ${rule.to}`).toEqual([])
    }
    expect(rules.some((rule) => /K-L grade \d/.test(rule.to))).toBe(false)
  })
  it('AC-10717.2 지금 틀로 다듬기(AC-10717.4 · .5)를 넣은 뒤에도 등급 3 진료 메모에 등급 2가 쓰이지 않는다', async () => {
    let phrases = setAt(clinic(), '/TPL/klg', 'K-L grade {KL1}/{KL2}')
    phrases = setAt(phrases, '/TPL/sentence', '{좌우} {시술목록} 시행함')
    phrases = setAt(phrases, '/TPL/mark', '')
    const month = monthOf(gradeClinic())
    const engine = realEngine(month)
    const tune = await tuneLoad({ month, phrases, state: emptyState(), on: true, today: TODAY, forbidden: [], stop: () => false }, engine)
    const out = engine.render(applyPending(phrases, { ...emptyState(), pending: tune.pending }, TODAY).phrases)
    const threes = month.visits.filter((visit) => visit.lines[1] === 'KLG 3/3')
    expect(threes.length).toBe(2)
    for (const visit of threes) expect(out.get(visit.key) ?? '', visit.key).not.toContain('K-L grade 2')
  })
})

// ── 한 환자의 좌우 · 레벨이 다른 환자에게(memo-learn-batch) ─────────────

/** 글의 좌우(앱 표기 · 사람이 적은 글 어느 것이든) */
const sideIn = (text: string) => (/오른|우측|\brt\b/i.test(text) ? 'R' : /왼|좌측|\blt\b/i.test(text) ? 'L' : /양쪽|양측|both/i.test(text) ? 'B' : '-')
/** 오른쪽이 대부분이고 왼쪽 · 양쪽이 섞인 진료의 [차트 글, 비트 글] */
const mostlyRight = (i: number) => (i % 20 === 7 ? ['both', '양쪽'] : i % 5 === 3 ? ['Lt', '왼쪽'] : ['Rt', '오른쪽'])
const madeOf = async (make: Make, phrases = neutralPhrases()) => {
  const { result, month, engine } = await build(rows('a', 40, 14, make), phrases)
  const made = asMade(result)
  return { made, month, out: engine.render(made.phrases) }
}
/** 만든 설정으로 그린 메모의 좌우가 그 진료 차트와 다른 진료 */
const wrongSides = ({ month, out }: Awaited<ReturnType<typeof madeOf>>) => month.visits.filter((v) => !['-', sideIn(v.lines.join(' '))].includes(sideIn(out.get(v.key) ?? ''))).map((v) => `${v.lines.at(-1)} → ${out.get(v.key)}`)

const rightSet: Make = (i) => {
  const [chart, bit] = mostlyRight(i)
  return { lines: ['knee pain', `${chart} FNB`, `${chart} SNB`, `${chart} knee IA`], rx: [rx('LA274'), rx('LA272'), rx('KK090')], bit: `${bit} 무릎 FNB, SNB, 관절강내 주사 시행함` }
}

describe('REQ-19802 묶음 한 문장은 한 환자의 좌우를 배우지 않는다', () => {
  it("AC-19802.1 비트에 '오른쪽 · 왼쪽 · 양쪽'으로 쓰는 묶음: 좌우가 글자로 남는 학습이 없고, 왼쪽 · 양쪽 환자 메모에 '오른쪽'이 나오지 않는다", async () => {
    const got = await madeOf(rightSet)
    expect(JSON.stringify(got.made.phrases.learned ?? [])).not.toMatch(/오른쪽|왼쪽|양쪽/)
    expect(wrongSides(got)).toEqual([])
  })
  it("AC-19802.2 끝 낱말 1등이 좌우 값('양쪽')이면 한 줄 문장 틀에 붙이지 않는다", () => {
    const tail: Make = (i) => ({ ...pdnb(i), bit: `Rt PDNB L${5 - (i % 2)} FNB,SNB, 관절강내 주사 양쪽` })
    const [draft] = draftsOf([...rows('p', 24, 6, tail), ...rows('m', 12, 4, mbb)], clinic())
    expect(setsOf(draft)[0]).toEqual({ path: '/TPL/sentence', after: '{좌우} {시술목록}' })
  })
  it("AC-19802.2 'L4, 5'로 끝나는 묶음이 많아도 끝 숫자 '5'를 한 줄 문장 틀에 붙이지 않는다", () => {
    const tail: Make = (i) => ({ ...pdnb(i), bit: `FNB,SNB, 관절강내 주사 Rt PDNB L${i % 5 === 4 ? '3, 4' : '4, 5'}` })
    const drafts = draftsOf([...rows('p', 36, 9, tail), ...rows('m', 6, 3, mbb)], clinic())
    for (const draft of drafts) expect(setsOf(draft)[0]).toEqual({ path: '/TPL/sentence', after: '{좌우} {시술목록}' })
    expect(drafts.length).toBeGreaterThan(0)
  })
  it("AC-19802.1 한 글자 '우 · 좌 · 양'으로 쓰는 묶음도 다른 쪽 환자 메모에 그 글자가 나오지 않는다", async () => {
    const got = await madeOf((i) => {
      const [chart] = mostlyRight(i)
      return { ...rightSet(i), bit: `${{ Rt: '우', Lt: '좌', both: '양' }[chart]} FNB, SNB, 관절강내 주사 시행함` }
    })
    expect(JSON.stringify(got.made.phrases)).not.toMatch(/"[^"]*(?<![가-힣])[우좌양] FNB/)
    for (const v of got.month.visits) expect(got.out.get(v.key), v.key).not.toMatch(/(?<![가-힣])[우좌양](?![가-힣])/)
  })
  it.each<[string, (left: boolean) => Pick<Row, 'lines' | 'rx' | 'bit'>]>([
    ['우슬부', (left) => ({ ...rightSet(0), lines: ['knee pain', ...['FNB', 'SNB', 'knee IA'].map((name) => `${left ? 'Lt' : 'Rt'} ${name}`)], bit: `${left ? '좌슬부' : '우슬부'} FNB, SNB, 관절강내 주사 시행함` })],
    ['PDNB L5 L', (left) => ({ ...pdnb(0), lines: ['knee pain', ...['PDNB L5', 'FNB', 'SNB', 'knee IA'].map((name) => `${left ? 'Rt' : 'Lt'} ${name}`)], bit: `PDNB L5 ${left ? 'R' : 'L'}, FNB, SNB, 관절강내 주사 시행함` })],
    ['L PDNB', (left) => ({ ...pdnb(0), lines: ['knee pain', ...['PDNB L5', 'FNB', 'SNB', 'knee IA'].map((name) => `${left ? 'Rt' : 'Lt'} ${name}`)], bit: `${left ? 'R' : 'L'} PDNB L5, FNB, SNB, 관절강내 주사 시행함` })],
  ])("AC-19802.1 묶음에 좌우를 '%s'처럼 써도 적은 쪽 환자 메모에 많은 쪽 좌우가 나오지 않는다", async (word, make) => {
    const { result, month, engine } = await build(rows('a', 40, 14, (i) => make(i % 4 === 3)), neutralPhrases())
    const out = engine.render(result.kind === 'made' ? result.phrases : neutralPhrases())
    for (const v of month.visits.filter((_, i) => i % 4 === 3)) expect(out.get(v.key), v.key).not.toContain(word)
  })
  it('AC-19802.3 앱이 아는 좌우 표기로 쓴 묶음은 전처럼 학습 줄이 생긴다', () => {
    const [draft] = draftsOf(sentenceClinic('K-L Grade (2/2)'), clinic())
    expect(rulesOf(draft).some((rule) => covers(rule, PDNB_CODES) && rule.to.includes('{좌우}'))).toBe(true)
    expect(rulesOf(draft).some((rule) => covers(rule, MBB_CODES))).toBe(true)
  })
})

describe('REQ-19803 처방 문구는 한 환자의 좌우 · 레벨을 배우지 않는다', () => {
  const ssnb: Make = (i) => {
    const [chart, bit] = mostlyRight(i)
    return { lines: ['shoulder pain', `${chart} shoulder SSNB`], rx: [rx('LA247')], bit: `${bit} 어깨 SSNB 시행함` }
  }
  /** 대부분 L4.5, 넷에 하나는 L3.4(앱이 모르는 레벨 사이 글자) */
  const dotLevel: Make = (i) => {
    const [chart, bit] = i % 4 === 0 ? ['3,4', '3.4'] : ['4,5', '4.5']
    return { lines: ['LBP', `Both MBB L${chart}`], rx: [rx('LA358')], bit: `C-arm guide하 MBB L${bit} both 시행함` }
  }
  it("AC-19803.1 '오른쪽 어깨 SSNB 시행함'은 처방 문구 · 차트 말 후보가 아니다 — 양쪽 · 왼쪽 환자 메모에 '오른쪽'이 나오지 않는다", async () => {
    const { result, month, engine } = await build(rows('a', 40, 14, ssnb), neutralPhrases())
    const phrases = result.kind === 'made' ? result.phrases : neutralPhrases()
    expect(JSON.stringify(phrases)).not.toMatch(/오른쪽|왼쪽|양쪽/)
    expect(wrongSides({ made: result as never, month, out: engine.render(phrases) })).toEqual([])
  })
  it("AC-19803.1 'MBB L4.5'처럼 레벨이 글자로 남는 틀은 후보가 아니다 — L3,4 환자 메모에 L4.5가 나오지 않는다", async () => {
    const { result, month, engine } = await build(rows('a', 40, 14, dotLevel), neutralPhrases())
    const out = engine.render(result.kind === 'made' ? result.phrases : neutralPhrases())
    expect(month.visits.filter((v) => v.lines[1].includes('3,4') && /4\.5/.test(out.get(v.key) ?? ''))).toEqual([])
  })
  it('AC-19803.1 다듬기에서도 그 틀은 다음에 넣을 것도 물음도 아니다', async () => {
    const month = monthOf(rows('a', 40, 14, ssnb))
    const phrases = neutralPhrases()
    const tune = await tuneLoad({ month, phrases, state: emptyState(), on: true, today: TODAY, forbidden: [], stop: () => false }, realEngine(month))
    expect(JSON.stringify([tune.pending, tune.asks])).not.toMatch(/오른쪽|왼쪽|양쪽/)
  })
  it("AC-19803.2 허리 줄의 홀로 선 L('L MBB')과 부위 글자('어깨')는 좌우 값이 아니라 전처럼 배운다", async () => {
    const back = await madeOf((i) => ({ lines: ['LBP', `${i % 4 === 3 ? 'Rt' : 'Both'} MBB L4,5`], rx: [rx('LA358')], bit: `C-arm guide하 L MBB L4,5 ${i % 4 === 3 ? 'Rt' : 'both'} 시행함` }))
    expect([...back.out.values()].filter((text) => text.includes('C-arm guide하 L MBB L4,5'))).toHaveLength(40)
    expect(wrongSides(back)).toEqual([])
    const shoulder = await madeOf((i) => ({ lines: ['shoulder pain', `${i % 4 === 3 ? 'Lt' : 'Rt'} shoulder SSNB`], rx: [rx('LA247')], bit: `${i % 4 === 3 ? 'Lt' : 'Rt'} 어깨 SSNB 시행함` }))
    expect([...shoulder.out.values()].filter((text) => text.includes('어깨 SSNB 시행함'))).toHaveLength(40)
    expect(wrongSides(shoulder)).toEqual([])
  })

  /** 그 틀로 만든 설정(못 만들면 바탕)의 메모 */
  const drawn = async (make: Make, phrases = neutralPhrases()) => {
    const { result, month, engine } = await build(rows('a', 40, 14, make), phrases)
    const used = result.kind === 'made' ? result.phrases : phrases
    return { used, month, out: engine.render(used) }
  }
  it.each(['LBP', '요통', 'back pain', '다리 저림'])("AC-19803.2 차트에서 허리를 못 읽어도(%s) 'L MBB 4,5 both'의 L은 허리 표기라 전처럼 배운다", async (chart) => {
    const got = await madeOf(() => ({ lines: [chart, 'MBB 4,5 both'], rx: [rx('LA358')], bit: 'C-arm guide하 L MBB 4,5 both 시행함' }))
    expect([...got.out.values()].filter((text) => text.includes('C-arm guide하 L MBB'))).toHaveLength(40)
  })
  it('AC-19803.2 한 줄 모드에서도 허리 표기 L을 전처럼 배운다', async () => {
    const got = await madeOf(() => ({ lines: ['LBP', 'Both MBB L4,5'], rx: [rx('LA358')], bit: 'C-arm guide하 L MBB L4,5 both 시행함' }), setAt(neutralPhrases(), '/TPL/lineJoin', 'oneLine'))
    expect([...got.out.values()].filter((text) => text.includes('C-arm guide하 L MBB L4,5'))).toHaveLength(40)
  })
  it.each<[string, string, string]>([
    ['Lt MBB L4,5', 'L MBB L4,5', 'L MBB'],
    ['Lt MBB L4,5', 'L-MBB L4,5', 'L-MBB'],
    ['Lt MBB L4,5', 'MBB L4,5 L', '5 L'],
    ['L MBB L4,5', 'L MBB L4,5', 'L MBB'],
    ['MBB L4,5 L', 'L MBB L4,5', 'L MBB'],
    ['L) MBB L4,5', 'L) MBB L4,5', 'L) MBB'],
  ])("AC-19803.1 좌우를 한 글자로 쓰는 의원(차트 '%s' · 비트 '%s'): 오른쪽 환자 메모에 왼쪽 L이 나오지 않는다", async (chart, bit, wrong) => {
    const right = (text: string) => text.replace(/^Lt/, 'Rt').replace(/^L(?=[ )-])/, 'R').replace(/ L$/, ' R')
    const got = await drawn((i) => ({ lines: ['LBP', i % 4 === 3 ? right(chart) : chart], rx: [rx('LA358')], bit: `C-arm guide하 ${i % 4 === 3 ? right(bit) : bit} 시행함` }))
    for (const [i, v] of got.month.visits.entries()) if (i % 4 === 3) expect(got.out.get(v.key), v.key).not.toContain(wrong)
  })
  it("AC-19803.1 지금 문구에 허리 표기 L이 있어도 '왼쪽'은 이미 있는 값이 아니다(다듬기)", async () => {
    // 먼저 저절로 만든 칸이어야 다듬기가 그 칸을 바꾼다
    const first = await madeOf((i) => ({ lines: ['LBP', `${i % 5 === 3 ? 'Rt' : 'Lt'} MBB L4,5`], rx: [rx('LA358')], bit: `C-arm guide하 L MBB L4,5 ${i % 5 === 3 ? 'Rt' : 'Lt'} 시행함` }))
    const { phrases, origin } = first.made
    expect(JSON.stringify(phrases.TPL)).toContain('C-arm guide하 L MBB L{레벨} {좌우} 시행함')
    const month = monthOf(rows('a', 40, 14, (i) => ({ lines: ['LBP', `${i % 5 === 3 ? 'Rt' : 'Lt'} MBB L4,5`], rx: [rx('LA358')], bit: `C-arm guide하 L MBB L4,5 ${i % 5 === 3 ? '오른쪽' : '왼쪽'} 시행함` })))
    const tune = await tuneLoad({ month, phrases, state: { ...emptyState(), origin }, on: true, today: TODAY, forbidden: [], stop: () => false }, realEngine(month))
    expect(JSON.stringify([tune.pending, tune.asks])).not.toMatch(/오른쪽|왼쪽/)
  })
  it.each([
    ['MBB 4.5', '4.5', '3.4'],
    ['MBB 4 5', '4 5', '3 4'],
    ['MBB L4 5', 'L4 5', 'L3 4'],
    ['MBB 4번 5번', '4번 5번', '3번 4번'],
  ])("AC-19803.1 레벨을 '%s'로 쓰는 의원: L3,4 환자 메모에 5번 레벨이 나오지 않는다", async (_, most, rest) => {
    const got = await drawn((i) => ({ lines: ['LBP', `Both MBB L${i % 4 === 0 ? '3,4' : '4,5'}`], rx: [rx('LA358')], bit: `C-arm guide하 MBB ${i % 4 === 0 ? rest : most} both 시행함` }))
    for (const v of got.month.visits.filter((row) => row.lines[1].includes('3,4'))) expect(got.out.get(v.key), v.key).not.toContain('5')
  })
  it("AC-19803.1 준말 '우견 · 좌견 · 양견'도 다른 쪽 환자 메모에 나오지 않는다", async () => {
    const got = await drawn((i) => {
      const [chart] = mostlyRight(i)
      return { lines: ['shoulder pain', `${chart} shoulder SSNB`], rx: [rx('LA247')], bit: `${{ Rt: '우견', Lt: '좌견', both: '양견' }[chart]} SSNB 시행함` }
    })
    expect(JSON.stringify(got.used)).not.toMatch(/[우좌양]견 SSNB/)
  })
  it("AC-19803.2 사람이 고친 글 배우기: 'L-MBB L4,5 both'처럼 좌우가 따로 있으면 전처럼 배우고, 'L-MBB L4,5'뿐이면 왼쪽일 수 있어 배우지 않는다", () => {
    const phrases = neutralPhrases()
    const words = slotWords(phrases)
    const seen = (engine: string, edited: string) =>
      autoLearn({ shown: engine, origins: applyLearned(engine, [], { codes: new Set(['LA358']), regions: new Set(['lumbar']), chartText: '', doctors: [], words, facts: [] }, undefined, 'origins').origins, edited, when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }, slotsOf: (line) => lineSlots(line, words), words, phrases, rules: [], forbidden: [], facts: [], drugs: [], used: [] }).seen.map((rule) => rule.to)
    expect(seen('◈MBB L4,5 both', '◈C-arm guide하 L-MBB L4,5 both 시행함')).toEqual(['C-arm guide하 L-MBB {레벨} {좌우} 시행함'])
    expect(seen('◈MBB L4,5 Lt', '◈C-arm guide하 L-MBB L4,5 시행함')).toEqual([])
  })
  it("AC-19803.2 레벨 · 좌우가 아닌 글('Vit C 500mg' · '붓기가 오른 부위에' · '10-12 J')은 그 환자 값이 아니다", async () => {
    const values = (text: string) => leftValues(text, slotWords(neutralPhrases()), neutralPhrases().TPL)
    for (const text of ['10-12 J로 시행함', 'lidocaine 2-3 bottle', '1-2 vial', '수액 양 조절', '0.5% 5 cc', 'NRS 7점', '우선 시행', '1.2 mJ', 'L{레벨} 1.5cc씩', 'L{레벨} 0.5% lidocaine 2cc', 'L{레벨} 2부위', 'L{레벨} 2 level', 'L{레벨} 22G needle']) expect(values(text), text).toEqual([])
    for (const text of ['R-GNB 시행함', 'L-FNB 시행함', '양 SSNB 시행함', '좌슬에 시행함', '우견부 SSNB 시행함', '좌대퇴 FNB', '우요부 MBB', 'SSNB (우) 시행함']) expect(values(text), text).toEqual(['좌우'])
    for (const text of ['L345 MBB', 'MBB {레벨} 5', 'MBB 3·4']) expect(values(text), text).toContain('레벨')
    const dose = await madeOf(() => ({ lines: ['LBP', 'Both MBB L4,5'], rx: [rx('LA358')], bit: 'C-arm guide하 Both MBB L4,5 1.5cc씩 시행함' }))
    expect([...dose.out.values()].filter((text) => text.includes('1.5cc씩'))).toHaveLength(40)
    for (const extra of ['Vit C 500mg 병용하여', '붓기가 오른 부위에', '수액 양 조절하며']) {
      const got = await madeOf((i) => ({ lines: ['shoulder pain', `${i % 4 === 3 ? 'Lt' : 'Rt'} shoulder SSNB`], rx: [rx('LA247')], bit: `${extra} ${i % 4 === 3 ? 'Lt' : 'Rt'} shoulder SSNB 시행함` }))
      expect([...got.out.values()].filter((text) => text.includes(extra)), extra).toHaveLength(40)
    }
  })
})
