import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { ClaimMonth, History, RxLine, Visit } from '@/types/precheck'
import { buildFirst, type FieldSet } from './autoBuild'
import { cartilageDrugDraft, codeEvidence, unusedCodeDraft } from './autoCodes'
import { setAt, valueHash } from './autoFields'
import { type AutoEngine } from './autoMeasure'
import { emptyState } from './autoState'
import { tuneLoad } from './autoTune'
import { createMemoEngine, neutralPhrases } from './index'
import { applyLearned, slotWords } from './learn'
import type { LineFact, Phrases } from './types'

// 메모에 안 쓰는 코드 제외(specs/memo-auto REQ-10718, design.md 4-4절). 진짜 엔진으로 잰다. 진료 · 차트 · 이름 · 메모는 모두 지어낸 것이다

const TODAY = '2026-12-10'
const rx = (code: string, name = code): RxLine => ({ code, name, qty: 1, benefit: true, pay: '급여' })
/** 사전에 없는 먹는 약 셋(비트 메모엔 쓰지 않음)과 비트 메모에 늘 쓰는 붙이는 약 하나 */
const ORAL = [rx('!ACL', '아클펜정(아세클로페낙)_(0.1g/1정)'), rx('!ALT', '알테렌투엑스정(애엽95%에탄올연조엑스(20→1))_(90mg/1정)'), rx('!EPE', '에페신SR정(에페리손염산염)_(75mg/1정)')]
const PATCH = rx('!KET', '케토톱플라스타(케토프로펜)')
const ALL_SKIP = ['!ACL', '!ALT', '!EPE', '!KET']

/** 무릎 세트 진료(병원이 손본 칸으로 좌우 · 레벨이 다 채워짐) */
function clinic(): Phrases {
  let p = neutralPhrases()
  p = setAt(p, '/TPL/kneeSetSkipIa', false)
  p = setAt(p, '/TPL/levelSep', 'dash')
  return setAt(p, '/TPL/sideByCode', { LA357: 'keep' })
}
const skipAll = (p: Phrases) => ALL_SKIP.reduce((acc, code) => setAt(acc, `/CODEMAP/${code}`, { n: code, k: 'skip', rg: null }), p)

type Row = { key: string; chart: string; date: string; lines: string[]; rx: RxLine[] }
function rowsOf(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    key: `v${String(i).padStart(2, '0')}`,
    chart: `C${i % 6}`,
    date: addDays('2026-09-01', i * 2),
    lines: ['Rt knee pain', `Rt PDNB L${5 - (i % 2)}`, 'Rt FNB', 'Rt SNB', 'Rt knee IA'],
    rx: [rx('LA357'), rx('LA274'), rx('LA272'), rx('KK090'), ...ORAL, ...(i % 3 === 0 ? [PATCH] : [])],
  }))
}

function monthOf(rows: Row[], bits: ReadonlyMap<string, string>): ClaimMonth {
  const visits: Visit[] = rows.map((row) => ({ key: row.key, chart: row.chart, date: row.date, month: row.date.slice(0, 7), name: `가상${row.chart}`, lines: row.lines, hints: row.lines.map(() => null), rx: row.rx, dx: [], memosInBit: [bits.get(row.key) ?? ''] }))
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  const history: History = new Map()
  for (const v of visits) {
    rxByDay.set(v.chart, (rxByDay.get(v.chart) ?? new Map<string, RxLine[]>()).set(v.date, v.rx))
    history.set(v.chart, (history.get(v.chart) ?? new Map<string, { codes: string[]; memo: string }>()).set(v.date, { codes: v.rx.map((row) => row.code), memo: v.memosInBit[0] }))
  }
  return { period: { from: '2026-09-01', to: '2026-11-30' }, visits, history, historyRange: { from: '2025-12-01', to: '2026-11-30' }, rxByDay, rxDayOrder: [], hasDx: false } as unknown as ClaimMonth
}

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

/** 비트 메모 = 약 넷을 모두 뺀 우리 메모(케토톱 진료는 '케토톱 부착' 한 줄을 더 씀) */
function hospital(n = 36) {
  const rows = rowsOf(n)
  const ideal = realEngine(monthOf(rows, new Map())).render(skipAll(clinic()))
  const bits = new Map(rows.map((row, i) => [row.key, `${ideal.get(row.key) ?? ''}${i % 3 === 0 ? '\n케토톱 부착' : ''}`]))
  const month = monthOf(rows, bits)
  return { month, engine: realEngine(month), ideal }
}

describe('AC-10718.1 · AC-10718.2 메모에 안 쓰는 코드 고르기', () => {
  it('AC-10718.1: 바탕 메모엔 [코드 확인]이 붙고 비트 메모(지어낸 이상 메모)엔 없다', () => {
    const { month, engine, ideal } = hospital()
    const ours = engine.render(clinic())
    expect([...ideal.values()].every((text) => text !== '' && !text.includes('확인]'))).toBe(true)
    expect(ours.get('v01')).toContain('[코드 확인: 아클펜정(아세클로페낙)_(0.1g/1정)]')
    expect(codeEvidence(month)).toHaveLength(36)
  })
  it('AC-10718.2: 비트 메모에 안 쓰는 약 셋만 k skip으로 묶은 바뀜 하나 — 비트 메모에 쓰는 약(케토톱)은 그대로', () => {
    const { month, engine } = hospital()
    const draft = unusedCodeDraft({ evidence: codeEvidence(month), phrases: clinic(), engine })!
    expect(draft).toMatchObject({ kind: 'line', label: '처방코드', what: '메모에 안 쓰는 코드 3개 제외', before: '[코드 확인] 표시', n: 36, of: 36, p: 6, place: { kind: 'code' } })
    expect(draft.after.startsWith('제외: ')).toBe(true)
    expect(draft.after).toContain('아클펜정')
    const sets = draft.sets as readonly FieldSet[]
    expect(sets.map((set) => set.path).sort()).toEqual(['/CODEMAP/!ACL', '/CODEMAP/!ALT', '/CODEMAP/!EPE'])
    expect(sets.find((set) => set.path === '/CODEMAP/!ACL')!.after).toEqual({ n: '아클펜정(아세클로페낙)_(0.1g/1정)', k: 'skip', rg: null })
    expect([...draft.touches].sort()).toEqual(['!ACL', '!ALT', '!EPE'])
  })
  it('AC-10718.1: 진료가 적으면(3번 미만) 고르지 않는다', () => {
    const { month, engine } = hospital(2)
    expect(unusedCodeDraft({ evidence: codeEvidence(month), phrases: clinic(), engine })).toBeNull()
  })
  it('AC-10718.1: 이미 사전에 있거나 지운 코드는 고르지 않는다', () => {
    const { month, engine } = hospital()
    const phrases = setAt(setAt(clinic(), '/CODEMAP/!ACL', { n: '아클펜', k: 'skip', rg: null }), '/CODEMAP_DEL', ['!ALT'])
    const draft = unusedCodeDraft({ evidence: codeEvidence(month), phrases, engine })!
    expect((draft.sets as readonly FieldSet[]).map((set) => set.path)).toEqual(['/CODEMAP/!EPE'])
  })
})

describe('AC-10718.3 · AC-10718.6 처음 만들기', () => {
  it('AC-10718.6: 처음 만들기는 코드 제외를 맨 앞에 넣고, 그 뒤 증거 진료가 생기고 같음 수가 늘어난다', async () => {
    const { month, engine } = hospital()
    const result = await buildFirst({ month, phrases: clinic(), state: emptyState(), since: null, today: TODAY, forbidden: [], stop: () => false }, engine)
    if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
    expect(result.changes[0]!.what).toBe('메모에 안 쓰는 코드 3개 제외')
    expect(result.phrases.CODEMAP['!ACL']).toEqual({ n: '아클펜정(아세클로페낙)_(0.1g/1정)', k: 'skip', rg: null })
    expect(Object.hasOwn(result.phrases.CODEMAP, '!KET')).toBe(false)
    expect(result.visits).toBeGreaterThan(0)
    expect(result.before).toBe(0)
    expect(result.after).toBeGreaterThan(result.before)
  })
})

describe('AC-10718.4 다듬기', () => {
  it('AC-10718.4: 켠 병원 다듬기는 코드 제외를 pending 맨 앞에 넣는다', async () => {
    const { month, engine } = hospital()
    const tune = await tuneLoad({ month, phrases: clinic(), state: emptyState(), on: true, today: TODAY, forbidden: [], stop: () => false }, engine)
    expect(tune.pending[0]?.what).toBe('메모에 안 쓰는 코드 3개 제외')
  })
  it('AC-10718.4: 끈 병원은 숫자만이다', async () => {
    const { month, engine } = hospital()
    const tune = await tuneLoad({ month, phrases: clinic(), state: emptyState(), on: false, today: TODAY, forbidden: [], stop: () => false }, engine)
    expect(tune.pending).toEqual([])
  })
})

describe('AC-10721.7 연골주사 약은 제외하지 않는다', () => {
  const HYAL = rx('BMHYAL', '비엠히알주(프리필드)(히알루론산나트륨)_(20mg/2mL)')
  const CART = { n: '비엠히알주', k: 'drug', rg: null, cartilage: true }
  const PROCS = ['KK090', 'LA272', 'LA274', 'LA357']
  /** 비트 메모 = 먹는 약은 빼고 비엠히알주는 연골주사 약(약 이름은 안 씀)으로 본 우리 메모 */
  function cartilageHospital() {
    const rows = rowsOf(36).map((row) => ({ ...row, rx: [...row.rx, HYAL] }))
    let ideal = setAt(skipAll(clinic()), '/CODEMAP/BMHYAL', CART)
    for (const proc of PROCS) ideal = setAt(ideal, `/procedureDrugs/${proc}/비엠히알주`, { use: 'exclude' })
    const memos = realEngine(monthOf(rows, new Map())).render(ideal)
    const month = monthOf(rows, new Map(rows.map((row) => [row.key, memos.get(row.key) ?? ''])))
    return { month, engine: realEngine(month), memos }
  }
  const apply = (p: Phrases, sets: readonly FieldSet[]) => sets.reduce((acc, set) => setAt(acc, set.path, set.after), p)

  it('AC-10721.7: 지어낸 비트 메모에는 연골주사 줄이 있고 약 이름 · [약 확인]은 없다', () => {
    const { memos } = cartilageHospital()
    expect(memos.get('v01')).toContain('연골주사')
    expect(memos.get('v01')).not.toContain('[약 확인')
    expect(memos.get('v01')).not.toContain('비엠히알주')
  })
  it('AC-10721.7: 사전에 없는 연골주사 약은 제외에서 빠지고, 연골주사 약 줄 + 시술마다 빼기로 따로 넣는다', () => {
    const { month, engine } = cartilageHospital()
    const evidence = codeEvidence(month)
    const unused = unusedCodeDraft({ evidence, phrases: clinic(), engine })!
    expect((unused.sets as readonly FieldSet[]).map((set) => set.path)).not.toContain('/CODEMAP/BMHYAL')
    const draft = cartilageDrugDraft({ evidence, phrases: clinic() })!
    expect(draft).toMatchObject({ kind: 'line', label: '처방코드', what: '연골주사 약 1개', n: 36, of: 36, p: 6, place: { kind: 'code', codes: ['BMHYAL'] } })
    const sets = draft.sets as readonly FieldSet[]
    expect(sets.find((set) => set.path === '/CODEMAP/BMHYAL')!.after).toEqual(CART)
    expect(sets.filter((set) => set.path.startsWith('/procedureDrugs/')).map((set) => set.path).sort()).toEqual(PROCS.map((proc) => `/procedureDrugs/${proc}/비엠히알주`))
    expect(sets.filter((set) => set.path.startsWith('/procedureDrugs/')).every((set) => JSON.stringify(set.after) === '{"use":"exclude"}')).toBe(true)
  })
  it('AC-10721.7: 이미 제외(k skip)가 된 연골주사 약도 바꾸고, 넣으면 우리 메모가 비트 메모와 같아진다', () => {
    const { month, memos } = cartilageHospital()
    const skipped = setAt(skipAll(clinic()), '/CODEMAP/BMHYAL', { n: HYAL.name, k: 'skip', rg: null })
    const draft = cartilageDrugDraft({ evidence: codeEvidence(month), phrases: skipped })!
    const sets = draft.sets as readonly FieldSet[]
    expect(sets.find((set) => set.path === '/CODEMAP/BMHYAL')!.after).toEqual(CART)
    const ours = realEngine(month).render(apply(skipped, sets))
    expect(ours.get('v01')).toBe(memos.get('v01'))
  })
  it('AC-10721.7: 이미 정한 시술별 약 칸은 그대로 둔다', () => {
    const { month } = cartilageHospital()
    const decided = setAt(clinic(), '/procedureDrugs/KK090/비엠히알주', { use: 'include', place: 'afterProc' })
    const sets = cartilageDrugDraft({ evidence: codeEvidence(month), phrases: decided })!.sets as readonly FieldSet[]
    expect(sets.map((set) => set.path)).not.toContain('/procedureDrugs/KK090/비엠히알주')
  })
  it('AC-10721.7: 처음 만들기는 코드 제외 바로 뒤에 연골주사 약을 넣는다', async () => {
    const { month, engine } = cartilageHospital()
    const result = await buildFirst({ month, phrases: clinic(), state: emptyState(), since: null, today: TODAY, forbidden: [], stop: () => false }, engine)
    if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
    expect(result.changes[0]!.what).toMatch(/^메모에 안 쓰는 코드 \d개 제외$/)
    expect(result.changes[1]!.what).toBe('연골주사 약 1개')
    expect(result.phrases.CODEMAP.BMHYAL).toEqual(CART)
  })
  it('AC-10721.7: 다듬기는 제외가 된 연골주사 약을 pending에 넣는다', async () => {
    const { month, engine } = cartilageHospital()
    const row = { n: HYAL.name, k: 'skip', rg: null }
    const skipped = setAt(skipAll(clinic()), '/CODEMAP/BMHYAL', row)
    // 처음 만들기가 넣은 제외(프로그램 칸)라야 다듬기가 바꾼다
    const state = { ...emptyState(), origin: { '/CODEMAP/BMHYAL': { who: 'auto' as const, v: valueHash(row, '/CODEMAP/BMHYAL') } } }
    const tune = await tuneLoad({ month, phrases: skipped, state, on: true, today: TODAY, forbidden: [], stop: () => false }, engine)
    expect(tune.pending.map((change) => change.what)).toContain('연골주사 약 1개')
  })
})

describe('AC-10721.7 회차 조각이 있는 약(콘쥬란)', () => {
  const CONJ = rx('CONJ', '콘쥬란(CONJURAN)/ 아티풀(ARTIFULL)/ 큐어란(CURERAN)(전규격)')
  function conjuranHospital() {
    const rows: Row[] = rowsOf(36).map((row, i) => ({ ...row, lines: ['Rt knee pain', 'Rt FNB', 'Rt SNB', `Rt knee IA 콘쥬란 ${(i % 3) + 1}차`], rx: [rx('LA274'), rx('LA272'), rx('KK090'), CONJ] }))
    const bits = new Map(rows.map((row, i) => [row.key, `Rt 슬관절 콘쥬란 ${(i % 3) + 1}회차 , FNB, SNB 시행함\nK-L Grade (II/II)`]))
    return monthOf(rows, bits)
  }
  it('AC-10721.7: 비트 메모에 늘 같은 회차 조각이 있으면 이름 짐작에 안 맞아도 연골주사 약 줄 + 그 문구로 넣는다', () => {
    const month = conjuranHospital()
    const draft = cartilageDrugDraft({ evidence: codeEvidence(month), phrases: clinic() })!
    const sets = draft.sets as readonly FieldSet[]
    expect(sets.find((set) => set.path === '/CODEMAP/CONJ')!.after).toEqual({ n: '콘쥬란', k: 'drug', rg: null, cartilage: true, cartilageMemo: '{좌우} 슬관절 콘쥬란 {회차}회차\nK-L Grade (II/II)' })
    const phrases = sets.reduce((acc, set) => setAt(acc, set.path, set.after), clinic())
    const ours = realEngine(month).render(phrases).get('v01') ?? ''
    expect(ours).toContain('슬관절 콘쥬란 2회차')
    expect(ours).not.toContain('[코드 확인')
    expect(ours).not.toContain('[약 확인')
  })
  it('AC-10721.7: K-L 줄이 환자마다 다르면 문구에 붙이지 않는다', () => {
    const month = conjuranHospital()
    month.visits.forEach((visit, i) => (visit.memosInBit = [visit.memosInBit[0]!.replace('(II/II)', i % 2 ? '(III/III)' : '(II/II)')]))
    const sets = cartilageDrugDraft({ evidence: codeEvidence(month), phrases: clinic() })!.sets as readonly FieldSet[]
    expect(sets.find((set) => set.path === '/CODEMAP/CONJ')!.after).toMatchObject({ cartilageMemo: '{좌우} 슬관절 콘쥬란 {회차}회차' })
  })
  /** 좌우를 사람이 적는 글로 쓰는 의원: 오른쪽이 대부분, 왼쪽 9번 */
  function sidedHospital(piece: (left: boolean, round: number) => string) {
    const month = conjuranHospital()
    month.visits.forEach((visit, i) => {
      const left = i % 4 === 3
      if (left) visit.lines = visit.lines.map((line) => line.replace('Rt', 'Lt'))
      visit.memosInBit = [`${piece(left, (i % 3) + 1)} , FNB, SNB 시행함`]
    })
    return month
  }
  it("AC-19803.3: 회차 조각의 '오른쪽 · 왼쪽'도 {좌우} 칸이 되어, 왼쪽 환자 메모에 '오른쪽'이 나오지 않는다", () => {
    const month = sidedHospital((left, round) => `${left ? '왼쪽' : '오른쪽'} 슬관절 콘쥬란 ${round}회차`)
    const sets = cartilageDrugDraft({ evidence: codeEvidence(month), phrases: clinic() })!.sets as readonly FieldSet[]
    expect(sets.find((set) => set.path === '/CODEMAP/CONJ')!.after).toMatchObject({ cartilageMemo: '{좌우} 슬관절 콘쥬란 {회차}회차' })
    const out = realEngine(month).render(sets.reduce((acc, set) => setAt(acc, set.path, set.after), clinic()))
    for (const visit of month.visits) expect(out.get(visit.key), visit.key).toContain(`${visit.lines[0].startsWith('Lt') ? '좌측' : '우측'} 슬관절 콘쥬란`)
  })
  it("AC-19803.3: 칸이 되지 못한 좌우('콘쥬란(우)')가 글자로 남으면 그 문구를 만들지 않는다", () => {
    const month = sidedHospital((left, round) => `슬관절 콘쥬란(${left ? '좌' : '우'}) ${round}회차`)
    expect(JSON.stringify(cartilageDrugDraft({ evidence: codeEvidence(month), phrases: clinic() }))).not.toContain('(우)')
  })
  it('AC-10721.7: 회차 조각이 없는 다른 약은 고르지 않는다', () => {
    const month = conjuranHospital()
    for (const visit of month.visits) visit.memosInBit = ['FNB, SNB 시행함']
    expect(cartilageDrugDraft({ evidence: codeEvidence(month), phrases: clinic() })).toBeNull()
  })
})
