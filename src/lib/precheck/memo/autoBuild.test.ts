import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { BuildResult, Change, MemoAutoState } from '@/types/memoAuto'
import type { ClaimMonth, History, RxLine, Visit } from '@/types/precheck'
import { buildFirst, makeRunner, shapeVotes, type Draft } from './autoBuild'
import { blockKey, learnPath, setAt, siteWordPath, valueHash } from './autoFields'
import { evidenceVisits, type AutoEngine } from './autoMeasure'
import { emptyState } from './autoState'
import { templateFieldOf } from './autoTemplate'
import { SIDE_STYLES, wordRe } from './chart'
import { FIXED_FALLBACK, SITE_FALLBACK } from './engine'
import { createMemoEngine, neutralPhrases, validatePhrases } from './index'
import { applyLearned, slotWords } from './learn'
import type { LearnRule, LineFact, Phrases } from './types'

// 처음 만들기(specs/memo-auto design.md 4-2절, REQ-10704 · AC-10715.2). 진료 · 차트 · 이름 · 차트번호 · 메모는 모두 지어낸 것이다

// ── 지어낸 진료와 가짜 엔진 ─────────────

type Spec = {
  key: string
  chart: string
  date?: string
  code: string
  side?: 'rt' | 'lt' | 'both'
  site?: string
  level?: string
  drug?: [string, string]
  round?: number
  doctor?: string
  lines?: string[]
  hole?: boolean
  bit: string
}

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
/** 가짜 엔진 줄: 그 코드 엔진 칸의 틀을 진료 값으로 채운다(엔진처럼 {레벨}은 척추 글자를 뗀 값, {시술}은 이름 · 레벨 · 좌우) */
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
    회차: s.round === undefined ? '' : String(s.round),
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
    const ctx = { codes: new Set(rxOf(s).map((row) => row.code)), regions: new Set(facts[0].regions), chartText: (s.lines ?? []).join('\n'), doctors: s.doctor ? [s.doctor] : [], words: slotWords(p), facts }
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
  return { key: s.key, chart: s.chart, date, month: date.slice(0, 7), name: `가상${s.chart}`, lines, hints: lines.map(() => null), rx: rxOf(s), dx: [], memosInBit: [s.bit], doctors: s.doctor ? [s.doctor] : [] }
}
type HistRow = { chart: string; date: string; memo: string; codes?: string[] }
/** 앞선 이력 메모 n건(날짜는 하루씩, 차트는 열 명이 돌아가며) */
const filler = (n: number, memo: string, start = '2026-06-01', prefix = 'H'): HistRow[] =>
  Array.from({ length: n }, (_, i) => ({ chart: `${prefix}${i % 10}`, date: addDays(start, i), memo, codes: ['LA358'] }))
function historyOf(rows: HistRow[]): History {
  const out: History = new Map()
  for (const row of rows) {
    const days = out.get(row.chart) ?? new Map<string, { codes: string[]; memo: string }>()
    days.set(row.date, { codes: row.codes ?? [], memo: row.memo })
    out.set(row.chart, days)
  }
  return out
}
function monthOf(specs: Spec[], extra: HistRow[] = filler(30, '◈MBB L4,5 Rt'), doctorNames?: Map<string, string | null>): ClaimMonth {
  const visits = specs.map(visitOf)
  const history = historyOf([...extra, ...visits.map((v) => ({ chart: v.chart, date: v.date, memo: v.memosInBit[0], codes: v.rx.map((row) => row.code) }))])
  return {
    period: { from: '2026-11-01', to: '2026-11-30' },
    visits,
    history,
    historyRange: { from: '2025-12-01', to: '2026-11-30' },
    rxByDay: new Map(),
    rxDayOrder: [],
    hasDx: false,
    ...(doctorNames ? { doctorNames } : {}),
  } as unknown as ClaimMonth
}

/** 약 줄 둘(연골주사 아님 · 연골주사)을 더한 기본 문구 병원 */
function base(): Phrases {
  let p = neutralPhrases()
  p = setAt(p, '/CODEMAP/X19', { n: '덱사', k: 'drug', rg: null })
  return setAt(p, '/CODEMAP/X89', { n: '히알론', k: 'drug', rg: 'knee', cartilage: true })
}

/** 같은 고침을 차트 셋에 돌려 n번 */
function many(n: number, make: (i: number) => Omit<Spec, 'key' | 'chart'> & { chart?: string }, prefix = 'v', charts = ['C1', 'C2', 'C3']): Spec[] {
  return Array.from({ length: n }, (_, i) => ({ key: `${prefix}${i}`, chart: charts[i % charts.length], date: addDays('2026-11-02', i), ...make(i) }))
}

const SINCE = '2026-11-01'
async function build(specs: Spec[], opts: { phrases?: Phrases; state?: MemoAutoState; since?: string | null; history?: HistRow[]; forbidden?: string[]; doctorNames?: Map<string, string | null>; stop?: () => boolean } = {}): Promise<BuildResult> {
  return buildFirst(
    {
      month: monthOf(specs, opts.history, opts.doctorNames),
      phrases: opts.phrases ?? base(),
      state: opts.state ?? emptyState(),
      since: opts.since === undefined ? SINCE : opts.since,
      today: '2026-12-10',
      forbidden: opts.forbidden ?? [],
      stop: opts.stop ?? (() => false),
    },
    fakeEngine(specs),
  )
}
const made = (result: BuildResult) => {
  if (result.kind !== 'made') throw new Error(`made가 아님: ${result.kind}`)
  return result
}
const changeAt = (changes: readonly Change[], path: string) => changes.find((change) => change.edits.some((edit) => edit.path === path))

// ── 메모 수 · 모양 ─────────────

describe('메모 수와 모양', () => {
  it('AC-10704.1 빈 글 아닌 이력 메모가 30 미만이면 설정을 만들지 않고 few', async () => {
    const history = [...filler(29, '◈MBB L4,5 Rt'), ...filler(5, '   ', '2026-08-01', 'B')]
    const result = await buildFirst({ month: { ...monthOf([], history) }, phrases: base(), state: emptyState(), since: null, today: '2026-12-10', forbidden: [], stop: () => false }, fakeEngine([]))
    expect(result).toEqual({ kind: 'few', memos: 29 })
  })

  it('AC-10704.2 since 전 메모가 30건 이상이면 그것만 센다', () => {
    const rows = [...filler(30, '◈MBB L4,5 우측', '2026-05-01'), ...filler(20, '◈MBB L4,5 Rt', '2026-11-02', 'N')]
    const votes = shapeVotes(historyOf(rows), '2026-11-01')
    expect(votes.sideStyle).toMatchObject({ value: 'ko', n: 30, of: 30 })
  })

  it('AC-10704.2 이력 끝 석 달 안 표가 10개 이상이면 그것만으로 다수결한다', () => {
    const rows = [...filler(40, '◈MBB L4,5 우측', '2026-01-01'), ...filler(12, '◈MBB L4,5 Rt', '2026-10-01', 'R')]
    expect(shapeVotes(historyOf(rows), null).sideStyle).toMatchObject({ value: 'Rt', n: 12, of: 12 })
    const few = [...filler(40, '◈MBB L4,5 우측', '2026-01-01'), ...filler(9, '◈MBB L4,5 Rt', '2026-10-01', 'R')]
    expect(shapeVotes(historyOf(few), null).sideStyle).toMatchObject({ value: 'ko', n: 40, of: 49 })
  })

  it('AC-10704.2 1등이 60% 미만이거나 mixed · 못 찾음은 표가 아니다', () => {
    const split = [...filler(5, '◈MBB L4,5 우측', '2026-05-01'), ...filler(4, '◈MBB L4,5 Rt', '2026-05-10', 'R')]
    expect(shapeVotes(historyOf(split), null).sideStyle).toBeUndefined()
    const mixed = [...filler(6, '◈MBB L4,5 우측\n◈SSNB Rt', '2026-05-01'), ...filler(4, '◈MBB L4,5 우측', '2026-05-10', 'R')]
    expect(shapeVotes(historyOf(mixed), null).sideStyle).toMatchObject({ value: 'ko', n: 4, of: 4 })
  })

  it('AC-10704.2 모양 후보: 1등 값을 applyAnswers로 얹고 재서 넣는다(글 모양 · 좌우 표기)', async () => {
    const specs = many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', bit: '◈MBB L4,5 우측' }))
    const result = made(await build(specs, { since: null, history: filler(35, '◈MBB L4,5 우측') }))
    expect(result.phrases.TPL.sideStyle).toBe('ko')
    const change = changeAt(result.changes, '/TPL/sideStyle')!
    expect(change).toMatchObject({ kind: 'shape', label: '글 모양', what: '좌우 표기', before: 'Rt / Lt', after: '우측 / 좌측', n: 41, of: 41, group: 'first', who: 'auto' })
    expect(change.p).toBeGreaterThanOrEqual(2)
    expect(change.edits).toEqual([{ path: '/TPL/sideStyle', after: 'ko' }])
    expect(result).toMatchObject({ before: 0, after: 6, visits: 6, memos: 41 })
  })

  it("AC-10704.2 바뀌는 칸이 'blank'가 아니면(손으로 정한 좌우 표기) 모양 후보를 버린다", async () => {
    const specs = many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', bit: '◈MBB L4,5 우측' }))
    const result = await build(specs, { phrases: setAt(base(), '/TPL/sideStyle', 'upper'), since: null, history: filler(35, '◈MBB L4,5 우측') })
    expect(result.kind).toBe('none')
  })
})

// ── 처방 문구 ─────────────

describe('처방 문구', () => {
  it('AC-10704.3 시술 하나인 진료의 같은 틀이 환자 2명 · 진료 3번 · 60% 이상이면 엔진 칸 고침 후보', async () => {
    const specs = many(6, (i) => ({ code: 'LA358', side: 'rt', level: '4,5', bit: i < 5 ? '◈MBB L4,5 Rt 시행함' : '◈MBB L4,5 Rt' }))
    const result = made(await build(specs))
    const after = 'MBB L{레벨} {좌우} 시행함'
    expect(result.phrases.TPL.byProc?.MBB).toBe(after)
    const change = changeAt(result.changes, '/TPL/byProc/MBB')!
    expect(change).toMatchObject({ kind: 'line', label: '처방 문구', what: 'LA358 MBB', before: '{시술}', after, ex: '예: MBB L4,5 Rt 시행함', n: 5, of: 6, p: 3, group: 'first' })
    expect(change.edits).toEqual([{ path: '/TPL/byProc/MBB', after }])
    expect(result.origin['/TPL/byProc/MBB']).toEqual({ who: 'auto', v: valueHash(after, '/TPL/byProc/MBB') })
    expect(result).toMatchObject({ before: 1, after: 5, visits: 6 })
  })

  it('AC-10704.3 60% 미만 · 진료 3번 미만이면 후보가 아니고, 처방이 둘인 진료는 세지 않는다', async () => {
    const thin = many(6, (i) => ({ code: 'LA358', side: 'rt', level: '4,5', bit: i < 3 ? '◈MBB L4,5 Rt 시행함' : '◈MBB L4,5 Rt' }))
    expect((await build(thin)).kind).toBe('none')
    const two = many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', drug: ['LA247', 'SSNB'], bit: '◈MBB L4,5 Rt 시행함' }))
    expect((await build(two)).kind).toBe('none')
  })

  it('AC-10704.9 (가) · AC-10719.2 빈칸 줄을 채운 고침은 틀 고침이 아니다(빈칸 진료는 증거에 들지만 채운 좌우가 글자로 남아 배우지 않음)', async () => {
    const specs = many(6, () => ({ code: 'LA358', level: '4,5', hole: true, bit: '◈Rt MBB L4,5' }))
    expect(await build(specs)).toMatchObject({ kind: 'none', visits: 6 })
  })

  it('AC-10704.9 (나) 그 진료 약 이름만 더한 고침은 후보가 되지 않는다', async () => {
    const specs = many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', drug: ['X19', '덱사주'], bit: '◈MBB L4,5 Rt 덱사' }))
    expect((await build(specs)).kind).toBe('none')
  })

  it('AC-10704.9 (다) · AC-10704.11 연골주사 줄은 회차만 다른 메모가 {회차} 틀 하나로 모여 60%를 넘는다', async () => {
    const specs = many(6, (i) => ({ code: 'KK090', side: 'lt', site: 'shoulder', drug: ['X89', '히알론주'], round: [1, 3, 4][i % 3], bit: `◈Lt shoulder 연골주사 ${[1, 3, 4][i % 3]}차` }))
    const result = made(await build(specs))
    const change = changeAt(result.changes, '/TPL/ara')!
    expect(change).toMatchObject({ kind: 'line', what: 'KK090 IA', after: '{좌우} {부위} 연골주사 {회차}차', n: 6, of: 6 })
    // AC-10704.10 보기 글은 진료 값(Lt · shoulder · 1/3/4차)을 쓰지 않는다
    expect(change.ex).toBe('예: Rt knee 연골주사 2차')
  })

  it('AC-10704.11 byProc 칸에는 회차만 다른 메모가 모이지 않는다({회차} 틀 후보 없음)', async () => {
    const specs = many(6, (i) => ({ code: 'LA358', side: 'rt', level: '4,5', bit: `◈MBB L4,5 Rt ${(i % 3) + 1}차` }))
    expect((await build(specs)).kind).toBe('none')
  })

  it('AC-10704.9 (라) 날짜가 든 줄은 후보가 아니고, L4/5는 날짜가 아니다', async () => {
    const dated = many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', bit: '◈MBB L4,5 Rt 12/05 시행' }))
    expect((await build(dated)).kind).toBe('none')
    const slash = many(6, () => ({ code: 'LA358', side: 'rt', level: '4/5', bit: '◈MBB L4/5 Rt 시행함' }))
    expect(changeAt(made(await build(slash)).changes, '/TPL/byProc/MBB')?.after).toBe('MBB L{레벨} {좌우} 시행함')
  })

  it('AC-10704.10 ex는 진료의 좌우 · 부위 · 레벨 · 약 값을 쓰지 않는다', async () => {
    const mbb = many(6, () => ({ code: 'LA358', side: 'lt', level: '3,4', bit: '◈MBB L3,4 Lt 시행함' }))
    const line = changeAt(made(await build(mbb)).changes, '/TPL/byProc/MBB')!
    expect(line.ex).toBe('예: MBB L4,5 Rt 시행함')
    const ia = many(6, () => ({ code: 'KK090', side: 'lt', site: 'shoulder', drug: ['X19', '덱사'], bit: '◈IA Lt shoulder(덱사) 시행' }))
    const change = changeAt(made(await build(ia)).changes, '/TPL/iaEtc')!
    expect(change.after).toBe('IA {좌우} {부위}{약제} 시행')
    for (const value of ['Lt', 'shoulder', '덱사']) expect(change.ex).not.toContain(value)
    expect(change.ex).toBe('예: IA Rt knee하이알 시행')
  })
})

// ── 원장님마다 · 차트 말 ─────────────

describe('원장님마다 · 차트 말', () => {
  const doctorSpecs = () => [
    ...many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', doctor: 'D1', bit: '◈MBB L4,5 Rt 시행함' }), 'a', ['A1', 'A2', 'A3']),
    ...many(4, () => ({ code: 'LA358', side: 'rt', level: '4,5', doctor: 'D2', bit: '◈MBB L4,5 Rt 확인함' }), 'b', ['B1', 'B2']),
  ]

  it('AC-10704.4 원장님 1등 틀이 병원 1등과 다르면 when.doctors 학습 줄 후보', async () => {
    const result = made(await build(doctorSpecs(), { doctorNames: new Map([['D2', '김원장']]) }))
    expect(result.phrases.TPL.byProc?.MBB).toBe('MBB L{레벨} {좌우} 시행함')
    const doctor = result.changes.find((change) => change.kind === 'doctor')!
    expect(doctor).toMatchObject({ label: '원장님마다', what: 'LA358 MBB · 김원장', n: 4, of: 4, p: 2, group: 'first' })
    const row = result.phrases.learned?.find((rule) => rule.when.doctors.includes('D2'))
    expect(row).toMatchObject({ kind: 'replace', from: 'MBB {레벨} {좌우} 시행함', to: 'MBB {레벨} {좌우} 확인함', on: true, made: '2026-12-10' })
    expect(row?.when).toMatchObject({ codes: ['LA358'], doctors: ['D2'] })
    expect(doctor.edits[0].path).toBe(learnPath(row!.id))
    expect(result.after).toBe(10)
    expect(validatePhrases(result.phrases).ok).toBe(true)
  })

  it('AC-10704.4 원장님 이름을 모르면 코드를 쓴다', async () => {
    const result = made(await build(doctorSpecs()))
    expect(result.changes.find((change) => change.kind === 'doctor')?.what).toBe('LA358 MBB · D2')
  })

  it('AC-10704.5 차트 말이 비트 메모 부위와 80% 이상 짝이고 엔진 부위가 빈칸이면 차트 말 줄 후보', async () => {
    const specs = [
      ...many(4, () => ({ code: 'KK090', lines: ['수근관'], bit: '◈IA injection of - wrist' }), 'w', ['W1', 'W2', 'W3']),
      ...many(3, () => ({ code: 'KK090', site: 'knee', lines: ['knee pain'], bit: '◈IA injection of - knee' }), 'k', ['K1', 'K2', 'K3']),
    ]
    const result = made(await build(specs))
    const path = siteWordPath({ codes: ['KK090'], word: '수근관' })
    const change = changeAt(result.changes, path)!
    expect(change).toMatchObject({ kind: 'word', label: '차트 말', what: '차트에 ‘수근관’', before: '(없음)', after: '부위 손목(wrist)', n: 4, of: 4, p: 3, group: 'first' })
    expect(change.ex).toBeUndefined()
    expect(change.edits).toEqual([{ path, after: { codes: ['KK090'], word: '수근관', site: 'wrist' } }])
    expect(result.phrases.TPL.siteWords).toEqual([{ codes: ['KK090'], word: '수근관', site: 'wrist' }])
    expect(validatePhrases(result.phrases).ok).toBe(true)
  })

  it('AC-10704.5 차트 말이 든 진료와 안 든 진료의 1등 틀이 다르면 when.chartWords 학습 줄 후보', async () => {
    const specs = [
      ...many(4, () => ({ code: 'LA358', side: 'rt', level: '4,5', lines: ['MRI'], bit: '◈MBB L4,5 Rt MRI 확인' }), 'm', ['M1', 'M2']),
      ...many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', lines: ['LBP'], bit: '◈MBB L4,5 Rt' }), 'n', ['N1', 'N2', 'N3']),
    ]
    const result = made(await build(specs))
    const row = result.phrases.learned?.find((rule) => rule.when.chartWords.includes('MRI'))
    expect(row).toMatchObject({ kind: 'replace', from: 'MBB {레벨} {좌우}', to: 'MBB {레벨} {좌우} MRI 확인' })
    expect(result.changes.find((change) => change.edits[0].path === learnPath(row!.id))).toMatchObject({ kind: 'word', label: '차트 말', what: '차트에 ‘MRI’', n: 4, of: 4 })
    expect(result.after).toBe(10)
  })
})

// ── 거르기 · 재기 ─────────────

describe('거르기와 재기', () => {
  const mbb = (bit = '◈MBB L4,5 Rt 시행함', charts = ['C1', 'C2', 'C3']) => many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', bit }), 'v', charts)

  it('AC-10704.6 (가) 금지어(불러온 환자 이름 · 차트번호)가 든 후보는 버린다', async () => {
    expect((await build(mbb('◈MBB L4,5 Rt 김가상 확인'), { forbidden: ['김가상'] })).kind).toBe('none')
    expect((await build(mbb('◈MBB L4,5 Rt 010-1234-5678'))).kind).toBe('none')
  })

  it('AC-10704.6 (나) 환자 1명에게서만 나온 후보는 버린다', async () => {
    expect((await build(mbb('◈MBB L4,5 Rt 시행함', ['Z1']))).kind).toBe('none')
  })

  it('AC-10704.6 (라) 막은 열쇠의 후보는 버린다', async () => {
    const state = { ...emptyState(), blocked: [blockKey({ path: '/TPL/byProc/MBB', after: 'MBB L{레벨} {좌우} 시행함' })] }
    expect((await build(mbb(), { state })).kind).toBe('none')
  })

  it("AC-10704.6 (마) 바꾸는 칸이 'hand'면 버리고 그 칸은 그대로다", async () => {
    const phrases = setAt(base(), '/TPL/byProc/MBB', 'MBB 손 틀 {좌우}')
    const result = await build(mbb('◈MBB 손 틀 Rt 시행함'), { phrases })
    expect(result.kind).toBe('none')
  })

  it("AC-10704.6 (바) 켠 'hand' 학습과 할 일 · from · when.codes가 같은 학습 후보는 버린다", async () => {
    const hand: LearnRule = {
      id: 'l0000abcd',
      name: 'LA358',
      kind: 'replace',
      from: 'MBB {레벨} {좌우} 시행함',
      to: 'MBB {레벨} {좌우} 손',
      after: '',
      when: { codes: ['LA358'], regions: [], chartWords: [], withCodes: [], doctors: ['D9'] },
      on: true,
      left: 0,
      made: '2026-10-01',
    }
    const specs = [
      ...many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', doctor: 'D1', bit: '◈MBB L4,5 Rt 시행함' }), 'a', ['A1', 'A2', 'A3']),
      ...many(4, () => ({ code: 'LA358', side: 'rt', level: '4,5', doctor: 'D2', bit: '◈MBB L4,5 Rt 확인함' }), 'b', ['B1', 'B2']),
    ]
    const result = made(await build(specs, { phrases: { ...base(), learned: [hand] } }))
    expect(result.changes.some((change) => change.kind === 'doctor')).toBe(false)
    expect(result.phrases.learned).toEqual([hand])
  })

  it('AC-10704.7 모양 → 처방 문구 → 원장님마다 → 차트 말 차례로 재어 넣는다', async () => {
    const specs = [
      ...many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', bit: '◈MBB L4,5 우측' }), 's', ['S1', 'S2', 'S3']),
      ...many(6, () => ({ code: 'KK061', side: 'rt', doctor: 'D1', bit: '◈신경간내주사 우측 확인' }), 'k', ['K1', 'K2', 'K3']),
      ...many(4, () => ({ code: 'KK061', side: 'rt', doctor: 'D2', bit: '◈신경간내주사 우측 점검' }), 'd', ['D1', 'D2']),
    ]
    const result = made(await build(specs, { since: null, history: filler(40, '◈MBB L4,5 우측') }))
    const rank = { shape: 0, line: 1, doctor: 2, word: 3, reset: 4 }
    const kinds = result.changes.map((change) => change.kind)
    expect(kinds).toEqual(['shape', 'line', 'doctor'])
    expect(kinds.map((kind) => rank[kind])).toEqual([...kinds.map((kind) => rank[kind])].sort((a, b) => a - b))
    expect(result.changes.every((change) => change.group === 'first' && change.who === 'auto' && change.at === '2026-12-10' && /^c[0-9a-f]{8}$/.test(change.id))).toBe(true)
    expect(new Set(result.changes.map((change) => change.id)).size).toBe(3)
    expect(result.phrases.TPL.byProc?.['신경간내주사']).toBe('신경간내주사 {좌우} 확인')
    expect(result).toMatchObject({ kind: 'made', memos: 56, visits: 16, before: 0, after: 16 })
  })

  it('AC-10704.7 넣은 것이 없으면 none, stop이면 stopped', async () => {
    const same = many(6, () => ({ code: 'LA358', side: 'rt', level: '4,5', bit: '◈MBB L4,5 Rt' }))
    expect(await build(same)).toEqual({ kind: 'none', memos: 36, visits: 6, before: 6 })
    expect(await build(mbb(), { stop: () => true })).toEqual({ kind: 'stopped' })
  })
})

// ── 늘어야 하는 같음 수(묶음 한 문장, REQ-10717) ─────────────

describe('Draft.minGain', () => {
  const specs = () => many(6, (i) => ({ code: 'LA358', side: 'rt', level: '4,5', bit: i < 5 ? '◈MBB L4,5 Rt 시행함' : '◈MBB L4,5 Rt' }))
  const after = 'MBB L{레벨} {좌우} 시행함'
  const draft = (minGain?: number): Draft => ({
    kind: 'line',
    label: '처방 문구',
    what: 'LA358 MBB',
    before: '{시술}',
    after,
    n: 5,
    of: 6,
    p: 3,
    sets: [{ path: '/TPL/byProc/MBB', after }],
    touches: ['LA358'],
    place: { kind: 'code', codes: ['LA358'] },
    ...(minGain === undefined ? {} : { minGain }),
  })
  async function add(minGain?: number) {
    const rows = specs()
    const engine = fakeEngine(rows)
    const evidence = evidenceVisits(monthOf(rows), base(), [], engine)
    const run = makeRunner({ phrases: base(), state: emptyState(), evidence, engine, stop: () => false, today: '2026-12-10', forbidden: [], mode: 'first' })
    return { result: await run.add(draft(minGain)), run }
  }

  it('AC-10717.3 minGain이 있으면 gate를 지나도 같음 수가 바탕보다 그만큼 늘어야 넣는다(1 → 5, 4 늚)', async () => {
    const short = await add(5)
    expect(short.result).toBe('dropped')
    expect(short.run.changes).toEqual([])
    expect(short.run.phrases.TPL.byProc?.MBB).toBeUndefined()
    const enough = await add(4)
    expect(enough.result).toBe('added')
    expect(enough.run.phrases.TPL.byProc?.MBB).toBe(after)
  })

  it('AC-10717.3 minGain이 없으면 지금처럼 gate만 본다', async () => {
    expect((await add()).result).toBe('added')
  })
})

// ── 진짜 엔진 · 병원 셋 ─────────────

const KNOWN = {
  top: ['TPL', 'CODEMAP', 'CODEMAP_DEL', 'procedureDrugs', 'memoRules', 'chartWords', 'learned', 'learnKinds', 'learnWait'],
  tpl: [
    'main', 'mainCentral', 'mainPeripheral', 'mainCentralCodes', 'mainPeripheralCodes', 'twoSiteRules', 'intervalCodes', 'lidoCodes', 'intervalDays', 'reasonPriority',
    'sideStyle', 'drugWrap', 'drugQty', 'drugUnit', 'drugLocal', 'kneeSetSkipIa', 'splitCpb', 'splitSnb', 'cpb', 'snb', 'ara', 'klg', 'iaAra', 'iaEtc', 'ts', 'itv', 'ia2', 'icnb',
    'sideAuto', 'sideKeep', 'sideQuantity', 'sideOmit', 'sideByCode', 'procedureTypes', 'sideRuleVersion', 'sideMode', 'sideSpread', 'cartilageSideLang', 'drugNames', 'drugUnlistedOther',
    'lineJoin', 'sentence', 'guides', 'levelSep', 'fixedPhrases', 'siteNames', 'rename', 'mark', 'splitEach', 'byRegion', 'byProc', '__labels', '__catalog', '__codeHistory',
    'tsWords', 'levelTight', 'siteWords', 'tsEach', 'lineGap',
  ],
  code: ['n', 'k', 'rg', 'memo', 'add', 'cartilage', 'cartilageMemo', 'displayName', 'bitActive', 'bitName', 'bitKind', 'standardCode', 'steroid', 'localAnesthetic', 'carm', 'injectionDrug', 'pendingReview', 'templateKey'],
  rules: ['singleOwnerDrug', 'iaSide', 'kneeSetIaWithDrug', 'autoLearn', 'order'],
  learned: ['id', 'name', 'kind', 'from', 'to', 'after', 'when', 'on', 'left', 'made', 'used', 'miss', 'off'],
  when: ['codes', 'regions', 'chartWords', 'withCodes', 'doctors', 'line'],
  siteWord: ['codes', 'word', 'site', 'text'],
}
/** 지금 검사가 모르는 열쇠(최상위 · TPL · CODEMAP 줄 · memoRules · 학습 줄 · 차트 말 줄) */
function unknownKeys(p: Phrases): string[] {
  const out: string[] = []
  const check = (where: string, value: unknown, known: string[]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) for (const key of Object.keys(value)) if (!known.includes(key)) out.push(`${where}.${key}`)
  }
  check('', p, KNOWN.top)
  check('TPL', p.TPL, KNOWN.tpl)
  for (const [code, row] of Object.entries(p.CODEMAP)) check(`CODEMAP.${code}`, row, KNOWN.code)
  check('memoRules', p.memoRules, KNOWN.rules)
  for (const row of p.learned ?? []) {
    check('learned', row, KNOWN.learned)
    check('learned.when', row.when, KNOWN.when)
  }
  for (const row of Array.isArray(p.TPL.siteWords) ? p.TPL.siteWords : []) check('siteWords', row, KNOWN.siteWord)
  return out
}

/** 진짜 엔진(createMemoEngine + 학습 덧씌우기)으로 채운 AutoEngine — Worker와 같은 일을 시험 안에서 한다 */
function realEngine(month: ClaimMonth): AutoEngine {
  const cache = new Map<string, Map<string, { text: string; facts: LineFact[]; origins: ReturnType<typeof applyLearned>['origins'] }>>()
  const run = (p: Phrases) => {
    const key = JSON.stringify(p)
    const hit = cache.get(key)
    if (hit) return hit
    const engine = createMemoEngine(p, {})
    const out = new Map<string, { text: string; facts: LineFact[]; origins: ReturnType<typeof applyLearned>['origins'] }>()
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

function realMonth(side: string): ClaimMonth {
  const visits: Visit[] = []
  const add = (key: string, chart: string, lines: string[], rows: RxLine[], bit: string, i: number) => {
    const date = addDays('2026-11-02', i)
    visits.push({ key, chart, date, month: '2026-11', name: `가상${chart}`, lines, hints: lines.map(() => null), rx: rows, dx: [], memosInBit: [bit] })
  }
  for (let i = 0; i < 6; i++) add(`m${i}`, `7000${i % 3}`, ['LBP', 'MBB L4,5 Rt'], [rx('LA358')], `◈MBB L4,5 ${side} 시행함`, i)
  for (let i = 0; i < 6; i++) add(`s${i}`, `7100${i % 3}`, ['Rt shoulder pain', 'Rt SSNB'], [rx('LA247')], `◈SSNB ${side} 시행`, i)
  for (let i = 0; i < 6; i++) add(`i${i}`, `7200${i % 3}`, ['Rt knee pain', 'Rt knee IA'], [rx('KK090'), rx('X19', '덱사주')], '◈IA injection of - knee(덱사) 시행', i)
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  for (const v of visits) {
    const days = rxByDay.get(v.chart) ?? new Map<string, RxLine[]>()
    days.set(v.date, v.rx)
    rxByDay.set(v.chart, days)
  }
  const history = historyOf([...filler(30, `◈MBB L4,5 ${side} 시행함`), ...visits.map((v) => ({ chart: v.chart, date: v.date, memo: v.memosInBit[0], codes: v.rx.map((row) => row.code) }))])
  return { period: { from: '2026-11-01', to: '2026-11-30' }, visits, history, historyRange: { from: '2025-12-01', to: '2026-11-30' }, rxByDay, rxDayOrder: [], hasDx: false } as unknown as ClaimMonth
}

function realClinic(): Phrases {
  let p = neutralPhrases()
  p = setAt(p, '/CODEMAP/X19', { n: '덱사', k: 'drug', rg: null })
  return setAt(p, '/procedureDrugs', { KK090: { 덱사: { use: 'include', place: 'afterProc' } } })
}

describe('진짜 엔진 — 병원 셋', () => {
  const handLearn: LearnRule = {
    id: 'l1234abcd',
    name: 'LA247',
    kind: 'replace',
    from: 'SSNB',
    to: 'SSNB 학습함',
    after: '',
    when: { codes: ['LA247'], regions: [], chartWords: [], withCodes: [], doctors: [] },
    on: true,
    left: 0,
    made: '2026-10-01',
  }
  const hospitals: { name: string; phrases: () => Phrases; side: string; hand: (p: Phrases) => unknown }[] = [
    { name: '기본 문구 병원', phrases: realClinic, side: 'Rt', hand: (p) => [p.CODEMAP.X19, p.procedureDrugs] },
    {
      name: '손본 병원',
      phrases: () => setAt(setAt(realClinic(), '/TPL/sideStyle', 'upper'), '/TPL/byProc/SSNB', 'SSNB {좌우} 직접'),
      side: 'RT',
      hand: (p) => [p.TPL.sideStyle, p.TPL.byProc?.SSNB, p.CODEMAP.X19, p.procedureDrugs],
    },
    { name: '학습이 있는 병원', phrases: () => ({ ...realClinic(), learned: [handLearn] }), side: 'Rt', hand: (p) => [p.learned?.find((row) => row.id === handLearn.id), p.CODEMAP.X19, p.procedureDrugs] },
  ]

  it.each(hospitals)('AC-10704.8 · AC-10715.2 $name: 결과 설정은 지금 검사를 지나고 모르는 열쇠가 없으며 hand 칸은 그대로다', async ({ phrases, side, hand }) => {
    const month = realMonth(side)
    const start = phrases()
    const result = await buildFirst({ month, phrases: start, state: emptyState(), since: null, today: '2026-12-10', forbidden: [], stop: () => false }, realEngine(month))
    expect(['made', 'none']).toContain(result.kind)
    const out = result.kind === 'made' ? result.phrases : start
    expect(validatePhrases(out).ok).toBe(true)
    expect(unknownKeys(out)).toEqual([])
    expect(hand(out)).toEqual(hand(start))
    for (const key of ['origin', 'changes', 'pending', 'asks', 'blocked', 'months']) expect(Object.hasOwn(out, key)).toBe(false)
  })

  it('AC-10704.8 기본 문구 병원은 진짜 엔진으로 재어 나아진 것만 넣는다', async () => {
    const month = realMonth('Rt')
    const result = made(await buildFirst({ month, phrases: realClinic(), state: emptyState(), since: null, today: '2026-12-10', forbidden: [], stop: () => false }, realEngine(month)))
    expect(result.after).toBeGreaterThan(result.before)
    expect(result.changes.length).toBeGreaterThan(0)
  })
})
