import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { ClaimMonth, History, RxLine, Visit } from '@/types/precheck'
import { buildFirst } from './autoBuild'
import { chartCopyDraft, copyAddDraft, copyEndingDraft, unusedReasonDrafts } from './autoCopy'
import { setAt, valueHash } from './autoFields'
import { normMemo, type AutoEngine, type Evidence } from './autoMeasure'
import { emptyState } from './autoState'
import { createMemoEngine, neutralPhrases, validatePhrases } from './index'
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


// 하이튼튼 지난 메모 모양(2026-12-10 사용자가 보낸 비트 메모 · 차트 사진, REQ-10720). 이름 · 차트번호는 지어낸 것
const S = ['Rt', 'Lt', 'Both']
const ENZYME: RxLine = { code: 'BMH', name: '비엠히루니다제주(히알루로니다제)', qty: 0.1, benefit: false, pay: '비급여' }
/** 팔 묶음: 비트 메모 = 차트 시술 줄(쉼표 앞 빈칸까지), 히알루로니다제 비급여 약 */
const elbow: Make = (i) => ({ lines: ['왼쪽 어깨, 팔꿈치', `${S[i % 3]} MNB, UNB, PIN, supf. RNB , ANB , CPB 관절강내주사 시행함`], rx: [rx('KK090'), rx('LA251'), rx('LA346'), rx('LA347'), ENZYME], bit: `${S[i % 3]} MNB, UNB, PIN, supf. RNB , ANB , CPB 관절강내주사 시행함` })
/** 무릎 묶음: PDNB 레벨을 차트에 적고 그대로 옮김 */
const knee: Make = (i) => ({ lines: ['무릎 통증', `${S[i % 2]} PDNB L5 FNB,SNB, 관절강내 주사 시행함`], rx: [rx('LA357'), rx('LA274'), rx('LA272'), rx('KK090')], bit: `${S[i % 2]} PDNB L5 FNB,SNB, 관절강내 주사 시행함` })
/** 어깨 묶음 */
const shoulder: Make = (i) => ({ lines: ['어깨 통증', `${S[i % 2]} PDNB C6,7 SSNB, ANB 관절강내주사 시행함`], rx: [rx('KK090'), rx('LA247'), rx('LA346'), rx('LA357')], bit: `${S[i % 2]} PDNB C6,7 SSNB, ANB 관절강내주사 시행함` })
/** 등 MBB 묶음: 차트 이유 글을 빼고 줄여 씀(차트와 다름) */
const thoracic: Make = (i) => {
  const [side, lv] = [S[i % 3], i % 2 ? '3/4/5' : '4/5/6']
  return { lines: ['등 통증', `흉추부 통증 및 압통 호소로 C-arm guide 하에 ${side} T-MBB ${lv} 시행(t)`], rx: [rx('LA358'), rx('LA357')], bit: `C-arm guide 하에 ${side}  T-MBB ${lv}  , PDNB  시행함` }
}
/** 목 MBB 묶음 */
const cervical: Make = (i) => ({ lines: ['목 통증', `경추부 통증 및 압통 호소로 C-arm guide 하에 ${S[i % 2]} C-MBB 4/5/6 시행(c)`], rx: [rx('LA358'), rx('LA251')], bit: `C-arm guide 하에 ${S[i % 2]}  C-MBB 4/5/6 , CPB 시행함` })

/** 손목: 차트에는 UNB · CPB만, 비트 메모는 처방대로 팔 묶음 전체(AC-10721.6) */
const wrist: Make = (i) => ({ lines: ['우측 손목 통증 - ulnar side', `${S[i % 2]} UNB, CPB 관절강내주사 시행함`, '다음주 f/u'], rx: [rx('KK090'), rx('LA251'), rx('LA346'), rx('LA347')], bit: `${S[i % 2]}  MNB, UNB, PIN, supf. RNB , ANB , CPB 관절강내주사 시행함` })

const copyRows = () => [...rows('e', 12, 4, elbow), ...rows('k', 12, 4, knee), ...rows('s', 12, 4, shoulder)]
const evidenceOf = (month: ClaimMonth): Evidence[] => month.visits.map((visit) => ({ visit, bit: visit.memosInBit[0] }))
/** 사유 문장 없는 기본 문구 */
const quiet = () => setAt(setAt(neutralPhrases(), '/TPL/ia2', ''), '/TPL/itv', '')

describe('AC-10720.2 차트 시술 줄 그대로 후보', () => {
  it('AC-10720.2: 비트 메모가 차트 시술 줄인 진료가 절반 넘으면 한 줄 문장 틀을 {차트시술}로 하는 바뀜 하나', () => {
    const month = monthOf(copyRows())
    const draft = chartCopyDraft({ evidence: evidenceOf(month), phrases: quiet(), origin: {}, engine: realEngine(month) })
    if (!draft) throw new Error('후보 없음')
    expect(draft).toMatchObject({ kind: 'shape', label: '글 모양', what: '차트 시술 줄 그대로', before: '처방마다 문구로 만듦', after: '차트의 시술 줄을 그대로 옮겨 씀', n: 36, of: 36, p: 12, touches: 'all' })
    expect(draft.sets).toEqual([{ path: '/TPL/sentence', after: '{차트시술}' }])
    expect(draft.place.kind).toBe('code')
    expect(draft.place.codes).toEqual(expect.arrayContaining(['KK090', 'LA357', 'LA251']))
  })

  it('AC-10720.2: 한 줄 문장 틀이 이미 있거나 사람이 정한 칸이면 후보가 없다', () => {
    const month = monthOf(copyRows())
    const engine = realEngine(month)
    expect(chartCopyDraft({ evidence: evidenceOf(month), phrases: setAt(quiet(), '/TPL/sentence', '{좌우} {시술목록}'), origin: {}, engine })).toBeNull()
    expect(chartCopyDraft({ evidence: evidenceOf(month), phrases: quiet(), origin: { '/TPL/sentence': { who: 'hand' } }, engine })).toBeNull()
  })

  it('AC-10720.2: 차트 시술 줄과 같은 비트 메모가 절반 미만이면 후보가 없다', () => {
    const month = monthOf([...rows('e', 12, 4, elbow), ...rows('t', 12, 4, thoracic), ...rows('c', 12, 4, cervical)])
    expect(chartCopyDraft({ evidence: evidenceOf(month), phrases: quiet(), origin: {}, engine: realEngine(month) })).toBeNull()
  })
})

describe('AC-10720.3 안 쓰는 사유 문장 빼기', () => {
  it('AC-10720.3: 우리 메모에 2부위 사유가 붙는데 비트 메모엔 사유가 없으면 그 칸을 비우는 바뀜 하나', () => {
    const month = monthOf(copyRows())
    const phrases = neutralPhrases()
    const reason = String(phrases.TPL.ia2).trim()
    const drafts = unusedReasonDrafts({ evidence: evidenceOf(month), phrases, origin: {}, engine: realEngine(month) })
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({ kind: 'line', label: '사유 문장', what: '2부위 시술 사유 빼기', before: reason, after: '쓰지 않음', of: 36, touches: 'all', place: { kind: 'field', fieldText: reason } })
    expect(drafts[0].n).toBeGreaterThanOrEqual(3)
    expect(drafts[0].sets).toEqual([{ path: '/TPL/ia2', after: '' }])
  })

  it('AC-10720.3: 비트 메모에 사유를 쓰거나 사람이 정한 칸이면 빼지 않는다', () => {
    const phrases = neutralPhrases()
    const reason = String(phrases.TPL.ia2).trim()
    const said = monthOf(copyRows().map((row) => ({ ...row, bit: `${row.bit}\n${reason}` })))
    expect(unusedReasonDrafts({ evidence: evidenceOf(said), phrases, origin: {}, engine: realEngine(said) })).toEqual([])
    const month = monthOf(copyRows())
    expect(unusedReasonDrafts({ evidence: evidenceOf(month), phrases, origin: { '/TPL/ia2': { who: 'hand' } }, engine: realEngine(month) })).toEqual([])
  })
})

describe('AC-10720.5 지어낸 하이튼튼', () => {
  it('AC-10720.5: 처음 만들기가 차트 시술 줄 그대로 · 사유 빼기를 넣어 팔 · 무릎 · 어깨 묶음이 비트 메모와 글자까지 같아진다', async () => {
    const month = monthOf([...copyRows(), ...rows('t', 12, 4, thoracic), ...rows('c', 12, 4, cervical)])
    const engine = realEngine(month)
    const result = await buildFirst({ month, phrases: neutralPhrases(), state: emptyState(), since: null, today: TODAY, forbidden: [], stop: () => false }, engine)
    if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
    const whats = result.changes.map((change) => change.what)
    expect(whats).toContain('차트 시술 줄 그대로')
    expect(whats).toContain('2부위 시술 사유 빼기')
    expect(result.before).toBe(0)
    expect(result.after).toBeGreaterThan(30)
    const out = engine.render(result.phrases)
    for (const row of month.visits.filter((visit) => /^[eks]/.test(visit.key))) expect(out.get(row.key)).toBe(row.memosInBit[0])
    for (const row of month.visits.filter((visit) => /^[tc]/.test(visit.key))) expect(normMemo(out.get(row.key) ?? '')).toBe(normMemo(row.memosInBit[0]))
    expect(out.get('e00')).not.toContain('연골주사')
    expect(validatePhrases(result.phrases).ok).toBe(true)
  })
  it('AC-10721.6: 차트가 처방보다 적게 적은 날도 같은 모양이 되풀이되면 묶음 배우기로 비트 메모(처방대로)와 같아진다', async () => {
    const month = monthOf([...copyRows(), ...rows('w', 9, 3, wrist)])
    const engine = realEngine(month)
    const result = await buildFirst({ month, phrases: neutralPhrases(), state: emptyState(), since: null, today: TODAY, forbidden: [], stop: () => false }, engine)
    if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
    const out = engine.render(result.phrases)
    for (const row of month.visits.filter((visit) => /^w/.test(visit.key))) expect(normMemo(out.get(row.key) ?? '')).toBe(normMemo(row.memosInBit[0]))
  })
})

describe('AC-10721.10 끝맺음 · 처방에 있으면 이름 넣기 배우기', () => {
  // 등 MBB 묶음: 차트는 'T-MBB 4/5/6 시행(t)'(PDNB 없음), 비트는 '…T-MBB 4/5/6 , PDNB 시행함'
  const month = () => monthOf(rows('t', 12, 4, thoracic))
  const evidenceOf = (m: ClaimMonth): Evidence[] => m.visits.map((visit) => ({ visit, bit: visit.memosInBit[0]! }))
  const copying = setAt(neutralPhrases(), '/TPL/sentence', '{차트시술}')
  const origin = { '/TPL/sentence': { who: 'auto' as const, v: valueHash('{차트시술}', '/TPL/sentence') } }
  it('AC-10721.10 (가): 비트 메모 끝맺음이 늘 시행함이면 틀을 {차트시술} 시행함으로', () => {
    const m = month()
    const draft = copyEndingDraft({ evidence: evidenceOf(m), phrases: copying, origin, engine: realEngine(m) })!
    expect(draft).toMatchObject({ what: '끝맺음', sets: [{ path: '/TPL/sentence', after: '{차트시술} 시행함' }] })
  })
  it('AC-10721.10 (가): 사람이 고친 틀은 건드리지 않는다', () => {
    const m = month()
    expect(copyEndingDraft({ evidence: evidenceOf(m), phrases: copying, origin: {}, engine: realEngine(m) })).toBeNull()
  })
  it('AC-10721.10 (나): 우리 메모에 없는 PDNB를 비트 메모엔 늘 쓰면 LA357 줄 add를 참으로', () => {
    const m = month()
    const draft = copyAddDraft({ evidence: evidenceOf(m), phrases: copying, origin, engine: realEngine(m) })!
    expect(draft).toMatchObject({ what: '처방에 있으면 이름 넣기 1개', sets: [{ path: '/CODEMAP/LA357/add', after: true }] })
  })
  it('AC-10721.10: 둘을 넣으면 우리 메모가 비트 메모처럼 끝에 PDNB 시행함', () => {
    const m = month()
    const phrases = setAt(setAt(copying, '/TPL/sentence', '{차트시술} 시행함'), '/CODEMAP/LA357/add', true)
    expect(realEngine(m).render(phrases).get('t01')).toBe('C-arm guide 하에 Lt T-MBB 3/4/5, PDNB 시행함')
  })
  it('AC-10721.10: 처음 만들기가 끝맺음과 이름 넣기를 넣는다', async () => {
    const m = monthOf([...rows('e', 9, 3, elbow), ...rows('k', 9, 3, knee), ...rows('s', 9, 3, shoulder), ...rows('t', 9, 3, thoracic)])
    const result = await buildFirst({ month: m, phrases: null, state: emptyState(), since: null, today: TODAY, forbidden: [], stop: () => false }, realEngine(m))
    if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
    expect(result.phrases.TPL.sentence).toBe('{차트시술} 시행함')
    expect(result.phrases.CODEMAP.LA357!.add).toBe(true)
  })
})
