import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ourClinicPhrases, type Phrases } from '@/lib/precheck/memo'
import { applyLearned, autoLearn, autoTemplate, slotWords, waitKey, type LearnContext, type LineOrigin, type Slots } from '@/lib/precheck/memo/learn'
import type { LearnRule, LearnWait, LearnWhen, MemoVisit } from '@/lib/precheck/memo/types'
import type { CheckSettings, ClaimMemosJson, InputSelection, MemoRowRaw, MemoScreenView, PrecheckFromScreen, PrecheckToPort, PrecheckToScreen, StoreLoadJson, StoreMonthJson, Visit, VisitMemo } from '@/types/precheck'
import { createPrecheckJobs } from './jobs'
import { firstLearnKinds, learnSetup, shownOrigins, visitCodes } from './learnJobs'
import { loadTables } from './tables'

// 청구 메모 학습의 Worker 쪽(specs/claim-learn design.md 4·5·5-1·5-2·6·7·10절, TASK-5). 학습 함수(learn.ts)의 origins·autoTemplate·autoLearn과
// Worker 메시지 learnAuto·learnDraft·firstLearn·learnUsed, 메모 보기의 learned·holes·sameDay·handStats를 본다. 시험 자료는 가짜 달 fixtures/precheck/fake/claim-month-memo.json

const FAKE = (name: string) => readFileSync(fileURLToPath(new URL(`../../../fixtures/precheck/fake/${name}`, import.meta.url)), 'utf-8')
const MEMO_MONTH = FAKE('claim-month-memo.json')
/** 가짜 달을 고친 글자 */
const monthWith = (edit: (raw: { s83: Record<string, string>[]; history: Record<string, unknown>[] } & Record<string, unknown>) => void) => {
  const raw = JSON.parse(MEMO_MONTH)
  edit(raw)
  return JSON.stringify(raw)
}

const PHRASES = ourClinicPhrases()
const WORDS = slotWords(PHRASES)
const WHEN: LearnWhen = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
/** 허리 MBB 줄을 바꾸는 학습(지어낸 문장) */
const R: LearnRule = { id: 'l0000a001', name: 'LA358 · 허리', kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행 (C-arm guide 하에)', after: '', when: { ...WHEN }, on: true, left: 3, made: '2026-11-01' }
const rule = (patch: Partial<LearnRule> = {}): LearnRule => ({ ...R, when: { ...R.when }, ...patch })
const CTX: LearnContext = { codes: new Set(['LA358']), regions: new Set(['lumbar']), chartText: '', doctors: [], words: WORDS }

// ── learn.ts: applyLearned의 origins ──────────

describe('AC-9301.1 applyLearned origins: 보이는 줄마다 바탕 엔진 줄과 쓴 학습', () => {
  const TEXT = '◈Rt MBB L4,5\n◈SNB\n\n◈PDNB'

  it('AC-9301.1: 다섯째 값 origins를 주면 줄마다 {line, engine, rule}을 함께 준다(바꾼 줄 = 엔진 줄과 학습, 더한 줄 = 엔진 줄 없음, 뺀 줄은 없음), AC-18701.3: 뺀 끝 줄 앞의 빈 줄도 없다', () => {
    const rules = [rule({ when: { ...WHEN, regions: [] }, to: '{좌우} MBB {레벨} 시행' }), rule({ id: 'l0000a002', kind: 'add', from: '', to: '◈C-arm', after: 'SNB' }), rule({ id: 'l0000a003', kind: 'remove', from: 'PDNB', to: '' })]
    const result = applyLearned(TEXT, rules, CTX, undefined, 'origins')
    expect(result.text).toBe('◈Rt MBB L4,5 시행\n◈SNB\n◈C-arm')
    expect(result.used).toEqual(['l0000a001', 'l0000a003', 'l0000a002'])
    expect(result.origins).toEqual([
      { line: '◈Rt MBB L4,5 시행', engine: '◈Rt MBB L4,5', rule: 'l0000a001' },
      { line: '◈SNB', engine: '◈SNB', rule: null },
      { line: '◈C-arm', engine: null, rule: 'l0000a002' },
    ])
    expect(result.origins.map((origin) => origin.line).join('\n')).toBe(result.text)
  })

  it('AC-9301.1·AC-9316.1: origins 없이 부르면 지금처럼 {text, used}뿐이고 글·쓴 학습은 origins를 줄 때와 같다', () => {
    const plain = applyLearned(TEXT, [R], CTX, undefined)
    expect(Object.keys(plain).sort()).toEqual(['text', 'used'])
    const withOrigins = applyLearned(TEXT, [R], CTX, undefined, 'origins')
    expect({ text: withOrigins.text, used: withOrigins.used }).toEqual(plain)
  })

  it('AC-9301.1: 쓸 학습이 없으면 줄마다 엔진 줄 그대로이고, 한 줄 모드는 글 전체가 한 줄이다', () => {
    expect(applyLearned(TEXT, [], CTX, undefined, 'origins').origins).toEqual(TEXT.split('\n').map((line) => ({ line, engine: line, rule: null })))
    const one = applyLearned('◈Rt MBB L4,5 ◈SNB', [rule({ from: '{좌우} MBB {레벨} ◈SNB', to: '{좌우} MBB {레벨} 시행 ◈SNB' })], CTX, 'oneLine', 'origins')
    expect(one.origins).toEqual([{ line: '◈Rt MBB L4,5 시행 ◈SNB', engine: '◈Rt MBB L4,5 ◈SNB', rule: 'l0000a001' }])
  })
})

// ── learn.ts: autoTemplate ──────────

describe('AC-9301.1 autoTemplate: 새 문장의 그 진료 값을 바뀌는 칸으로', () => {
  it('AC-9301.1: 그 진료의 좌우·레벨·부위 글자와 같은 글자만 {좌우}·{레벨}·{부위}로 바꾼다', () => {
    expect(autoTemplate('Rt MBB L4,5 시행 (C-arm guide 하에)', { 좌우: 'Rt', 레벨: 'L4,5' }, WORDS)).toBe('{좌우} MBB {레벨} 시행 (C-arm guide 하에)')
    expect(autoTemplate('요추부 MBB L4,5 Rt', { 부위: '요추부', 레벨: 'L4,5', 좌우: 'Rt' }, WORDS)).toBe('{부위} MBB {레벨} {좌우}')
  })

  it('AC-9301.1: 그 진료 값과 다른 글자·칸 값이 없는 글자는 그대로 둔다(글자 그대로 안내는 학습 창이 한다)', () => {
    expect(autoTemplate('Lt MBB L3,4', { 좌우: 'Rt', 레벨: 'L4,5' }, WORDS)).toBe('Lt MBB L3,4')
    expect(autoTemplate('Rt MBB L4,5', {}, WORDS)).toBe('Rt MBB L4,5')
  })
})

// ── learn.ts: autoLearn ──────────

describe('AC-9301.1 autoLearn: 고친 줄마다 학습을 저절로 만든다', () => {
  /** 엔진 줄의 칸 값(Worker는 줄에서 잡는다): 시험에서는 정해 둔 값 */
  const slotsOf = (line: string): Slots => (line.includes('L4,5') ? { 좌우: 'Rt', 레벨: 'L4,5' } : {})
  const ENGINE = '◈Rt MBB L4,5\n◈SNB'
  const run = (edited: string, options: { shown?: string; rules?: LearnRule[]; when?: LearnWhen; forbidden?: string[] } = {}) => {
    const rules = options.rules ?? []
    const shown = applyLearned(options.shown ?? ENGINE, rules, CTX, undefined, 'origins')
    return autoLearn({ shown: shown.text, edited, origins: shown.origins, when: options.when ?? WHEN, slotsOf, words: WORDS, phrases: PHRASES, rules, forbidden: options.forbidden ?? ['가상환자01', '900001'] })
  }
  const NONE = { seen: [], misses: [], style: [], personal: 0, valueOnly: 0, lines: [] }

  it('AC-9301.1·AC-9403.1: 바꾼 줄은 줄 바꿈 후보(seen)다: 줄 틀 = 엔진 줄의 틀, 문장 = 새 줄의 그 진료 값을 칸으로, 조건 = 처방 코드 + 부위, 켜짐·남은 확인 3·조건 이름', () => {
    expect(run('◈Rt MBB L4,5 시행 (C-arm guide 하에)\n◈SNB')).toEqual({
      ...NONE,
      seen: [{ kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행 (C-arm guide 하에)', after: '', when: WHEN, on: true, left: 3, name: 'LA358 · 허리' }],
      lines: [{ kind: 'replace', old: '◈Rt MBB L4,5', new: '◈Rt MBB L4,5 시행 (C-arm guide 하에)' }],
    })
  })

  it('AC-9301.1: 더한 줄은 줄 더함(앞 줄 틀 = 앞 엔진 줄의 틀), 뺀 줄은 줄 뺌이다', () => {
    expect(run('◈Rt MBB L4,5\n◈C-arm guide 하에\n◈SNB').seen).toEqual([{ kind: 'add', from: '', to: '◈C-arm guide 하에', after: '{좌우} MBB {레벨}', when: WHEN, on: true, left: 3, name: 'LA358 · 허리' }])
    expect(run('◈Rt MBB L4,5').seen).toEqual([{ kind: 'remove', from: 'SNB', to: '', after: '', when: WHEN, on: true, left: 3, name: 'LA358 · 허리' }])
  })

  it('AC-9406.1·AC-9403.1: 이미 학습이 쓴 줄을 다시 고치면 그 학습의 잇달아 고침(misses)이고 고친 줄은 후보(seen)다(옛 add·update 칸 없음)', () => {
    const result = run('◈Rt MBB L4,5 시행함\n◈SNB', { rules: [rule({ to: '{좌우} MBB {레벨} 시행' })] })
    expect(result).toEqual({
      ...NONE,
      seen: [{ kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행함', after: '', when: WHEN, on: true, left: 3, name: 'LA358 · 허리' }],
      misses: [R.id],
      lines: [{ kind: 'replace', old: '◈Rt MBB L4,5 시행', new: '◈Rt MBB L4,5 시행함' }],
    })
    expect(result).not.toHaveProperty('add')
    expect(result).not.toHaveProperty('update')
  })

  it('AC-9301.1: 쓴 학습의 조건이 이번 조건과 달라도 고친 줄은 이번 조건의 후보다', () => {
    const other = rule({ to: '{좌우} MBB {레벨} 시행', when: { ...WHEN, regions: [] } })
    const result = run('◈Rt MBB L4,5 시행함\n◈SNB', { rules: [other] })
    expect(result.seen).toEqual([expect.objectContaining({ kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행함', when: WHEN })])
  })

  it('AC-9301.1: 옛 줄에 빈칸 표시([… 확인])가 있던 줄을 채운 고침은 학습하지 않는다', () => {
    expect(run('◈ICNB Rt 3 level', { shown: '◈ICNB [좌우 확인] 3 level' })).toEqual(NONE)
  })

  it('AC-9301.1·AC-9303.1: 알아보는 모양 고침(좌우 표기)인 줄은 학습하지 않고 style에 넣는다', () => {
    const result = run('◈우측 MBB L4,5\n◈SNB')
    expect(result.seen).toEqual([])
    expect(result.style).toEqual([expect.objectContaining({ field: 'sideStyle', from: 'Rt', to: '우측' })])
  })

  it('AC-9301.5: 전화·주민번호·메일 모양이나 그 진료의 환자 이름·차트번호가 든 줄은 학습하지 않고 센다', () => {
    const result = run(`◈Rt MBB L4,5 ${['010', '1234', '5678'].join('-')}\n◈SNB\n◈가상환자01 보호자 동행\n◈차트 900001`)
    expect(result).toEqual({ ...NONE, personal: 3 })
  })

  it('AC-9301.1: 조건이 하나도 없거나(코드·부위 없음) 고친 줄이 없거나 300자를 넘으면 학습이 없다', () => {
    expect(run('◈Rt MBB L4,5 시행\n◈SNB', { when: { ...WHEN, codes: [], regions: [] } })).toEqual(NONE)
    expect(run('  ◈Rt MBB L4,5  \n\n◈SNB  ')).toEqual(NONE)
    expect(run(`◈Rt MBB L4,5 ${'가'.repeat(300)}\n◈SNB`)).toEqual(NONE)
  })

  it('AC-9301.5·AC-9316.2: 만든 학습에는 학습 모양 칸뿐이고 환자 값이 없다', () => {
    const { seen } = run('◈Rt MBB L4,5 시행\n◈SNB')
    expect(Object.keys(seen[0]).sort()).toEqual(['after', 'from', 'kind', 'left', 'name', 'on', 'to', 'when'])
    expect(JSON.stringify(seen)).not.toMatch(/가상환자|900001/)
  })
})

// ── Worker ──────────

const DAY = { from: '2026-10-12', to: '2026-10-12' }
const SETTINGS: CheckSettings = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: PHRASES, dxLinks: [] }
const SELECT: InputSelection = { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to }
/** 학습을 실은 설정 */
const withLearned = (rules: LearnRule[], learnKinds?: string[]): CheckSettings => ({ ...SETTINGS, phrases: { ...ourClinicPhrases(), learned: rules, ...(learnKinds ? { learnKinds } : {}) } as Phrases })
/** 진료: m41·m72·m73 = 허리 MBB(학습 R이 맞음), m44 = 허리 MBB 다른 줄 틀, m10 = 빈칸([좌우 확인]) */
const [M41, M72, M73, M44, M10] = ['m41', 'm72', 'm73', 'm44', 'm10']

function chunked(text: string) {
  const parts: string[] = []
  for (let i = 0; i < text.length; i += 4096) parts.push(text.slice(i, i + 4096))
  return { parts, end: { count: parts.length, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') } }
}

type Made = { jobs: ReturnType<typeof createPrecheckJobs>; posts: PrecheckToScreen[]; sent: PrecheckToPort[]; asks: number }
let ids = 0
async function stream(made: Pick<Made, 'jobs'>, id: string, text: string) {
  const { parts, end } = chunked(text)
  for (const [seq, data] of parts.entries()) await made.jobs.fromPort({ type: 'chunk', id, seq, data })
  await made.jobs.fromPort({ type: 'end', id, ...end })
}
const memosJson = (rows: MemoRowRaw[]) => JSON.stringify({ version: 1, period: DAY, truncated: false, invalidRows: 0, rows } satisfies ClaimMemosJson)
const storeJson = (work: Partial<StoreMonthJson>) => JSON.stringify({ months: { '2026-10': { drafts: {}, done: {}, journal: {}, ...work } } } satisfies StoreLoadJson)

/** 시험의 오늘(한국 날짜). 학습 R(만든 날 2026-11-01)이 90일 쉼(AC-9406.4)에 걸리지 않게 날을 박아 둔다 */
const TODAY = '2026-11-29'
async function ready(options: { settings?: CheckSettings; store?: Partial<StoreMonthJson>; month?: string; today?: string; memos?: MemoRowRaw[] } = {}): Promise<Made> {
  const posts: PrecheckToScreen[] = []
  const sent: PrecheckToPort[] = []
  const jobs = createPrecheckJobs({ post: (m) => posts.push(m), loadTables, toPort: (m) => sent.push(m), today: () => options.today ?? TODAY })
  const made = { jobs, posts, sent, asks: 0 }
  await loadAgain(made, 1, options)
  return made
}
/** 같은 Worker로 [자료 불러오기]를 한 번 더(불러오기 번호 load) */
async function loadAgain(made: Made, load: number, options: { settings?: CheckSettings; store?: Partial<StoreMonthJson>; month?: string; memos?: MemoRowRaw[] } = {}) {
  const { jobs, posts, sent } = made
  await jobs.fromScreen({ type: 'loadStart', load } satisfies PrecheckFromScreen)
  await stream(made, `month${load}`, options.month ?? MEMO_MONTH)
  await jobs.fromScreen({ type: 'month', id: `month${load}`, load } satisfies PrecheckFromScreen)
  await stream(made, `memos${load}`, memosJson(options.memos ?? []))
  await jobs.fromScreen({ type: 'loadPart', part: 'memos', id: `memos${load}`, load } satisfies PrecheckFromScreen)
  await stream(made, `store${load}`, storeJson(options.store ?? {}))
  await jobs.fromScreen({ type: 'loadPart', part: 'store', id: `store${load}`, load } satisfies PrecheckFromScreen)
  await jobs.fromScreen({ type: 'check', check: load, load, visible: DAY, settings: options.settings ?? SETTINGS } satisfies PrecheckFromScreen)
  // 점검 답 뒤에 지난 메모 장(memoBook, memo-book AC-10502.1)이 올 수 있어 마지막 check 메시지를 본다
  expect(posts.filter((m) => m.type === 'check').at(-1)).toMatchObject({ type: 'check', ok: true })
  posts.length = 0
  sent.length = 0
}
const viewOf = async (made: Made): Promise<MemoScreenView> => {
  const ask = ++made.asks
  await made.jobs.fromScreen({ type: 'memoView', ask, selection: SELECT } satisfies PrecheckFromScreen)
  const answer = made.posts.filter((m) => m.type === 'memoView' && m.ask === ask).at(-1)
  if (answer?.type !== 'memoView' || !answer.ok) throw new Error('memoView 답이 없다')
  return answer.view
}
const rowOf = (view: MemoScreenView, key: string) => view.table.find((row) => row.key === key)!
const targetOf = (view: MemoScreenView, key: string) => [...view.targets.batch, ...view.targets.left.flatMap((group) => group.rows)].find((row) => row.key === key)!
const postsOf = <T extends PrecheckToScreen['type']>(made: Made, type: T) => made.posts.filter((m): m is Extract<PrecheckToScreen, { type: T }> => m.type === type)
const edit = (made: Made, visitKey: string, text: string, via?: 'hole' | 'first') => made.jobs.fromScreen({ type: 'editMemo', visitKey, text, ...(via ? { via } : {}) } satisfies PrecheckFromScreen)
/** 옛 learnAuto 칸(claim-learn useLearned가 아직 읽음): Worker는 늘 비워 보낸다. TASK-7이 새 칸으로 옮기면 타입과 함께 지운다 */
/** MBB 줄의 줄 조건(그 줄 처방 코드 + 부위, 그 줄에서 본다, AC-9405.1) */
const LINE_WHEN: LearnWhen = { ...WHEN, line: true }
const MBB_SEEN = { kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행 (C-arm guide 하에)', after: '', when: LINE_WHEN, on: true, left: 3, name: 'LA358 · 허리' } as const
const copied = (made: Made, visitKey: string, text: string) => made.jobs.fromScreen({ type: 'memoCopied', visitKey, text } satisfies PrecheckFromScreen)
const LEARNED_TEXT = '◈Rt MBB L4,5 시행 (C-arm guide 하에)'

describe('AC-9302.1·AC-9302.6 Worker 덧씌우기: 메모 보기에 학습 글과 learned 꼬리표', { timeout: 60_000 }, () => {
  it('AC-9302.1·AC-9302.6: 조건이 맞는 진료의 엔진 줄이 학습 문장으로 바뀌고 줄(표·목록)에 learned {id, name, left}가 실린다', async () => {
    const view = await viewOf(await ready({ settings: withLearned([R]) }))
    for (const key of [M41, M73]) {
      expect(rowOf(view, key).text).toBe(LEARNED_TEXT)
      expect(rowOf(view, key).learned).toEqual([{ id: R.id, name: R.name, left: 3 }])
      expect(targetOf(view, key).learned).toEqual([{ id: R.id, name: R.name, left: 3 }])
    }
    expect(rowOf(view, M72).text).toBe('◈Both MBB L4,5,S1 시행 (C-arm guide 하에)')
    expect(rowOf(view, M44).text).toBe('◈MBB L4-S1 Rt')
    expect(rowOf(view, M44)).not.toHaveProperty('learned')
  })

  it('AC-9302.6: 남은 확인이 0인 학습도 꼬리표는 실린다(left 0). 꺼 둔 학습은 쓰지 않는다', async () => {
    expect(rowOf(await viewOf(await ready({ settings: withLearned([rule({ left: 0 })]) })), M41).learned).toEqual([{ id: R.id, name: R.name, left: 0 }])
    const off = rowOf(await viewOf(await ready({ settings: withLearned([rule({ on: false })]) })), M41)
    expect(off.text).toBe('◈Rt MBB L4,5')
    expect(off).not.toHaveProperty('learned')
  })

  it('AC-9316.1: 학습이 없으면 메모 글·줄 칸이 학습 칸이 없을 때와 한 글자도 같다', async () => {
    const plain = await viewOf(await ready())
    const empty = await viewOf(await ready({ settings: withLearned([]) }))
    expect(empty.table).toEqual(plain.table)
    expect(plain.table.some((row) => 'learned' in row)).toBe(false)
  })

  it('AC-9302.5: 이미 완료한 진료·비트 메모가 이미 있는 진료·사람이 고친 진료에는 학습을 쓰지 않는다', async () => {
    const done = rowOf(await viewOf(await ready({ settings: withLearned([R]), store: { done: { [M41]: true } } })), M41)
    expect(done.text).toBe('◈Rt MBB L4,5')
    expect(done).not.toHaveProperty('learned')
    const inBit = monthWith((raw) => {
      for (const row of raw.history) if (row.v === M41) row.m = '비트에 있던 다른 글(가상)'
    })
    expect(rowOf(await viewOf(await ready({ settings: withLearned([R]), month: inBit })), M41).text).toBe('◈Rt MBB L4,5')
    const drafted = rowOf(await viewOf(await ready({ settings: withLearned([R]), store: { drafts: { [M41]: '◈사람이 고친 글(가상)' } } })), M41)
    expect(drafted.text).toBe('◈사람이 고친 글(가상)')
    expect(drafted).not.toHaveProperty('learned')
  })

  it('AC-9302.5: 학습을 쓴 메모를 복사로 완료한 뒤 학습이 바뀌어도 그 진료의 글은 그대로다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await copied(made, M41, LEARNED_TEXT)
    await made.jobs.fromScreen({ type: 'check', check: 2, load: 1, visible: DAY, settings: withLearned([rule({ to: '{좌우} MBB {레벨} 다른 문장' })]) } satisfies PrecheckFromScreen)
    const view = await viewOf(made)
    expect(rowOf(view, M41).text).toBe(LEARNED_TEXT)
    expect(rowOf(view, M73).text).toBe('◈Rt MBB L4,5 다른 문장')
  })

  it('AC-9302.3: 진료한 원장님 조건은 도우미 0.15.0 진료의(visitDoctors)로 맞추고, 진료의를 모르면 맞지 않는다', async () => {
    const byDoctor = withLearned([rule({ when: { ...WHEN, doctors: ['D01'] } })])
    const known = monthWith((raw) => {
      raw.visitDoctors = [['900010', '20261012', 'D01']]
      raw.doctors = [['D01', '가상원장']]
    })
    const view = await viewOf(await ready({ settings: byDoctor, month: known }))
    expect(rowOf(view, M41).text).toBe(LEARNED_TEXT)
    expect(rowOf(view, M73).text).toBe('◈Rt MBB L4,5')
    expect(rowOf(await viewOf(await ready({ settings: byDoctor })), M41).text).toBe('◈Rt MBB L4,5')
  })
})

describe('AC-9301.1 learnAuto: 고친 글을 저장한 뒤 저절로 학습', { timeout: 60_000 }, () => {
  it('AC-9301.1·AC-9403.1·AC-9405.1: 고친 글을 저장(store.save)하고 바뀐 줄마다 후보 재료(seen, 조건 = 그 줄 처방 코드 + 부위·그 줄에서 봄)와 띠 줄 보기(lines)를 learnAuto로 보낸다', async () => {
    const made = await ready()
    await viewOf(made)
    made.posts.length = 0
    await edit(made, M73, LEARNED_TEXT)
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toHaveLength(1)
    expect(postsOf(made, 'learnAuto')).toEqual([
      {
        type: 'learnAuto',
        visitKey: M73,
       
        now: false,
        seen: [MBB_SEEN],
        misses: [],
        sameVisit: [],
        style: [],
        personal: 0,
        valueOnly: 0,
        lines: [{ kind: 'replace', old: '◈Rt MBB L4,5', new: LEARNED_TEXT }],
      },
    ])
    // 띠 줄 보기(lines)는 화면에만 두는 그 진료 글이라 빼고 본다(저장 재료인 seen·misses·sameVisit에 환자 값이 없다)
    expect(JSON.stringify(postsOf(made, 'learnAuto').map((m) => ({ ...m, lines: [] })))).not.toMatch(/가상환자|9\d{5}/)
  })

  it('AC-9406.1·AC-9407.2: 학습이 쓴 줄을 다시 고치면 그 학습의 잇달아 고침(misses)이고 고친 줄은 후보(seen)다. 고칠 때 learnUsed는 보내지 않는다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    expect(rowOf(await viewOf(made), M41).text).toBe(LEARNED_TEXT)
    made.posts.length = 0
    await edit(made, M41, '◈Rt MBB L4,5 시행')
    expect(postsOf(made, 'learnUsed')).toEqual([])
    expect(postsOf(made, 'learnAuto')).toEqual([
      {
        type: 'learnAuto',
        visitKey: M41,
       
        now: false,
        seen: [{ ...MBB_SEEN, to: '{좌우} MBB {레벨} 시행' }],
        misses: [R.id],
        sameVisit: [],
        style: [],
        personal: 0,
        valueOnly: 0,
        lines: [{ kind: 'replace', old: LEARNED_TEXT, new: '◈Rt MBB L4,5 시행' }],
      },
    ])
  })

  it('AC-9301.1: 빈칸만 채운 고침·앞뒤 빈칸만 다른 고침이면 learnAuto가 없다(고친 글은 그대로 저장)', async () => {
    const made = await ready()
    const view = await viewOf(made)
    expect(rowOf(view, M10).text).toBe('◈ICNB [좌우 확인] 3 level')
    await edit(made, M10, '◈ICNB Rt 3 level')
    await edit(made, M73, '  ◈Rt MBB L4,5  ')
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toHaveLength(2)
    expect(postsOf(made, 'learnAuto')).toEqual([])
  })

  it('AC-9301.5: 개인정보 모양 줄은 학습하지 않고 personal로 센다', async () => {
    const made = await ready()
    await viewOf(made)
    await edit(made, M73, `◈Rt MBB L4,5\n◈보호자 ${['010', '1234', '5678'].join('-')}`)
    expect(postsOf(made, 'learnAuto')).toEqual([{ type: 'learnAuto', visitKey: M73, now: false, seen: [], misses: [], sameVisit: [], style: [], personal: 1, valueOnly: 0, lines: [] }])
  })
})

describe('AC-9301.2 learnDraft: [조건 바꾸기]의 학습 창 재료', { timeout: 60_000 }, () => {
  const draftOf = async (made: Made, visitKey: string) => {
    made.posts.length = 0
    await made.jobs.fromScreen({ type: 'learnDraft', visitKey } satisfies PrecheckFromScreen)
    const answers = postsOf(made, 'learnDraft')
    expect(answers).toHaveLength(1)
    return answers[0]
  }

  it('AC-9301.2·AC-9301.3: 방금 학습한 줄 차이(옛 → 새, 줄 틀·문장)와 그 진료의 시술 코드·다른 코드·부위·진료의·금지 글·바뀌는 칸 글자를 준다', async () => {
    const doctors = monthWith((raw) => {
      raw.visitDoctors = [['900018', '20261012', 'D01']]
      raw.doctors = [['D01', '가상원장']]
    })
    const made = await ready({ month: doctors })
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    expect(await draftOf(made, M73)).toEqual({
      type: 'learnDraft',
      visitKey: M73,
      ok: true,
      diffs: [{ kind: 'replace', old: '◈Rt MBB L4,5', new: LEARNED_TEXT, before: '', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행 (C-arm guide 하에)', after: '', update: null, skip: null, style: null, miss: null }],
      codes: ['LA358'],
      withCodes: [],
      regions: ['lumbar'],
      doctors: [{ code: 'D01', name: '가상원장' }],
      forbidden: expect.arrayContaining(['가상환자18', '900018']),
      words: WORDS,
    })
  })

  it('AC-9301.2: 설정이 새 학습으로 다시 와도(메모가 학습 글이 되어도) 그 고침의 줄 차이를 준다', async () => {
    const made = await ready()
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    await made.jobs.fromScreen({ type: 'check', check: 2, load: 1, visible: DAY, settings: withLearned([R]) } satisfies PrecheckFromScreen)
    const draft = await draftOf(made, M73)
    if (!draft.ok) throw new Error('learnDraft ok가 거짓이다')
    expect(draft.diffs).toEqual([expect.objectContaining({ kind: 'replace', old: '◈Rt MBB L4,5', new: LEARNED_TEXT })])
  })

  it('AC-9301.2: 진료의를 모르는 진료(옛 도우미)면 doctors가 비고, 고치지 않은 진료는 줄 차이가 비며, 없는 진료는 ok 거짓이다', async () => {
    const made = await ready()
    await viewOf(made)
    expect(await draftOf(made, M41)).toMatchObject({ ok: true, diffs: [], doctors: [], codes: ['LA358'], regions: ['lumbar'] })
    expect(await draftOf(made, 'no-such-visit')).toEqual({ type: 'learnDraft', visitKey: 'no-such-visit', ok: false })
  })
})

describe('AC-9302.7 learnUsed: 학습이 쓰인 메모를 끝내면 done', { timeout: 60_000 }, () => {
  it('AC-9302.7: [복사(완료)]로 끝내면 그 진료에 쓰인 학습을 done으로 알린다. 학습이 없는 메모면 보내지 않는다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    const view = await viewOf(made)
    await copied(made, M41, LEARNED_TEXT)
    expect(postsOf(made, 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [R.id] }])
    made.posts.length = 0
    await copied(made, M44, rowOf(view, M44).text)
    expect(postsOf(made, 'learnUsed')).toEqual([])
  })

  it('AC-9302.7·AC-9407.1: 비트 입력이 완료로 끝난 진료들의 지킨 학습을 한 번에 done으로 알린다(같은 학습은 여러 명이어도 하나)', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await viewOf(made)
    await made.jobs.fromScreen({ type: 'buildInputBatch', run: 1, what: 'selection', selection: SELECT } satisfies PrecheckFromScreen)
    const send = made.sent.find((m) => m.cmd === 'bit.input')!
    const end = JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results: [M41, M73, M44].map((visitKey) => ({ visitKey, result: '완료', reason: '' })) })
    const id = `input${++ids}`
    await stream(made, id, end)
    made.posts.length = 0
    await made.jobs.fromPort({ type: 'sent', ticket: send.ticket, ok: true, id, count: 1 })
    expect(postsOf(made, 'inputDone')).toHaveLength(1)
    expect(postsOf(made, 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [R.id] }])
  })
})

// ── claim-memo-tune TASK-5: 학습 잇기·같은 진료 가리기·끝낼 때 지킨 학습·학습 조용히 바꾸기(design.md 6-2) ──────────

describe('AC-9403.3·AC-9403.7·AC-9404.6 editMemo via와 같은 진료 가리기', { timeout: 60_000 }, () => {
  const autos = (made: Made) => postsOf(made, 'learnAuto')

  it('AC-9403.3: 이 불러오기에서 진료 A가 만든 후보 열쇠를 A가 또 같은 고침으로 저장하면 sameVisit에 싣는다. 다른 진료의 같은 고침은 싣지 않는다', async () => {
    const made = await ready()
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    await edit(made, M73, '◈Rt MBB L4,5')
    await edit(made, M73, LEARNED_TEXT)
    await edit(made, M41, LEARNED_TEXT)
    const sent = autos(made)
    expect(sent.map((m) => [m.visitKey, m.seen, m.sameVisit])).toEqual([
      [M73, [MBB_SEEN], []],
      [M73, [MBB_SEEN], [waitKey(MBB_SEEN)]],
      [M41, [MBB_SEEN], []],
    ])
  })

  it('AC-9403.3: 새 [자료 불러오기](loadStart)는 같은 진료 기록을 지운다', async () => {
    const made = await ready()
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    await loadAgain(made, 2)
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    expect(autos(made).map((m) => m.sameVisit)).toEqual([[]])
  })

  it('AC-9403.7: 처음 학습 [고치기](via first)는 now 참이고 같은 진료 기록에 남기지 않는다(바로 학습이라 후보가 없다)', async () => {
    const made = await ready()
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT, 'first')
    await edit(made, M73, '◈Rt MBB L4,5')
    await edit(made, M73, LEARNED_TEXT)
    expect(autos(made).map((m) => [m.now, m.seen?.length, m.sameVisit])).toEqual([
      [true, 1, []],
      [false, 1, []],
    ])
  })

  it('AC-9404.6: 빈칸 단추로 채운 고침(via hole)은 저장만 하고 후보·학습·잇달아 고침을 셈하지 않는다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await viewOf(made)
    made.sent.length = 0
    await edit(made, M41, '◈Rt MBB L4,5 시행', 'hole')
    await edit(made, M73, '◈Lt MBB L4,5 경과(가상)', 'hole')
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toHaveLength(2)
    expect(autos(made)).toEqual([])
    expect(postsOf(made, 'learnUsed')).toEqual([])
    expect(rowOf(await viewOf(made), M41).text).toBe('◈Rt MBB L4,5 시행')
  })
})

describe('AC-9406.1 잇달아 고침은 이 불러오기에서 같은 진료 한 번', { timeout: 60_000 }, () => {
  it('AC-9406.1: 같은 진료가 같은 학습 줄을 또 고치면 misses에 다시 싣지 않고, 다른 진료의 고침은 싣는다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await viewOf(made)
    await edit(made, M41, '◈Rt MBB L4,5 시행')
    await edit(made, M41, LEARNED_TEXT)
    await edit(made, M41, '◈Rt MBB L4,5 시행')
    await edit(made, M73, '◈Rt MBB L4,5 시행')
    expect(postsOf(made, 'learnAuto').map((m) => [m.visitKey, m.misses])).toEqual([
      [M41, [R.id]],
      [M41, []],
      [M73, [R.id]],
    ])
  })
})

describe('AC-9406.2·AC-9407.2 끝낼 때 지킨 학습(learnUsed)', { timeout: 60_000 }, () => {
  it('AC-9407.2: 학습 줄은 그대로 두고 다른 줄만 고쳐 저장하면 잇달아 고침이 없고, 그 메모를 [복사(완료)]로 끝내면 그 학습을 지킨 학습으로 보낸다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await viewOf(made)
    const text = `${LEARNED_TEXT}\n◈경과 관찰(가상)`
    await edit(made, M41, text)
    expect(postsOf(made, 'learnAuto').map((m) => m.misses)).toEqual([[]])
    expect(postsOf(made, 'learnUsed')).toEqual([])
    await copied(made, M41, text)
    expect(postsOf(made, 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [R.id] }])
  })

  it('AC-9406.2: 학습 줄을 학습 문장과 다르게 고친 메모를 끝내면 지킨 학습이 없다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await viewOf(made)
    await edit(made, M41, '◈Rt MBB L4,5 시행')
    made.posts.length = 0
    await copied(made, M41, '◈Rt MBB L4,5 시행')
    expect(postsOf(made, 'learnUsed')).toEqual([])
  })
})

describe('AC-9405.2·AC-9406.4 덧씌우기에 줄 정보와 오늘', { timeout: 60_000 }, () => {
  /** m41(차트 900010)에 무릎 IA(KK090)를 더한다: 처방 LA358·KK090, 부위 허리·무릎 */
  const TWO_LINES = monthWith((raw) => {
    const base = raw.s83.find((row) => row['내원번호'] === M41)!
    raw.s83.push({ ...base, 증상: 'Rt knee IA' })
    const s47 = raw.s47 as Record<string, string>[]
    s47.push({ 처방코드: 'KK090', 처방명칭: 'KK090', 차트번호: '900010', 처방일자: '20261012', 급여구분: '급여', 수량: '1' })
    for (const row of raw.history) if (row.v === M41) row.c = ['LA358', 'KK090']
    const counts = raw.counts as Record<string, number>
    counts.s83 = raw.s83.length
    counts.s47 = s47.length
  })

  it('AC-9405.2: 줄 조건 학습은 그 줄의 처방 코드·부위로 본다(같은 진료에 KK090·무릎이 있어도 MBB 줄에는 KK090 조건 학습을 쓰지 않는다)', async () => {
    const onMbb = rule({ when: LINE_WHEN })
    const onKnee = rule({ id: 'l0000a002', to: '{좌우} MBB {레벨} 무릎 조건(가상)', when: { codes: ['KK090'], regions: ['knee'], chartWords: [], withCodes: [], doctors: [], line: true } })
    const right = rowOf(await viewOf(await ready({ settings: withLearned([onMbb]), month: TWO_LINES })), M41)
    expect(right.text.split('\n')[0]).toBe(LEARNED_TEXT)
    const wrong = rowOf(await viewOf(await ready({ settings: withLearned([onKnee]), month: TWO_LINES })), M41)
    expect(wrong.text.split('\n')[0]).toBe('◈Rt MBB L4,5')
    expect(wrong).not.toHaveProperty('learned')
  })

  it('AC-9405.1: 처방 LA358·KK090, 부위 허리·무릎인 진료에서 MBB 줄을 고치면 조건은 그 줄의 LA358 + 허리뿐이다', async () => {
    const made = await ready({ month: TWO_LINES })
    const engine = rowOf(await viewOf(made), M41).text
    await edit(made, M41, engine.replace('◈Rt MBB L4,5', LEARNED_TEXT))
    expect(postsOf(made, 'learnAuto').map((m) => m.seen)).toEqual([[MBB_SEEN]])
  })

  it('AC-9406.4: 마지막 쓴 날(없으면 만든 날)이 오늘보다 90일 넘게 전인 학습은 메모에 쓰지 않는다', async () => {
    const old = rule({ made: '2026-08-01' })
    expect(rowOf(await viewOf(await ready({ settings: withLearned([old]), today: '2026-10-30' })), M41).text).toBe(LEARNED_TEXT)
    expect(rowOf(await viewOf(await ready({ settings: withLearned([old]), today: '2026-11-29' })), M41).text).toBe('◈Rt MBB L4,5')
    expect(rowOf(await viewOf(await ready({ settings: withLearned([{ ...old, used: '2026-11-20' }]), today: '2026-11-29' })), M41).text).toBe(LEARNED_TEXT)
  })
})

describe('AC-9409.1 learnRules: 학습·후보만 바뀌면 다시 점검하지 않고 다음 메모부터 쓴다', { timeout: 60_000 }, () => {
  const rules = (made: Made, learned: LearnRule[]) => made.jobs.fromScreen({ type: 'learnRules', learned, learnWait: [] } satisfies PrecheckFromScreen)

  it('AC-9409.1: 새 학습 목록을 받으면 다음 메모 보기부터 학습을 쓰고, 점검 답(check)은 다시 보내지 않는다', async () => {
    const made = await ready()
    expect(rowOf(await viewOf(made), M41).text).toBe('◈Rt MBB L4,5')
    made.posts.length = 0
    await rules(made, [R])
    expect(postsOf(made, 'check')).toEqual([])
    const view = await viewOf(made)
    expect(rowOf(view, M41).text).toBe(LEARNED_TEXT)
    expect(rowOf(view, M41).learned).toEqual([{ id: R.id, name: R.name, left: 3 }])
    await rules(made, [])
    expect(rowOf(await viewOf(made), M41).text).toBe('◈Rt MBB L4,5')
  })

  it('AC-9409.1: 완료한 진료는 그대로이고, 모양이 틀린 목록은 버린다', async () => {
    const made = await ready({ store: { done: { [M73]: true } } })
    await rules(made, [R])
    const view = await viewOf(made)
    expect(rowOf(view, M73).text).toBe('◈Rt MBB L4,5')
    expect(rowOf(view, M41).text).toBe(LEARNED_TEXT)
    await made.jobs.fromScreen({ type: 'learnRules', learned: [{ ...R, kind: 'nope' }], learnWait: [] } as unknown as PrecheckFromScreen)
    expect(rowOf(await viewOf(made), M41).text).toBe(LEARNED_TEXT)
  })

  it('AC-9409.1: 점검 전(병원 문구 없음)이면 아무것도 하지 않는다', async () => {
    const posts: PrecheckToScreen[] = []
    const jobs = createPrecheckJobs({ post: (m) => posts.push(m), loadTables })
    await jobs.fromScreen({ type: 'learnRules', learned: [R], learnWait: [] } satisfies PrecheckFromScreen)
    expect(posts).toEqual([])
  })
})

describe('AC-9305.1 firstLearn: 처음 학습 종류', { timeout: 60_000 }, () => {
  const firstOf = async (made: Made) => {
    made.posts.length = 0
    await made.jobs.fromScreen({ type: 'firstLearn' } satisfies PrecheckFromScreen)
    const answers = postsOf(made, 'firstLearn')
    expect(answers).toHaveLength(1)
    return answers[0]
  }

  it('AC-9305.1: 메모가 필요한 진료를 시술 코드 묶음 + 부위로 묶어 진료 수 많은 차례로 주고, 종류마다 이름·수·예시 진료(차트 줄·처방·지금 메모)가 있다', async () => {
    const made = await ready()
    const view = await viewOf(made)
    const answer = await firstOf(made)
    expect(answer.total).toBe(view.table.filter((row) => row.hasMemo).length)
    const counts = answer.kinds.map((kind) => kind.count)
    expect(counts).toEqual([...counts].sort((a, b) => b - a))
    expect(answer.kinds.reduce((sum, kind) => sum + kind.count, 0)).toBeLessThanOrEqual(answer.total)
    for (const kind of answer.kinds) {
      expect(kind.key.length).toBeLessThanOrEqual(120)
      expect(kind.key).toMatch(/^[^|]*\|[a-z,]*$/)
    }
    expect(answer.kinds[0]).toEqual({
      key: 'LA358|lumbar',
      name: 'MBB · 허리',
      count: expect.any(Number),
      done: false,
      example: { visitKey: M41, chart: ['요추 통증', '우측 MBB L4,5'], rx: [{ code: 'LA358', name: 'LA358', qty: 1 }], memo: '◈Rt MBB L4,5' },
      bit: { shapes: [], other: 0, none: expect.any(Number), ours: 0 },
    })
    expect(answer.kinds[0].count).toBeGreaterThanOrEqual(7)
    const both = answer.kinds.find((kind) => kind.key === 'LA272+LA358|lumbar')
    expect(both?.name).toBe('MBB + SNB · 허리')
  })

  it('AC-9305.3: 병원 문구의 learnKinds에 있는 종류는 done이고, 예시는 완료하지 않은 진료가 먼저다', async () => {
    const made = await ready({ settings: withLearned([], ['LA358|lumbar']), store: { done: { [M41]: true } } })
    await viewOf(made)
    const kind = (await firstOf(made)).kinds.find((row) => row.key === 'LA358|lumbar')!
    expect(kind.done).toBe(true)
    expect(kind.example.visitKey).not.toBe(M41)
  })

  it('AC-9305.4: 점검 전(불러온 진료 없음)이면 total 0·종류 없음이다', async () => {
    const posts: PrecheckToScreen[] = []
    const jobs = createPrecheckJobs({ post: (m) => posts.push(m), loadTables })
    await jobs.fromScreen({ type: 'firstLearn' } satisfies PrecheckFromScreen)
    expect(posts).toEqual([{ type: 'firstLearn', total: 0, kinds: [] }])
  })
})

// ── first-learn-bit: 종류마다 비트 메모 모양(REQ-9921). 메모 글·진료 열쇠는 지어낸 값이다 ─────────────

/** 허리 MBB 진료 하나(종류 열쇠 LA358|lumbar). firstLearnKinds가 보는 칸만 채운다 */
const MBB_VISIT = { lines: ['요추 통증'], rx: [{ code: 'LA358', name: 'LA358', qty: 1 }], memos: [{ rg: 'lumbar' }] } as unknown as MemoVisit
const BIT_SETUP = learnSetup(PHRASES)
/** 메모가 필요한 진료 줄: 기본은 비교 다름 + 직원 메모(inBit) */
const bitRow = (key: string, inBit: string | undefined, patch: Partial<VisitMemo> = {}): VisitMemo => ({
  key,
  date: '2026-10-12',
  text: '◈Rt MBB L4,5',
  hasMemo: true,
  unfinished: true,
  compare: inBit === undefined ? '비트에 없음' : '다름',
  ...(inBit === undefined ? {} : { inBit }),
  ...patch,
})
/** 한 종류(허리 MBB)만 나오는 firstLearnKinds */
const kindOf = (rows: VisitMemo[], finished: string[] = []) => {
  const { kinds } = firstLearnKinds(rows, new Map(rows.map((row) => [row.key, MBB_VISIT])), BIT_SETUP, new Set(finished))
  expect(kinds).toHaveLength(1)
  return kinds[0]
}
const bitSum = (bit: { shapes: { count: number }[]; other: number; none: number; ours: number }) => bit.shapes.reduce((sum, shape) => sum + shape.count, 0) + bit.other + bit.none + bit.ours

describe('AC-9921.1 비트 메모 가르기: 이 앱이 넣은 메모·비트 메모 없음·직원 메모', () => {
  it('AC-9921.1: 비교 같음 + 입력 기록 done이거나 완료한 진료는 ours, inBit 없음·빈칸뿐은 none, 나머지(같음인 직원 글·다름 + done 포함)는 직원 메모다', () => {
    const kind = kindOf(
      [
        bitRow('a1', '◈Rt MBB L4,5', { compare: '같음', lastJournal: 'done' }),
        bitRow('a2', '◈Rt MBB L4,5', { compare: '같음' }),
        bitRow('a3', undefined),
        bitRow('a4', undefined, { compare: '조회 못함' }),
        bitRow('a5', '  \n \r\n'),
        bitRow('a6', '◈Lt MBB L3,4 직원 확인', { compare: '같음', lastJournal: 'writing', text: '◈Lt MBB L3,4 직원 확인' }),
        bitRow('a7', '◈Rt MBB L5,S1 직원 확인', { lastJournal: 'done' }),
      ],
      ['a2'],
    )
    expect(kind.bit).toEqual({ shapes: [{ visitKey: 'a6', text: '◈Lt MBB L3,4 직원 확인', count: 2, here: false, same: true }], other: 0, none: 3, ours: 2 })
  })
})

describe('AC-9921.2 모양 열쇠: 줄마다 학습 틀(좌우·레벨·부위만 칸)', () => {
  it('AC-9921.2: 좌우·레벨만 다르고 앞뒤 빈칸·빈 줄·\\r만 다른 메모는 한 모양이다', () => {
    const kind = kindOf([
      bitRow('b1', '◈Rt MBB L4,5\n◈시술 후 안정'),
      bitRow('b2', '  ◈Lt MBB L3,4  \r\n\r\n◈시술 후 안정\n'),
      bitRow('b3', '◈Both MBB L5,S1\n   \n◈시술 후 안정'),
    ])
    expect(kind.bit?.shapes).toHaveLength(1)
    expect(kind.bit?.shapes[0]).toMatchObject({ visitKey: 'b1', count: 3 })
  })

  it('AC-9921.2: 약 양만 다른 메모는 다른 모양이다(약 양은 칸이 아니다)', () => {
    const kind = kindOf([bitRow('c1', '◈Rt MBB L4,5 리도카인 1앰플'), bitRow('c2', '◈Rt MBB L4,5 리도카인 2앰플'), bitRow('c3', '◈Lt MBB L3,4 리도카인 1앰플')])
    expect(kind.bit?.shapes.map((shape) => [shape.visitKey, shape.count])).toEqual([
      ['c1', 2],
      ['c2', 1],
    ])
  })

  it('AC-9921.2: 줄 차례가 다르면 다른 모양이다(줄바꿈으로 이은 글)', () => {
    const kind = kindOf([bitRow('d1', '◈Rt MBB L4,5\n◈시술 후 안정'), bitRow('d2', '◈시술 후 안정\n◈Rt MBB L4,5')])
    expect(kind.bit?.shapes.map((shape) => shape.count)).toEqual([1, 1])
  })
})

describe('AC-9921.3 모양 차례: 진료 수 → 예시 진료 → 가장 늦은 진료일 → 열쇠', () => {
  it('AC-9921.3: 진료 수 많은 차례로 3개까지 shapes이고 나머지 모양의 진료 수 합이 other다', () => {
    const rows = [
      bitRow('e0', undefined),
      ...['e1', 'e2', 'e3'].map((key) => bitRow(key, '◈Rt MBB L4,5 마')),
      ...['e4', 'e5'].map((key) => bitRow(key, '◈Lt MBB L3,4 라')),
      bitRow('e6', '◈Rt MBB L4,5 가'),
      bitRow('e7', '◈Rt MBB L4,5 나'),
      bitRow('e8', '◈Rt MBB L4,5 다'),
    ]
    const kind = kindOf(rows)
    expect(kind.bit?.shapes.map((shape) => [shape.visitKey, shape.count])).toEqual([
      ['e1', 3],
      ['e4', 2],
      ['e6', 1],
    ])
    expect(kind.bit?.other).toBe(2)
    expect(kind.bit?.none).toBe(1)
  })

  it('AC-9921.3: 진료 수가 같으면 예시 진료가 든 모양이 먼저다(더 늦은 날·앞 열쇠보다)', () => {
    const kind = kindOf([
      bitRow('f1', '◈Rt MBB L4,5 나', { date: '2026-10-01' }),
      bitRow('f2', '◈Lt MBB L3,4 나', { date: '2026-10-01' }),
      bitRow('f3', '◈Rt MBB L4,5 가', { date: '2026-10-20' }),
      bitRow('f4', '◈Rt MBB L4,5 가', { date: '2026-10-20' }),
    ])
    expect(kind.example.visitKey).toBe('f1')
    expect(kind.bit?.shapes.map((shape) => [shape.visitKey, shape.here])).toEqual([
      ['f1', true],
      ['f3', false],
    ])
  })

  it('AC-9921.3: 그다음은 모양 안 가장 늦은 진료일이 늦은 모양 먼저, 같으면 열쇠 글자 차례다', () => {
    const kind = kindOf([
      bitRow('g0', undefined),
      bitRow('g1', '◈Rt MBB L4,5 나', { date: '2026-10-01' }),
      bitRow('g2', '◈Rt MBB L4,5 나', { date: '2026-10-30' }),
      bitRow('g3', '◈Rt MBB L4,5 가', { date: '2026-10-15' }),
      bitRow('g4', '◈Rt MBB L4,5 가', { date: '2026-10-20' }),
      bitRow('g5', '◈Rt MBB L4,5 라', { date: '2026-10-09' }),
      bitRow('g6', '◈Rt MBB L4,5 다', { date: '2026-10-09' }),
    ])
    expect(kind.bit?.shapes.map((shape) => shape.visitKey)).toEqual(['g2', 'g4', 'g6'])
    expect(kind.bit?.other).toBe(1)
  })
})

describe('AC-9921.4 보일 진료: 예시 진료 아니면 가장 늦은 진료', () => {
  it('AC-9921.4: 예시 진료가 그 모양이면 예시 진료이고 text는 그 inBit 그대로, here 참, same은 그 진료 비교', () => {
    const kind = kindOf([bitRow('h1', '  ◈Rt MBB L4,5\n\n', { date: '2026-10-01' }), bitRow('h2', '◈Lt MBB L3,4', { date: '2026-10-30', compare: '같음' })])
    expect(kind.bit?.shapes).toEqual([{ visitKey: 'h1', text: '  ◈Rt MBB L4,5\n\n', count: 2, here: true, same: false }])
  })

  it('AC-9921.4: 예시 진료는 완료하지 않은 진료가 먼저라 완료한 첫 줄은 예시가 아니다', () => {
    const kind = kindOf([bitRow('i1', '◈Rt MBB L4,5', { date: '2026-10-30' }), bitRow('i2', '◈Lt MBB L3,4', { date: '2026-10-01' })], ['i1'])
    expect(kind.example.visitKey).toBe('i2')
    expect(kind.bit?.shapes).toEqual([{ visitKey: 'i2', text: '◈Lt MBB L3,4', count: 2, here: true, same: false }])
  })

  it('AC-9921.4: 예시 진료가 그 모양이 아니면 진료일이 가장 늦은 진료(같으면 진료 열쇠 차례)이고 here 거짓', () => {
    const kind = kindOf([
      bitRow('j0', undefined),
      bitRow('j3', '◈Rt MBB L4,5', { date: '2026-10-20' }),
      bitRow('j1', '◈Lt MBB L4,5', { date: '2026-10-20', compare: '같음', text: '◈Lt MBB L4,5' }),
      bitRow('j2', '◈Both MBB L3,4', { date: '2026-10-05' }),
    ])
    expect(kind.example.visitKey).toBe('j0')
    expect(kind.bit?.shapes).toEqual([{ visitKey: 'j1', text: '◈Lt MBB L4,5', count: 3, here: false, same: true }])
  })
})

describe('AC-9921.5 종류의 bit: 합 = 진료 수, 다른 칸은 그대로', { timeout: 60_000 }, () => {
  it('AC-9921.5: 모양 진료 수 합 + other + none + ours = 그 종류 진료 수', () => {
    const rows = [
      bitRow('k1', '◈Rt MBB L4,5', { compare: '같음', lastJournal: 'done' }),
      bitRow('k2', undefined),
      ...['가', '나', '다', '라', '마'].flatMap((word, index) => Array.from({ length: index + 1 }, (_, n) => bitRow(`k${word}${n}`, `◈Rt MBB L4,5 ${word}`))),
    ]
    const kind = kindOf(rows)
    expect(kind.count).toBe(rows.length)
    expect(kind.bit?.shapes.map((shape) => shape.count)).toEqual([5, 4, 3])
    expect(kind.bit).toMatchObject({ other: 3, none: 1, ours: 1 })
    expect(bitSum(kind.bit!)).toBe(kind.count)
  })

  it('AC-9921.5: Worker 답의 종류마다 bit이 있고 합이 진료 수이며, 열쇠·이름·진료 수·예시·차례는 비트 메모가 없을 때와 같다', async () => {
    const chartOf = (key: string) => (JSON.parse(MEMO_MONTH) as { s83: Record<string, string>[] }).s83.find((row) => row['내원번호'] === key)!['차트번호']
    const bitMemo = (key: string, m: string): MemoRowRaw => ({ v: key, p: chartOf(key), d: DAY.from, m })
    const store = { journal: { [M41]: 'done' } }
    const ask = async (made: Made) => {
      await viewOf(made)
      made.posts.length = 0
      await made.jobs.fromScreen({ type: 'firstLearn' } satisfies PrecheckFromScreen)
      const answers = postsOf(made, 'firstLearn')
      expect(answers).toHaveLength(1)
      return answers[0]
    }
    const plain = await ask(await ready({ store }))
    const answer = await ask(await ready({ store, memos: [bitMemo(M41, '◈Rt MBB L4,5'), bitMemo(M72, '◈Rt MBB L3,4 직원 확인'), bitMemo(M73, '◈Lt MBB L5,S1 직원 확인')] }))
    const withoutBit = (kinds: typeof answer.kinds) => kinds.map(({ key, name, count, done, example }) => ({ key, name, count, done, example }))
    expect(withoutBit(answer.kinds)).toEqual(withoutBit(plain.kinds))
    for (const kind of answer.kinds) expect(bitSum(kind.bit!)).toBe(kind.count)
    const mbb = answer.kinds.find((kind) => kind.key === 'LA358|lumbar')!
    expect(mbb.bit).toEqual({ shapes: [{ visitKey: M72, text: '◈Rt MBB L3,4 직원 확인', count: 2, here: false, same: false }], other: 0, none: mbb.count - 3, ours: 1 })
  })
})

describe('AC-9307.1·AC-9309.1 빈칸 수와 하루 두 번', { timeout: 60_000 }, () => {
  it('AC-9307.1: 메모 글의 [… 확인] 개수를 holes로 싣는다(없으면 칸이 없다)', async () => {
    const view = await viewOf(await ready())
    expect(rowOf(view, M10).holes).toBe(1)
    expect(targetOf(view, M10).holes).toBe(1)
    expect(rowOf(view, M73)).not.toHaveProperty('holes')
  })

  it('AC-9309.1: 같은 차트번호·같은 날 진료가 둘 이상이면 두 진료 모두 sameDay(그 수)를 싣는다', async () => {
    const twice = monthWith((raw) => {
      for (const row of raw.s83) if (row['내원번호'] === 'm05') row['차트번호'] = '900019'
      for (const row of raw.history) if (row.v === 'm05') row.p = '900019'
    })
    const view = await viewOf(await ready({ month: twice }))
    expect(rowOf(view, 'm04').sameDay).toBe(2)
    expect(rowOf(view, 'm05').sameDay).toBe(2)
    expect(rowOf(view, M73)).not.toHaveProperty('sameDay')
  })
})

describe('AC-9318.1·AC-9318.2 handStats: 손 간 정도', { timeout: 60_000 }, () => {
  it('AC-9318.1: need = 메모가 필요한 진료 수, learned = 학습이 쓰인 메모 수, edited = 사람이 고친 글이 있는 진료 수', async () => {
    const made = await ready({ settings: withLearned([R]) })
    const view = await viewOf(made)
    const need = view.table.filter((row) => row.hasMemo).length
    expect(need).toBeGreaterThan(0)
    expect(view.handStats).toEqual({ need, learned: 3, edited: 0 })
    await edit(made, M44, '◈MBB L4-S1 Rt 시행')
    expect((await viewOf(made)).handStats).toEqual({ need, learned: 3, edited: 1 })
  })

  it('AC-9318.2: 학습이 쓰인 메모를 고치지 않고 완료하면 learned에 남고 edited에 들지 않는다. 학습 글을 고치면 learned에서 빠지고 edited에 든다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    const before = (await viewOf(made)).handStats!
    await copied(made, M41, LEARNED_TEXT)
    expect((await viewOf(made)).handStats).toEqual(before)
    await edit(made, M73, '◈Rt MBB L4,5 시행')
    expect((await viewOf(made)).handStats).toEqual({ need: before.need, learned: before.learned - 1, edited: 1 })
  })
})

// ── claim-memo-tune TASK-5: 지난 메모로 채운 줄·빈칸 단추 재료·약 넣기·빼기(design.md 6-1·6-3·6-4) ──────────

type Raw = { s83: Record<string, string>[]; history: Record<string, unknown>[] } & Record<string, unknown>
const countsOf = (raw: Raw) => raw.counts as Record<string, number>
/** 그 진료의 주상병 한 줄(가짜 상병) */
const mainDx = (raw: Raw, visitKey: string, code: string, name: string) => {
  const chart = raw.s83.find((row) => row['내원번호'] === visitKey)!['차트번호']
  const s83d = raw.s83d as Record<string, string>[]
  s83d.push({ 내원번호: visitKey, 차트번호: chart, 상병청구코드: code, 상병명칭: name, 주상병여부: '주상병', 산정특례기호: '', 과목코드: 'OS', 진단일자: '20261012' })
  countsOf(raw).s83d = s83d.length
}
/** 그 차트의 지난 비트 메모 한 날(12개월 이력) */
const pastMemo = (raw: Raw, chart: string, date: string, codes: string[], memo: string) => {
  raw.history.push({ v: `h${raw.history.length}`, p: chart, d: date, c: codes, m: memo })
  countsOf(raw).history = raw.history.length
}
/** m06(차트 900021)을 건초내주사(KK062) 1개와 세 부위 증상으로: [부위 확인] 후보 shoulder·knee·wrist(jobs.test.ts AC-9307.2와 같은 달) */
const tsMonth = (raw: Raw) => {
  const base = raw.s83.find((row) => row['내원번호'] === 'm06')!
  raw.s83 = [...raw.s83.filter((row) => row['내원번호'] !== 'm06'), ...['Rt shoulder pain', 'Lt knee pain', 'Rt wrist pain'].map((증상) => ({ ...base, 증상 }))]
  countsOf(raw).s83 = raw.s83.length
  for (const row of raw.s47 as Record<string, string>[]) if (row['차트번호'] === '900021' && row['처방일자'] === '20261012') Object.assign(row, { 처방코드: 'KK062', 처방명칭: 'KK062', 수량: '1' })
  for (const row of raw.history) if (row.v === 'm06') row.c = ['KK062']
}
const ARA_HOLE = '◈양측 슬관절 강내 연골주사 [회차 확인]'

describe('AC-9410.5·AC-9410.6 지난 메모로 채운 줄(prevFill)', { timeout: 60_000 }, () => {
  it('AC-9410.5: 30일 안 지난 메모로 연골주사 회차를 채운 진료는 메모 보기에 prevFill {줄 글, 날짜, 채운 칸}을 싣는다. 채우지 않은 진료는 칸이 없다', async () => {
    const month = monthWith((raw) => pastMemo(raw, '900042', '2026-09-20', ['KK090', 'A49'], '◈양측 슬관절 강내 연골주사 2회차'))
    const filled = rowOf(await viewOf(await ready({ month })), 'm21')
    expect(filled.text).toBe('◈양측 슬관절 강내 연골주사 3회차')
    expect(filled.prevFill).toEqual([{ line: '◈양측 슬관절 강내 연골주사 3회차', date: '2026-09-20', fields: ['회차'] }])
    const plain = rowOf(await viewOf(await ready()), 'm21')
    expect(plain.text).toBe(ARA_HOLE)
    expect(plain).not.toHaveProperty('prevFill')
  })

  it('AC-9410.6: 지난 메모는 불러온 12개월 이력만 쓰고 도우미·서버로 아무것도 보내지 않으며, 화면에는 지난 메모 글 대신 날짜 꼬리표만 간다', async () => {
    const month = monthWith((raw) => {
      tsMonth(raw)
      pastMemo(raw, '900021', '2026-09-20', ['KK062'], '◈Lt knee 건초내주사 시행 가상지난메모')
    })
    const made = await ready({ month })
    const row = rowOf(await viewOf(made), 'm06')
    expect(row.holeChoices?.[0].hints).toContain('지난 메모(09-20)')
    expect(made.sent).toEqual([])
    expect(JSON.stringify(made.posts)).not.toContain('가상지난메모')
  })
})

describe('AC-9411.1~AC-9411.4 [부위 확인] 후보 차례와 꼬리표', { timeout: 60_000 }, () => {
  it('AC-9411.1·AC-9411.2·AC-9411.4: 주상병 부위 → 같은 코드 60일 안 지난 메모 그 시술 줄 부위 → 나머지 차례이고 꼬리표가 붙는다. 메모 글은 [부위 확인] 그대로다', async () => {
    const month = monthWith((raw) => {
      tsMonth(raw)
      // M65(건초염)가 아닌 주상병: 엔진 [부위 확인] 차례(design.md 9-1절)가 상병 부위를 읽지 않아 빈칸이 남는다
      mainDx(raw, 'm06', 'M2533', '손목 관절통(가상)')
      pastMemo(raw, '900021', '2026-09-20', ['KK062'], '◈Lt knee 건초내주사 시행')
      pastMemo(raw, '900021', '2026-10-01', ['LA358'], '◈Rt shoulder MBB(가상)')
    })
    const row = rowOf(await viewOf(await ready({ month })), 'm06')
    expect(row.text).toContain('[부위 확인]')
    expect(row.holeChoices).toEqual([{ hole: '[부위 확인]', choices: ['wrist', 'knee', 'shoulder'], hints: ['주상병', '지난 메모(09-20)', null] }])
  })

  it('AC-9411.1: 주상병·지난 메모가 없으면 지금 차례 그대로이고 꼬리표 칸이 없다', async () => {
    const row = rowOf(await viewOf(await ready({ month: monthWith(tsMonth) })), 'm06')
    expect(row.holeChoices).toEqual([{ hole: '[부위 확인]', choices: ['shoulder', 'knee', 'wrist'] }])
  })

  it('AC-9411.3: 후보가 없던 [부위 확인]은 그 처방이 받는 주상병 부위 하나(꼬리표 주상병)를 준다. 받지 않는 부위면 후보가 없다', async () => {
    const knee = rowOf(await viewOf(await ready({ month: monthWith((raw) => mainDx(raw, 'm53', 'M1706', '무릎의 원발성 관절증')) })), 'm53')
    expect(knee.text).toBe('◈IA injection of - [부위 확인]')
    expect(knee.holeChoices).toEqual([{ hole: '[부위 확인]', choices: ['knee'], hints: ['주상병'] }])
    const back = rowOf(await viewOf(await ready({ month: monthWith((raw) => mainDx(raw, 'm53', 'M5456', '요통, 요추부(가상)')) })), 'm53')
    expect(back.holeChoices).toEqual([{ hole: '[부위 확인]', choices: [] }])
  })
})

describe('AC-9412.1·AC-9412.2 [회차 확인]·[레벨 확인] 단추', { timeout: 60_000 }, () => {
  it('AC-9412.1: 60일 안 지난 메모의 연골주사 회차가 있으면 맨 앞에 다음 회차(꼬리표), 그 뒤 1~5회차. 틀이 {회차}회차라 단추 글에 회차가 붙는다', async () => {
    const month = monthWith((raw) => pastMemo(raw, '900042', '2026-08-20', ['KK090', 'A49'], '◈양측 슬관절 강내 연골주사 2회차'))
    const row = rowOf(await viewOf(await ready({ month })), 'm21')
    expect(row.text).toBe(ARA_HOLE)
    expect(row.holeChoices).toEqual([{ hole: '[회차 확인]', choices: ['3회차', '1회차', '2회차', '4회차', '5회차'], hints: ['지난 메모(08-20) 다음', null, null, null, null] }])
    expect(rowOf(await viewOf(await ready()), 'm21').holeChoices).toEqual([{ hole: '[회차 확인]', choices: ['1회차', '2회차', '3회차', '4회차', '5회차'] }])
  })

  it('AC-9412.2: [레벨 확인]은 그날 차트 줄의 레벨을 빈칸 자리 모양으로 준다(틀에 척추 글자가 있으면 숫자 쪽만)', async () => {
    const month = monthWith((raw) => {
      const base = raw.s83.find((row) => row['내원번호'] === 'm58')!
      raw.s83 = [...raw.s83.filter((row) => row['내원번호'] !== 'm58'), ...['MRI: C5-6, C6-7 HIVD', 'MBB pain Rt'].map((증상) => ({ ...base, 증상 }))]
      countsOf(raw).s83 = raw.s83.length
    })
    const withTemplate = (main: string): CheckSettings => {
      const phrases = ourClinicPhrases()
      phrases.TPL = { ...phrases.TPL, main, mainCentral: main, mainPeripheral: main }
      return { ...SETTINGS, phrases }
    }
    const loose = rowOf(await viewOf(await ready({ month, settings: withTemplate('{시술} {레벨} {좌우}') })), 'm58')
    expect(loose.text).toContain('[레벨 확인]')
    expect(loose.holeChoices).toEqual([{ hole: '[레벨 확인]', choices: ['C5-6', 'C6-7'] }])
    const tight = rowOf(await viewOf(await ready({ month, settings: withTemplate('{시술} C{레벨} {좌우}') })), 'm58')
    expect(tight.text).toContain('C[레벨 확인]')
    expect(tight.holeChoices).toEqual([{ hole: '[레벨 확인]', choices: ['5-6', '6-7'] }])
  })
})

describe('AC-9413.1~AC-9413.3 [약 확인] 넣기·빼기(drugHole)', { timeout: 60_000 }, () => {
  const K03 = 'k03'
  const K03_TEXT = '◈FNB\n◈SNB\n[약 확인: 트리암]'
  const PROCS = [
    { key: 'LA274', name: 'FNB' },
    { key: 'LA272', name: 'SNB' },
    { key: 'KK090', name: 'IA' },
  ]
  const DRAFTED = { drafts: { [K03]: `${K03_TEXT}\n◈사람이 더한 줄(가상)` } }
  const drugHole = (made: Made, use: 'include' | 'exclude', procs: string[], drug = '트리암', visitKey = K03) => made.jobs.fromScreen({ type: 'drugHole', visitKey, drug, use, procs } satisfies PrecheckFromScreen)

  it('AC-9413.1: 고치지 않은 메모의 [약 확인: 이름]은 빈칸이고 후보 칸에 약 이름과 그날 시술(코드·이름)이 있다. 사람이 고친 글이면 drug 칸이 없다', async () => {
    const view = await viewOf(await ready())
    expect(rowOf(view, K03).text).toBe(K03_TEXT)
    expect(rowOf(view, K03).holes).toBe(1)
    expect(rowOf(view, K03).holeChoices).toEqual([{ hole: '[약 확인: 트리암]', choices: [], drug: { name: '트리암', procs: PROCS } }])
    const drafted = rowOf(await viewOf(await ready({ store: DRAFTED })), K03)
    expect(drafted.holeChoices).toEqual([{ hole: '[약 확인: 트리암]', choices: [] }])
  })

  it('AC-9413.2: [FNB에 넣기]는 이 메모만 그 약을 FNB 줄 약 자리에 넣어 다시 만든 글로 저장하고(빈칸 단추와 같은 길) 약 앞으로도 물음 재료를 보낸다', async () => {
    const made = await ready()
    await viewOf(made)
    await drugHole(made, 'include', ['LA274'])
    expect(postsOf(made, 'drugHole')).toEqual([{ type: 'drugHole', visitKey: K03, ok: true, ask: { drug: '트리암', use: 'include', procs: [PROCS[0]] } }])
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toHaveLength(1)
    expect(postsOf(made, 'learnAuto')).toEqual([])
    const view = await viewOf(made)
    expect(rowOf(view, K03).text).toBe('◈FNB(트리암)\n◈SNB')
    expect(rowOf(view, K03)).not.toHaveProperty('holes')
    // 다른 진료의 약 규칙은 바뀌지 않는다
    expect(rowOf(view, 'm22').text).toBe('◈IA injection of - shoulder(triam)')
  })

  it('AC-9413.3: [빼기]는 이 메모만 그날 모든 시술에서 그 약을 빼고 다시 만든 글로 저장하고 물음 재료(빼기, 모든 시술)를 보낸다', async () => {
    const made = await ready()
    await viewOf(made)
    await drugHole(made, 'exclude', [])
    expect(postsOf(made, 'drugHole')).toEqual([{ type: 'drugHole', visitKey: K03, ok: true, ask: { drug: '트리암', use: 'exclude', procs: PROCS } }])
    expect(rowOf(await viewOf(made), K03).text).toBe('◈FNB\n◈SNB')
  })

  it('AC-9413.1: 사람이 고친 글·없는 진료·그 글에 없는 약·시술이 여럿인데 고른 시술이 없는 넣기는 ok 거짓이고 저장하지 않는다', async () => {
    const drafted = await ready({ store: DRAFTED })
    await viewOf(drafted)
    await drugHole(drafted, 'include', ['LA274'])
    expect(postsOf(drafted, 'drugHole')).toEqual([{ type: 'drugHole', visitKey: K03, ok: false }])
    const made = await ready()
    await viewOf(made)
    await drugHole(made, 'include', ['LA274'], '트리암', 'no-such-visit')
    await drugHole(made, 'include', ['LA274'], '덱사')
    await drugHole(made, 'include', [])
    expect(postsOf(made, 'drugHole').map((m) => m.ok)).toEqual([false, false, false])
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toEqual([])
    expect(rowOf(await viewOf(made), K03).text).toBe(K03_TEXT)
  })
})

// ── claim-memo-tune TASK-10: 저절로 학습 켜기·끄기·되돌림·끝낼 때 반대 증거(design.md 11-3·11-4) ──────────

/** 병원 문구에 저절로 학습 칸(memoRules.autoLearn)을 둔 설정. undefined면 칸이 없다 */
const withAuto = (autoLearn: boolean | undefined, patch: Partial<Phrases> = {}): CheckSettings => ({
  ...SETTINGS,
  phrases: { ...ourClinicPhrases(), ...(autoLearn === undefined ? {} : { memoRules: { autoLearn } }), ...patch } as Phrases,
})
/** 허리 MBB 줄을 바꾸는 후보(지어낸 문장): m41·m73의 엔진 줄 `◈Rt MBB L4,5`와 맞는다 */
const W: LearnWait = { id: 'w0000b001', name: 'LA358 · 허리', kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행(가상)', after: '', when: LINE_WHEN, made: '2026-11-20' }
/** 무릎 IA 조건의 같은 줄 틀 후보: 허리 MBB 줄에는 조건이 맞지 않는다 */
const W_KNEE: LearnWait = { ...W, id: 'w0000b003', name: 'KK090 · 무릎', when: { codes: ['KK090'], regions: ['knee'], chartWords: [], withCodes: [], doctors: [], line: true } }
/** 끔에서 비우는 칸과 나머지 칸의 빈 값(learnAuto 기대의 바탕) */
const OFF_EMPTY = { now: false, seen: [], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 0, lines: [] }
const autosOf = (made: Made) => postsOf(made, 'learnAuto')
const learnRules = (made: Made, patch: { autoLearn?: unknown } = {}) => made.jobs.fromScreen({ type: 'learnRules', learned: [], learnWait: [], ...patch } as PrecheckFromScreen)
const PHONE_LINE = `◈보호자 ${['010', '1234', '5678'].join('-')}`

describe('AC-9415.1 memoRules.autoLearn 칸이 없으면 켬', { timeout: 60_000 }, () => {
  it('AC-9415.1: learnSetup.autoLearn은 칸이 없거나 true면 참이고 false일 때만 거짓이다', () => {
    expect(learnSetup(ourClinicPhrases()).autoLearn).toBe(true)
    expect(learnSetup({ ...ourClinicPhrases(), memoRules: { autoLearn: true } }).autoLearn).toBe(true)
    expect(learnSetup({ ...ourClinicPhrases(), memoRules: { iaSide: true } }).autoLearn).toBe(true)
    expect(learnSetup({ ...ourClinicPhrases(), memoRules: { autoLearn: false } }).autoLearn).toBe(false)
  })

  it('AC-9415.1: 칸이 없는 병원과 true인 병원은 고친 글의 learnAuto가 같다(후보 재료 seen, autoOff 칸 없음)', async () => {
    for (const settings of [SETTINGS, withAuto(true)]) {
      const made = await ready({ settings })
      await viewOf(made)
      await edit(made, M73, LEARNED_TEXT)
      expect(autosOf(made)).toEqual([{ type: 'learnAuto', visitKey: M73, ...OFF_EMPTY, seen: [MBB_SEEN], lines: [{ kind: 'replace', old: '◈Rt MBB L4,5', new: LEARNED_TEXT }] }])
    }
  })
})

describe('AC-9415.4·AC-9415.7 끔: 후보 재료 없이 autoOff', { timeout: 60_000 }, () => {
  it('AC-9415.4: 끔이면 학습할 수 있는 줄이 있어도 seen·lines·sameVisit이 비고 valueOnly·personal은 0, autoOff 참이다. 고친 글은 그대로 저장한다', async () => {
    const made = await ready({ settings: withAuto(false) })
    await viewOf(made)
    const text = `${LEARNED_TEXT}\n${PHONE_LINE}`
    await edit(made, M73, text)
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toHaveLength(1)
    expect(autosOf(made)).toEqual([{ type: 'learnAuto', visitKey: M73, ...OFF_EMPTY, autoOff: true }])
    expect(rowOf(await viewOf(made), M73).text).toBe(text)
  })

  it('AC-9415.4: 끔에서 고친 진료는 같은 진료 기록에 남지 않는다: 켠 뒤 그 진료가 같은 고침을 저장해도 sameVisit이 비어 있다', async () => {
    const made = await ready({ settings: withAuto(false) })
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    await learnRules(made)
    await edit(made, M73, '◈Rt MBB L4,5')
    await edit(made, M73, LEARNED_TEXT)
    expect(autosOf(made).map((m) => [m.seen, m.sameVisit, m.autoOff])).toEqual([
      [[], [], true],
      [[MBB_SEEN], [], undefined],
    ])
  })

  it('AC-9415.7: 끔에서 학습할 수 있는 줄이 없는 고침(값만·빈칸 채움·앞뒤 빈칸·개인정보만)은 learnAuto가 없다', async () => {
    const made = await ready({ settings: withAuto(false) })
    await viewOf(made)
    await edit(made, M73, '◈Lt MBB L4,5')
    await edit(made, M10, '◈ICNB Rt 3 level')
    await edit(made, M41, '  ◈Rt MBB L4,5  ')
    await edit(made, M44, `◈MBB L4-S1 Rt\n${PHONE_LINE}`)
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toHaveLength(4)
    expect(autosOf(made)).toEqual([])
  })
})

describe('AC-9415.5·AC-9415.6 끔에서도 잇달아 고침·모양 물음·처음 학습은 켬과 같다', { timeout: 60_000 }, () => {
  it('AC-9415.5: 끔에서 학습이 쓴 줄을 고치면 misses는 켬과 같고, 고친 줄은 후보 재료 대신 autoOff다', async () => {
    const made = await ready({ settings: withAuto(false, { learned: [R] }) })
    expect(rowOf(await viewOf(made), M41).text).toBe(LEARNED_TEXT)
    await edit(made, M41, '◈Rt MBB L4,5 시행')
    expect(autosOf(made)).toEqual([{ type: 'learnAuto', visitKey: M41, ...OFF_EMPTY, misses: [R.id], autoOff: true }])
  })

  it('AC-9415.5: 끔에서 모양 고침(좌우 표기)은 켬과 같은 style 물음을 보낸다', async () => {
    const sent: ReturnType<typeof autosOf>[] = []
    for (const settings of [SETTINGS, withAuto(false)]) {
      const made = await ready({ settings })
      await viewOf(made)
      await edit(made, M73, '◈우측 MBB L4,5')
      sent.push(autosOf(made))
    }
    expect(sent[0]).toHaveLength(1)
    expect(sent[0][0].style).toHaveLength(1)
    expect(sent[1]).toEqual(sent[0])
  })

  it('AC-9415.6: 처음 학습 [고치기](via first)는 끔과 상관없이 now 참·seen 그대로이고 autoOff가 없다', async () => {
    const made = await ready({ settings: withAuto(false) })
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT, 'first')
    expect(autosOf(made)).toEqual([{ type: 'learnAuto', visitKey: M73, ...OFF_EMPTY, now: true, seen: [MBB_SEEN], lines: [{ kind: 'replace', old: '◈Rt MBB L4,5', new: LEARNED_TEXT }] }])
  })
})

describe('AC-9415.3 learnRules의 autoLearn', { timeout: 60_000 }, () => {
  it('AC-9415.3: autoLearn 거짓을 실은 learnRules는 다시 점검하지 않고 다음 고침부터 끔이고, 칸 없이 오면 켬, true면 켬이다', async () => {
    const made = await ready()
    await viewOf(made)
    made.posts.length = 0
    await learnRules(made, { autoLearn: false })
    expect(postsOf(made, 'check')).toEqual([])
    await edit(made, M73, LEARNED_TEXT)
    await learnRules(made)
    await edit(made, M41, LEARNED_TEXT)
    await learnRules(made, { autoLearn: false })
    await learnRules(made, { autoLearn: true })
    await edit(made, M72, '◈Both MBB L4,5,S1 시행 (C-arm guide 하에)')
    expect(autosOf(made).map((m) => [m.visitKey, m.seen?.length, m.autoOff])).toEqual([
      [M73, 0, true],
      [M41, 1, undefined],
      [M72, 1, undefined],
    ])
  })

  it('AC-9415.3: 병원 문구가 끔이어도 칸 없는 learnRules는 켬이다(칸 없음 = 지움). 틀린 값을 실은 learnRules는 버린다', async () => {
    const made = await ready({ settings: withAuto(false) })
    await viewOf(made)
    await learnRules(made, { autoLearn: 'no' })
    await edit(made, M73, LEARNED_TEXT)
    await learnRules(made)
    await edit(made, M41, LEARNED_TEXT)
    expect(autosOf(made).map((m) => [m.visitKey, m.seen?.length, m.autoOff])).toEqual([
      [M73, 0, true],
      [M41, 1, undefined],
    ])
  })
})

describe('AC-9416.3 되돌림: learnAuto reverted', { timeout: 60_000 }, () => {
  it('AC-9416.3: 학습이 쓴 줄을 엔진 줄로 되돌려 저장하면 reverted에 그 학습을 싣는다(켬·끔 모두)', async () => {
    for (const settings of [withLearned([R]), withAuto(false, { learned: [R] })]) {
      const made = await ready({ settings })
      expect(rowOf(await viewOf(made), M41).text).toBe(LEARNED_TEXT)
      await edit(made, M41, '◈Rt MBB L4,5')
      expect(autosOf(made)).toEqual([{ type: 'learnAuto', visitKey: M41, ...OFF_EMPTY, misses: [R.id], reverted: [R.id] }])
    }
  })

  it('AC-9416.3: 학습 줄을 엔진 줄과 다르게 고치거나 다른 줄만 고친 것은 되돌림이 아니라 reverted 칸이 없다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await viewOf(made)
    await edit(made, M41, '◈Rt MBB L4,5 시행')
    await edit(made, M73, `${LEARNED_TEXT}\n◈경과 관찰(가상)`)
    expect(autosOf(made)).toHaveLength(2)
    for (const m of autosOf(made)) expect(m).not.toHaveProperty('reverted')
  })

  it('AC-9416.3: 줄 더함 학습이 더한 줄을 지우거나 줄 뺌 학습이 뺀 엔진 줄을 다시 쓰면 되돌림이다', async () => {
    const add = rule({ id: 'l0000a003', kind: 'add', from: '', to: '◈경과 관찰(가상)', after: '{좌우} MBB {레벨}' })
    const added = await ready({ settings: withLearned([add]) })
    expect(rowOf(await viewOf(added), M41).text).toBe('◈Rt MBB L4,5\n◈경과 관찰(가상)')
    await edit(added, M41, '◈Rt MBB L4,5')
    expect(autosOf(added).map((m) => m.reverted)).toEqual([[add.id]])
    const remove = rule({ id: 'l0000a004', kind: 'remove', to: '' })
    const removed = await ready({ settings: withLearned([remove]) })
    expect(rowOf(await viewOf(removed), M41).text).toBe('')
    await edit(removed, M41, '◈Rt MBB L4,5')
    expect(autosOf(removed).map((m) => m.reverted)).toEqual([[remove.id]])
  })

  it('AC-9416.3: 빈칸 단추 고침(via hole)은 되돌림도 보지 않는다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await viewOf(made)
    await edit(made, M41, '◈Rt MBB L4,5', 'hole')
    expect(autosOf(made)).toEqual([])
  })
})

describe('AC-9416.1·AC-9416.2 끝낼 때 반대 증거(learnUsed dropWaits)', { timeout: 60_000 }, () => {
  it('AC-9416.1: 켬에서 후보의 줄 틀·조건과 맞는 엔진 줄을 그대로 둔 채 [복사(완료)]하면 쓰인 학습이 없어도 learnUsed에 dropWaits를 싣는다', async () => {
    const made = await ready({ settings: withAuto(undefined, { learnWait: [W] }) })
    expect(rowOf(await viewOf(made), M41).text).toBe('◈Rt MBB L4,5')
    await copied(made, M41, '◈Rt MBB L4,5')
    expect(postsOf(made, 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [], dropWaits: [W.id] }])
  })

  it('AC-9416.1: 줄은 앞뒤 빈칸을 빼고 견준다(앞뒤 빈칸만 다르게 고친 줄도 그대로 둔 것이다)', async () => {
    const made = await ready({ settings: withAuto(true, { learnWait: [W] }) })
    await viewOf(made)
    await edit(made, M41, '  ◈Rt MBB L4,5  ')
    await copied(made, M41, '  ◈Rt MBB L4,5  ')
    expect(postsOf(made, 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [], dropWaits: [W.id] }])
  })

  it('AC-9416.1·AC-9407.1: 비트 입력이 완료로 끝난 진료들의 지킨 학습과 지울 후보를 각각 겹침 없이 모아 learnUsed 한 번으로 보낸다', async () => {
    const tail: LearnWait = { ...W, id: 'w0000b002', from: 'MBB {레벨} {좌우}', to: 'MBB {레벨} {좌우} 시행(가상)' }
    const made = await ready({ settings: withAuto(undefined, { learned: [R], learnWait: [W, tail] }) })
    await viewOf(made)
    await made.jobs.fromScreen({ type: 'buildInputBatch', run: 1, what: 'selection', selection: SELECT } satisfies PrecheckFromScreen)
    const send = made.sent.find((m) => m.cmd === 'bit.input')!
    const end = JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results: [M41, M73, M44].map((visitKey) => ({ visitKey, result: '완료', reason: '' })) })
    const id = `input${++ids}`
    await stream(made, id, end)
    made.posts.length = 0
    await made.jobs.fromPort({ type: 'sent', ticket: send.ticket, ok: true, id, count: 1 })
    expect(postsOf(made, 'inputDone')).toHaveLength(1)
    // m41·m73은 학습 R이 그 줄을 바꿔 W의 엔진 줄이 남지 않는다. m44의 엔진 줄은 tail과 맞고 그대로다
    expect(postsOf(made, 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [R.id], dropWaits: [tail.id] }])
  })

  it('AC-9416.2: 끝낸 줄이 엔진 줄과 다름·조건이 그 줄에 맞지 않음·줄 더함 후보·끔이면 지우지 않고, 지울 것도 지킨 학습도 없으면 learnUsed를 보내지 않는다', async () => {
    const changed = await ready({ settings: withAuto(undefined, { learnWait: [W] }) })
    await viewOf(changed)
    await edit(changed, M41, '◈Rt MBB L4,5 시행 다르게(가상)')
    await copied(changed, M41, '◈Rt MBB L4,5 시행 다르게(가상)')
    const addWait: LearnWait = { ...W, id: 'w0000b004', kind: 'add', from: '', to: '◈경과 관찰(가상)', after: '{좌우} MBB {레벨}' }
    const others = await ready({ settings: withAuto(undefined, { learnWait: [W_KNEE, addWait] }) })
    await viewOf(others)
    await copied(others, M41, '◈Rt MBB L4,5')
    const off = await ready({ settings: withAuto(false, { learnWait: [W] }) })
    await viewOf(off)
    await copied(off, M41, '◈Rt MBB L4,5')
    for (const made of [changed, others, off]) {
      // 복사는 완료로 받았다(날짜별 건수가 다시 갔다)
      expect(postsOf(made, 'dayCounts').length).toBeGreaterThan(0)
      expect(postsOf(made, 'learnUsed')).toEqual([])
    }
  })

  it('AC-9416.2: 줄 조건 후보는 그 줄의 줄 정보로 본다(같은 진료에 KK090·무릎이 있어도 MBB 줄은 무릎 조건 후보의 반대 증거가 아니다)', async () => {
    /** m41(차트 900010)에 무릎 IA(KK090)를 더한다: 처방 LA358·KK090, 부위 허리·무릎(AC-9405.2 시험과 같은 달) */
    const twoLines = monthWith((raw) => {
      const base = raw.s83.find((row) => row['내원번호'] === M41)!
      raw.s83.push({ ...base, 증상: 'Rt knee IA' })
      const s47 = raw.s47 as Record<string, string>[]
      s47.push({ 처방코드: 'KK090', 처방명칭: 'KK090', 차트번호: '900010', 처방일자: '20261012', 급여구분: '급여', 수량: '1' })
      for (const row of raw.history) if (row.v === M41) row.c = ['LA358', 'KK090']
      const counts = raw.counts as Record<string, number>
      counts.s83 = raw.s83.length
      counts.s47 = s47.length
    })
    const made = await ready({ settings: withAuto(undefined, { learnWait: [W_KNEE, W] }), month: twoLines })
    const text = rowOf(await viewOf(made), M41).text
    expect(text.split('\n')[0]).toBe('◈Rt MBB L4,5')
    await copied(made, M41, text)
    expect(postsOf(made, 'learnUsed')).toEqual([{ type: 'learnUsed', ids: [], dropWaits: [W.id] }])
  })
})

describe('AC-10203.3 학습 조건 코드: 느낌표 코드', () => {
  it('AC-10203.3: 처방 줄의 !아클펜도 조건 코드에 들어가고, # 든 코드는 지금처럼 빠진다', () => {
    const visit = {
      rx: [
        { code: 'LA358', name: 'LA358', qty: 1 },
        { code: '!아클펜', name: '아클펜정', qty: 1 },
        { code: 'LA#1', name: '틀린 코드', qty: 1 },
      ],
    } as unknown as Visit
    const { codes, withCodes } = visitCodes(visit, BIT_SETUP)
    expect([...codes, ...withCodes]).toContain('!아클펜')
    expect([...codes, ...withCodes]).toContain('LA358')
    expect([...codes, ...withCodes]).not.toContain('LA#1')
  })
})

// ── memo-auto TASK-5(specs/memo-auto design.md 7절): 저절로 맞추기를 켠 병원의 고친 자리 물음(ask) · 값만 고친 칸 종류(valueKinds) ──────────

describe('AC-10707.3 · AC-10707.4 memoAutoOn: 고친 자리 [앞으로도 이렇게] 재료와 값만 고친 칸 종류', { timeout: 60_000 }, () => {
  const autoOn = (made: Made, on: boolean) => made.jobs.fromScreen({ type: 'memoAutoOn', on } satisfies PrecheckFromScreen)
  const autos = (made: Made) => postsOf(made, 'learnAuto')
  const VALUE_ONLY = '◈Lt MBB L3,4'

  it('AC-10707.3: 켬을 받은 뒤 editMemo는 seen(후보) 대신 ask(지금 학습할 줄, 번호 · 날짜 없음)를 싣고 같은 진료 기록(sameVisit)은 적지 않는다', async () => {
    const made = await ready()
    await autoOn(made, true)
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    await edit(made, M73, '◈Rt MBB L4,5')
    await edit(made, M73, LEARNED_TEXT)
    const sent = autos(made)
    expect(sent[0]).toStrictEqual({
      type: 'learnAuto',
      visitKey: M73,
      now: false,
      ask: [MBB_SEEN],
      misses: [],
      style: [],
      personal: 0,
      valueOnly: 0,
      lines: [{ kind: 'replace', old: '◈Rt MBB L4,5', new: LEARNED_TEXT }],
    })
    // 되돌린 고침은 학습할 줄이 없어 보내지 않고, 같은 고침을 또 해도 후보 열쇠를 적지 않는다(후보가 없다)
    expect(sent).toHaveLength(2)
    expect(sent[1]).toStrictEqual(sent[0])
    for (const message of sent) {
      expect(message).not.toHaveProperty('seen')
      expect(message).not.toHaveProperty('sameVisit')
      for (const rule of message.ask ?? []) {
        expect(rule).not.toHaveProperty('id')
        expect(rule).not.toHaveProperty('made')
      }
    }
  })

  it('AC-10707.3: 이미 있는 학습의 잇달아 고침(misses)과 개인정보 줄 수는 지금처럼 싣는다', async () => {
    const made = await ready({ settings: withLearned([R]) })
    await autoOn(made, true)
    await viewOf(made)
    await edit(made, M41, '◈Rt MBB L4,5 시행')
    expect(autos(made)).toStrictEqual([
      { type: 'learnAuto', visitKey: M41, now: false, ask: [{ ...MBB_SEEN, to: '{좌우} MBB {레벨} 시행' }], misses: [R.id], style: [], personal: 0, valueOnly: 0, lines: [{ kind: 'replace', old: LEARNED_TEXT, new: '◈Rt MBB L4,5 시행' }] },
    ])
    const plain = await ready()
    await autoOn(plain, true)
    await viewOf(plain)
    await edit(plain, M73, `◈Rt MBB L4,5\n◈보호자 ${['010', '1234', '5678'].join('-')}`)
    expect(autos(plain)).toStrictEqual([{ type: 'learnAuto', visitKey: M73, now: false, misses: [], style: [], personal: 1, valueOnly: 0, lines: [] }])
  })

  it('AC-10707.3: 저절로 학습을 끈 병원(memoRules.autoLearn 거짓)도 켬이면 autoOff 대신 ask다(사람이 [앞으로도 이렇게]를 눌러야 학습한다)', async () => {
    const off: CheckSettings = { ...SETTINGS, phrases: { ...ourClinicPhrases(), memoRules: { autoLearn: false } } as Phrases }
    const made = await ready({ settings: off })
    await autoOn(made, true)
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    const [message] = autos(made)
    expect(message.ask).toEqual([MBB_SEEN])
    expect(message).not.toHaveProperty('autoOff')
    expect(message).not.toHaveProperty('seen')
  })

  it('AC-10707.3: 처음 학습 [고치기](via first)와 빈칸 단추(via hole)는 켬이어도 지금과 같다', async () => {
    const made = await ready()
    await autoOn(made, true)
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT, 'first')
    await edit(made, M41, LEARNED_TEXT, 'hole')
    const sent = autos(made)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ visitKey: M73, now: true, seen: [MBB_SEEN], sameVisit: [] })
    expect(sent[0]).not.toHaveProperty('ask')
  })

  it('AC-10707.3: on: false를 받았거나 받은 적이 없으면 지금과 똑같다(seen · sameVisit, ask · valueKinds 없음)', async () => {
    const messages = async (on: boolean | null) => {
      const made = await ready()
      if (on !== null) await autoOn(made, on)
      await viewOf(made)
      await edit(made, M73, LEARNED_TEXT)
      await edit(made, M41, VALUE_ONLY)
      return autos(made)
    }
    const never = await messages(null)
    expect(never).toStrictEqual([
      { type: 'learnAuto', visitKey: M73, now: false, seen: [MBB_SEEN], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 0, lines: [{ kind: 'replace', old: '◈Rt MBB L4,5', new: LEARNED_TEXT }] },
      { type: 'learnAuto', visitKey: M41, now: false, seen: [], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 1, lines: [] },
    ])
    expect(await messages(false)).toStrictEqual(never)
  })

  it('AC-10707.3: 켰다가 끄면 지금과 같고, 새 [자료 불러오기]는 켬 표시를 지운다(그 불러오기에 받은 적이 없으면 지금과 같다)', async () => {
    const made = await ready()
    await autoOn(made, true)
    await autoOn(made, false)
    await viewOf(made)
    await edit(made, M73, LEARNED_TEXT)
    expect(autos(made).map((m) => [m.visitKey, m.seen, m.ask])).toEqual([[M73, [MBB_SEEN], undefined]])
    await autoOn(made, true)
    await loadAgain(made, 2)
    await viewOf(made)
    await edit(made, M41, LEARNED_TEXT)
    expect(autos(made).map((m) => [m.visitKey, m.seen, m.ask])).toEqual([[M41, [MBB_SEEN], undefined]])
  })

  it('AC-10707.4: 값만 고친 줄은 그 줄들이 다른 칸 종류(좌우 · 부위 · 레벨 · 약)를 나온 차례로 겹침 없이 valueKinds에 싣는다', async () => {
    const made = await ready()
    await autoOn(made, true)
    await viewOf(made)
    await edit(made, M73, VALUE_ONLY)
    await edit(made, 'm03', '◈MBB C5,6 Lt\n◈ANB both\n\n◈ICNB Lt 2 level')
    expect(autos(made)).toStrictEqual([
      { type: 'learnAuto', visitKey: M73, now: false, misses: [], style: [], personal: 0, valueOnly: 1, lines: [], valueKinds: ['좌우', '레벨'] },
      { type: 'learnAuto', visitKey: 'm03', now: false, misses: [], style: [], personal: 0, valueOnly: 2, lines: [], valueKinds: ['레벨', '좌우'] },
    ])
  })

  it('AC-10707.4: 부위 값만 바꾼 줄은 부위, 그 진료 약 이름을 넣은 줄은 약이다', async () => {
    const made = await ready()
    await autoOn(made, true)
    await viewOf(made)
    await edit(made, 'm22', '◈IA injection of - knee(triam)')
    await edit(made, 'm24', '◈3rd finger 건초내주사 시행(triam, 리도카인)')
    expect(autos(made).map((m) => [m.visitKey, m.valueOnly, m.valueKinds, m.ask])).toEqual([
      ['m22', 1, ['부위'], undefined],
      ['m24', 1, ['약'], undefined],
    ])
  })
})

// ── memo-learn-value(specs/memo-learn-value): 그 환자 좌우 · 레벨 · 부위가 글자로 남는 고침은 배우지 않는다 ──────────

describe('REQ-19002 learnAuto: 그 환자 값이 글자로 남은 고침', { timeout: 60_000 }, () => {
  const autos = (made: Made) => postsOf(made, 'learnAuto')
  const SIDED = '◈Rt shoulder IA injection(triam)'

  it('AC-19002.1: 저절로 맞추기를 켠 병원은 ask 없이 값 종류(valueKinds)만 싣는다. 더한 줄은 글자로 남은 칸 종류다', async () => {
    const made = await ready()
    await made.jobs.fromScreen({ type: 'memoAutoOn', on: true } satisfies PrecheckFromScreen)
    await viewOf(made)
    await edit(made, 'm22', SIDED)
    await edit(made, M73, '◈Rt MBB L4,5\n◈Lt knee ICT 시행')
    expect(autos(made)).toStrictEqual([
      { type: 'learnAuto', visitKey: 'm22', now: false, misses: [], style: [], personal: 0, valueOnly: 1, lines: [], valueKinds: ['좌우'] },
      { type: 'learnAuto', visitKey: M73, now: false, misses: [], style: [], personal: 0, valueOnly: 1, lines: [], valueKinds: ['좌우', '부위'] },
    ])
  })

  it('AC-19002.1: 더한 줄의 칸 종류는 배우지 않은 까닭 그대로다(C arm은 부위가 아니고, 척추 글자 없는 4,5는 레벨이다)', async () => {
    const made = await ready()
    await made.jobs.fromScreen({ type: 'memoAutoOn', on: true } satisfies PrecheckFromScreen)
    await viewOf(made)
    await edit(made, M73, '◈Rt MBB L4,5\n◈Lt C arm guide하 4,5 차단')
    await edit(made, M41, '◈Rt MBB L4,5\n◈4,5 차단')
    expect(autos(made).map((m) => [m.visitKey, m.valueOnly, m.valueKinds])).toEqual([
      [M73, 1, ['좌우', '레벨']],
      [M41, 1, ['레벨']],
    ])
  })

  it('AC-19002.1 · AC-19002.2: 켜지 않은 병원은 seen이 비고 valueOnly만 는다. 다른 진료가 똑같이 고쳐도 후보가 없어 학습이 되지 않는다', async () => {
    const made = await ready()
    await viewOf(made)
    for (const key of [M73, M41]) await edit(made, key, '◈Rt MBB L4,5\n◈Lt knee ICT 시행')
    expect(autos(made)).toHaveLength(2)
    for (const message of autos(made)) expect(message).toMatchObject({ now: false, seen: [], sameVisit: [], valueOnly: 1, lines: [] })
  })

  it('AC-19002.1: 처음 학습 [고치기](via first)도 그 환자 값이 남은 줄은 바로 학습하지 않는다', async () => {
    const made = await ready()
    await viewOf(made)
    await edit(made, 'm22', SIDED, 'first')
    expect(autos(made)).toMatchObject([{ visitKey: 'm22', now: true, seen: [], valueOnly: 1 }])
  })
})

// ── learnJobs.ts: shownOrigins과 빈 줄(memo-blank-line) ──────────

describe('AC-18703.1 shownOrigins: 빈 줄은 다른 줄 찾기에 영향을 주지 않는다', () => {
  const learnOf = (origins: LineOrigin[], engine: string) => ({ engine, text: origins.map((origin) => origin.line).join('\n'), origins, used: ['l0000a001'], eligible: true }) as unknown as Parameters<typeof shownOrigins>[1]
  const learn = learnOf([{ line: '◈IA 시행', engine: '◈IA', rule: 'l0000a001' }, { line: '', engine: '', rule: null }, { line: '사유.', engine: '사유.', rule: null }], '◈SSNB\n\n◈IA\n\n사유.')

  it('AC-18703.1: 빈 줄로 시작하던 글도 다음 줄이 제 엔진 줄과 학습을 갖는다', () => {
    expect(shownOrigins('\n◈IA 시행\n\n고친 사유.', learn)).toEqual([
      { line: '', engine: '', rule: null },
      { line: '◈IA 시행', engine: '◈IA', rule: 'l0000a001' },
      { line: '', engine: '', rule: null },
      { line: '고친 사유.', engine: null, rule: null },
    ])
  })

  it('AC-18703.1: 빈 줄을 더 넣거나 빼도 줄마다 출처가 같다', () => {
    const engines = (text: string) => shownOrigins(text, learn).filter((origin) => origin.line.trim()).map((origin) => [origin.engine, origin.rule])
    const want = [['◈IA', 'l0000a001'], ['사유.', null]]
    expect(engines('◈IA 시행\n사유.')).toEqual(want)
    expect(engines('\n\n◈IA 시행\n\n\n사유.\n')).toEqual(want)
  })
})
