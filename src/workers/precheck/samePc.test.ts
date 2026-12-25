import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ourClinicPhrases, type LearnRule } from '@/lib/precheck/memo'
import type { CheckSettings, ClaimMemosJson, InputSelection, MemoScreenView, PrecheckFromScreen, PrecheckToPort, PrecheckToScreen, StoreLoadJson, StoreMonthJson } from '@/types/precheck'
import { createPrecheckJobs } from './jobs'
import { loadTables } from './tables'

// 컴퓨터 두 대가 같은 비트를 본다(specs/memo-same-pc). 완료 표시는 넣은 컴퓨터(A)에만 있고, 다른 컴퓨터(B)는 비트에 있는 글로 이미 넣은 사람을 안다.
// 시험 자료는 가짜 달 fixtures/precheck/fake/claim-month-memo.json이고 글은 모두 지어낸 것이다

const MONTH = readFileSync(fileURLToPath(new URL('../../../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')
const DAY = { from: '2026-10-12', to: '2026-10-12' }
const SELECT: InputSelection = { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to }
/** 허리 MBB 줄을 바꾸는 학습(지어낸 문장) */
const RULE: LearnRule = { id: 'l0000a001', name: 'LA358 · 허리', kind: 'replace', from: '{좌우} MBB {레벨}', to: '{좌우} MBB {레벨} 시행 (C-arm guide 하에)', after: '', when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }, on: true, left: 3, made: '2026-11-01' }
const SETTINGS: CheckSettings = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: { ...ourClinicPhrases(), learned: [RULE] }, dxLinks: [] }
/** 허리 MBB 진료: 학습 RULE이 맞는다 */
const KEY = 'm41'
const ENGINE = '◈Rt MBB L4,5'
const LEARNED = '◈Rt MBB L4,5 시행 (C-arm guide 하에)'

type Raw = { s83: Record<string, string>[]; history: Record<string, string>[] }
const CHART = (JSON.parse(MONTH) as Raw).s83.find((row) => row['내원번호'] === KEY)!['차트번호']
/** 비트에 그 글이 있는 달: 12개월 이력의 메모(m)에도 든다 */
const monthWith = (inBit: string | null) => {
  if (inBit === null) return MONTH
  const raw = JSON.parse(MONTH) as Raw
  const rows = raw.history.filter((row) => row.v === KEY)
  if (!rows.length) throw new Error('이력에 그 진료가 없다')
  for (const row of rows) row.m = inBit
  return JSON.stringify(raw)
}
const memosJson = (inBit: string | null) => JSON.stringify({ version: 1, period: DAY, truncated: false, invalidRows: 0, rows: inBit === null ? [] : [{ v: KEY, p: CHART, d: DAY.from, m: inBit }] } satisfies ClaimMemosJson)

type Item = { visitKey: string; memo: string; replaces?: string }
type Made = { jobs: ReturnType<typeof createPrecheckJobs>; posts: PrecheckToScreen[]; sent: PrecheckToPort[]; asks: number; ids: number }
async function stream(made: Made, id: string, text: string) {
  await made.jobs.fromPort({ type: 'chunk', id, seq: 0, data: text })
  await made.jobs.fromPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
}
const tell = (made: Made, message: PrecheckFromScreen) => made.jobs.fromScreen(message)
/** 컴퓨터 한 대가 [자료 불러오기]를 마친다. store는 그 PC 도우미에 있는 것 */
async function pc(inBit: string | null, store: Partial<StoreMonthJson> = {}): Promise<Made> {
  const posts: PrecheckToScreen[] = []
  const sent: PrecheckToPort[] = []
  const made: Made = { jobs: createPrecheckJobs({ post: (m) => posts.push(m), loadTables, toPort: (m) => sent.push(m), today: () => '2026-11-29' }), posts, sent, asks: 0, ids: 0 }
  await tell(made, { type: 'loadStart', load: 1 })
  await stream(made, 'month', monthWith(inBit))
  await tell(made, { type: 'month', id: 'month', load: 1 })
  await stream(made, 'memos', memosJson(inBit))
  await tell(made, { type: 'loadPart', part: 'memos', id: 'memos', load: 1 })
  await stream(made, 'store', JSON.stringify({ months: { '2026-10': { drafts: {}, done: {}, journal: {}, ...store } } } satisfies StoreLoadJson))
  await tell(made, { type: 'loadPart', part: 'store', id: 'store', load: 1 })
  await tell(made, { type: 'check', check: 1, load: 1, visible: DAY, settings: SETTINGS })
  expect(posts.filter((m) => m.type === 'check').at(-1)).toMatchObject({ ok: true })
  return made
}
/** A: 학습이 쓰인 메모를 그대로 넣었다(완료 표시와 입력 기록이 그 PC에 남는다) */
const pcA = () => pc(LEARNED, { done: { [KEY]: LEARNED }, journal: { [KEY]: 'done' } })
const countsOf = (made: Made) => {
  const answer = made.posts.filter((m) => m.type === 'dayCounts').at(-1)
  if (answer?.type !== 'dayCounts') throw new Error('dayCounts가 없다')
  return answer.rows
}
async function viewOf(made: Made): Promise<MemoScreenView> {
  const ask = ++made.asks
  await tell(made, { type: 'memoView', ask, selection: SELECT })
  const answer = made.posts.filter((m) => m.type === 'memoView' && m.ask === ask).at(-1)
  if (answer?.type !== 'memoView' || !answer.ok) throw new Error('memoView 답이 없다')
  return answer.view
}
const rowOf = (view: MemoScreenView) => view.table.find((row) => row.key === KEY)!
const groupOf = (view: MemoScreenView) => (view.targets.batch.some((row) => row.key === KEY) ? 'batch' : view.targets.left.find((group) => group.rows.some((row) => row.key === KEY))?.reason)
async function press(made: Made, what: Extract<PrecheckFromScreen, { type: 'buildInputBatch' }>['what'] = 'selection') {
  made.sent.length = 0
  await tell(made, { type: 'buildInputBatch', run: ++made.asks, what, selection: SELECT })
  const send = made.sent.filter((m) => m.cmd === 'bit.input').at(-1)
  return { ticket: send?.ticket ?? -1, items: send ? (JSON.parse(send.payload) as { items: Item[] }).items : [] }
}
const itemOf = (items: readonly Item[]) => items.find((item) => item.visitKey === KEY)

describe('REQ-20502 표시가 없는 컴퓨터에서도 같은 목록', { timeout: 60_000 }, () => {
  it('AC-20502.1: A가 학습이 쓰인 메모를 넣었으면 B에서도 이미 입력됨이고, 묶음 · 넣을 사람 수 · 날짜별 건수가 A와 같다', async () => {
    const before = await pc(null)
    expect(rowOf(await viewOf(before))).toMatchObject({ text: LEARNED, compare: '비트에 없음' })
    const everyone = (await press(before)).items
    expect(itemOf(everyone)).toMatchObject({ memo: LEARNED })

    const a = await pcA()
    const b = await pc(LEARNED)
    const [viewA, viewB] = [await viewOf(a), await viewOf(b)]
    expect(groupOf(viewA)).toBe('done')
    expect(groupOf(viewB)).toBe('done')
    expect(rowOf(viewB)).toMatchObject({ text: LEARNED, compare: '같음', done: true, inBit: LEARNED })
    // 학습 꼬리표도 A와 같다
    expect(rowOf(viewB).learned).toEqual(rowOf(viewA).learned)
    expect(viewB.targets.batch.map((row) => row.key)).toEqual(viewA.targets.batch.map((row) => row.key))
    expect(viewB.targets.replacing).toBe(0)
    expect(countsOf(b)).toEqual(countsOf(a))
    const [sentA, sentB] = [(await press(a)).items, (await press(b)).items]
    expect(itemOf(sentB)).toBeUndefined()
    expect(sentB).toEqual(sentA)
    expect(sentB).toHaveLength(everyone.length - 1)
  })

  it('AC-20502.3: 비트 글이 학습을 쓴 글과 다르면 B는 지금처럼 학습을 뺀 메모로 메모 바꿈에 든다', async () => {
    const other = '◈전에 쓰던 다른 글(가상)'
    const b = await pc(other)
    const view = await viewOf(b)
    expect(groupOf(view)).toBe('batch')
    expect(rowOf(view)).toMatchObject({ text: ENGINE, compare: '다름', inBit: other })
    expect(itemOf((await press(b)).items)).toMatchObject({ memo: ENGINE, replaces: other })
  })

  it('AC-20502.4: 학습을 쓴 글로 같음이 된 사람도 [다시 하기] · [이어서 하기]로 보낼 때 본 비트 글을 replaces로 싣는다', async () => {
    for (const what of ['retry', 'resume'] as const) {
      const made = await pc('◈처음 글(가상)')
      const first = await press(made)
      const end = what === 'retry' ? { status: 'finished', code: null, results: [{ visitKey: KEY, result: '건너뜀', reason: '내원일 없음' }] } : { status: 'stopped', code: 'E-INPUT-STOPPED', results: [{ visitKey: KEY, result: '확인 필요', reason: '미처리' }] }
      await stream(made, 'input', JSON.stringify({ reason: null, fields: [], noAsk: false, ...end }))
      await made.jobs.fromPort({ type: 'sent', ticket: first.ticket, ok: true, id: 'input', count: 1 })
      // 그새 다른 컴퓨터가 학습이 쓰인 글로 넣었다
      await tell(made, { type: 'memoReloadStart', run: 1 })
      await stream(made, 'again', memosJson(LEARNED))
      await tell(made, { type: 'loadPart', part: 'memos', id: 'again', load: 1, run: 1 })
      expect(rowOf(await viewOf(made)), what).toMatchObject({ compare: '같음', text: LEARNED })
      expect(itemOf((await press(made, what)).items), what).toMatchObject({ memo: LEARNED, replaces: LEARNED })
    }
  })

  it('AC-20502.5: 보이는 글을 그대로 두면 고친 글로 저장하지 않고, 고치면 고친 글로 저장되고 메모 바꿈에 든다', async () => {
    const made = await pc(LEARNED)
    await viewOf(made)
    made.sent.length = 0
    await tell(made, { type: 'editMemo', visitKey: KEY, text: LEARNED })
    expect(made.sent.filter((m) => m.cmd === 'store.save')).toEqual([])
    expect(rowOf(await viewOf(made)).edited).toBe(false)
    // 학습을 뺀 글로 고친 것도 고친 글이다: 보이던 글과 다르다
    for (const text of ['◈고친 글(가상)', ENGINE]) {
      const again = await pc(LEARNED)
      await tell(again, { type: 'editMemo', visitKey: KEY, text })
      expect(again.sent.some((m) => m.cmd === 'store.save'), text).toBe(true)
      const view = await viewOf(again)
      expect(rowOf(view), text).toMatchObject({ text, edited: true, compare: '다름' })
      expect(groupOf(view), text).toBe('batch')
      expect(itemOf((await press(again)).items), text).toMatchObject({ memo: text, replaces: LEARNED })
    }
  })
})
