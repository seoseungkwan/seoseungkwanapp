import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ourClinicPhrases, type LearnRule } from '@/lib/precheck/memo'
import type { CheckSettings, ClaimMemosJson, InputSelection, MemoRowRaw, MemoScreenView, PrecheckFromScreen, PrecheckToPort, PrecheckToScreen, StoreLoadJson, StoreMonthJson } from '@/types/precheck'
import { createPrecheckJobs, dxViews, loadMonth, memoViews } from './jobs'
import { loadTables } from './tables'

// '메모 없음' 진료에 사람이 직접 쓴 청구메모(specs/memo-write-own). 시험 자료는 가짜 달 fixtures/precheck/fake/claim-month-memo.json이고 글은 모두 지어낸 것이다

const FAKE = (name: string) => readFileSync(fileURLToPath(new URL(`../../../fixtures/precheck/fake/${name}`, import.meta.url)), 'utf-8')
const MONTH = FAKE('claim-month-memo.json')
const DAY = { from: '2026-10-12', to: '2026-10-12' }
const SETTINGS: CheckSettings = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: ourClinicPhrases(), dxLinks: [] }
const SELECT: InputSelection = { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to }
/** 자동 메모가 없는 진료 */
const NONE = { key: 'm36', chart: '900064' }
const HAND = ` hand:${NONE.key}`
const TEXT = '◈직접 쓴 가상 메모'
/** 메모 없는 진료의 처방(LA247)에 줄을 더하는 학습 */
const LINE = '◈경과 관찰(가상)'
const ADD: LearnRule = { id: 'l0000a001', name: 'LA247', kind: 'add', from: '', to: LINE, after: '', when: { codes: ['LA247'], regions: [], chartWords: [], withCodes: [], doctors: [] }, on: true, left: 3, made: '2026-11-01' }
const LEARNED: CheckSettings = { ...SETTINGS, phrases: { ...ourClinicPhrases(), learned: [ADD] } }

type Jobs = ReturnType<typeof createPrecheckJobs>
async function stream(jobs: Jobs, id: string, text: string) {
  await jobs.fromPort({ type: 'chunk', id, seq: 0, data: text })
  await jobs.fromPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
}

type Made = { jobs: Jobs; posts: PrecheckToScreen[]; sent: PrecheckToPort[]; asks: number; loads: number }
type Work = { bit?: MemoRowRaw[]; store?: Partial<StoreMonthJson>; month?: string; settings?: CheckSettings; beforeCheck?(): Promise<void> }
async function load(made: Made, { bit = [], store = {}, month = MONTH, settings = SETTINGS, beforeCheck }: Work = {}, keepEdits = false) {
  const { jobs, posts, sent } = made
  const n = ++made.loads
  await jobs.fromScreen({ type: 'loadStart', load: n, ...(keepEdits ? { keepEdits: true } : {}) } as PrecheckFromScreen)
  await stream(jobs, `month${n}`, month)
  await jobs.fromScreen({ type: 'month', id: `month${n}`, load: n } satisfies PrecheckFromScreen)
  await stream(jobs, `memos${n}`, JSON.stringify({ version: 1, period: DAY, truncated: false, invalidRows: 0, rows: bit } satisfies ClaimMemosJson))
  await jobs.fromScreen({ type: 'loadPart', part: 'memos', id: `memos${n}`, load: n } satisfies PrecheckFromScreen)
  await stream(jobs, `store${n}`, JSON.stringify({ months: { '2026-10': { drafts: {}, done: {}, journal: {}, ...store } } } satisfies StoreLoadJson))
  await jobs.fromScreen({ type: 'loadPart', part: 'store', id: `store${n}`, load: n } satisfies PrecheckFromScreen)
  await beforeCheck?.()
  await jobs.fromScreen({ type: 'check', check: n, load: n, visible: DAY, settings } satisfies PrecheckFromScreen)
  expect(posts.find((m) => m.type === 'check' && m.check === n)).toMatchObject({ ok: true })
  posts.length = 0
  sent.length = 0
}
async function ready(work: Work = {}): Promise<Made> {
  const posts: PrecheckToScreen[] = []
  const sent: PrecheckToPort[] = []
  const made: Made = { jobs: createPrecheckJobs({ post: (m) => posts.push(m), loadTables, toPort: (m) => sent.push(m) }), posts, sent, asks: 0, loads: 0 }
  await load(made, work)
  return made
}
const viewOf = async (made: Made): Promise<MemoScreenView> => {
  const ask = ++made.asks
  await made.jobs.fromScreen({ type: 'memoView', ask, selection: SELECT } satisfies PrecheckFromScreen)
  const answer = made.posts.find((m) => m.type === 'memoView' && m.ask === ask)
  if (answer?.type !== 'memoView' || !answer.ok) throw new Error('memoView 답이 없다')
  return answer.view
}
const rowOf = (view: MemoScreenView, key = NONE.key) => view.table.find((row) => row.key === key)!
const groupOf = (view: MemoScreenView, key = NONE.key) => (view.targets.batch.some((row) => row.key === key) ? 'batch' : view.targets.left.find((group) => group.rows.some((row) => row.key === key))?.reason)
const edit = (made: Made, text: string, key = NONE.key) => made.jobs.fromScreen({ type: 'editMemo', visitKey: key, text } satisfies PrecheckFromScreen)
const saves = (made: Made) => made.sent.filter((m) => m.cmd === 'store.save').map((m) => JSON.parse(m.payload) as { drafts: Record<string, string>; done: Record<string, string | boolean> })
type Item = { visitKey: string; memo: string; replaces?: string }
const press = async (made: Made, run = 1) => {
  await made.jobs.fromScreen({ type: 'buildInputBatch', run, what: 'selection', selection: SELECT } satisfies PrecheckFromScreen)
  const send = made.sent.filter((m) => m.cmd === 'bit.input').at(-1)
  return send ? (JSON.parse(send.payload) as { items: Item[] }).items : []
}
const memoRow = (m: string): MemoRowRaw => ({ v: NONE.key, p: NONE.chart, d: DAY.from, m })

describe('REQ-19202 직접 쓴 글은 우리 메모다', { timeout: 60_000 }, () => {
  it('AC-19202.1: 메모 없는 진료에 글을 쓰면 우리 메모가 있는 진료가 되어 입력할 사람에 들고 묶음에 그 글이 실린다', async () => {
    const made = await ready()
    const before = await viewOf(made)
    expect(rowOf(before)).toMatchObject({ hasMemo: false, text: '' })
    expect(rowOf(before)).not.toHaveProperty('typed')
    expect(groupOf(before)).toBe('nomemo')
    await edit(made, TEXT)
    const view = await viewOf(made)
    expect(rowOf(view)).toMatchObject({ hasMemo: true, typed: true, text: TEXT, edited: true, done: false })
    expect(groupOf(view)).toBe('batch')
    expect((await press(made)).find((item) => item.visitKey === NONE.key)).toMatchObject({ memo: TEXT })
    // 자동 메모가 있는 진료를 고쳐도 직접 쓴 글이 아니다
    await edit(made, '고친 글', 'm04')
    expect(rowOf(await viewOf(made), 'm04')).not.toHaveProperty('typed')
  })

  it('AC-19202.1: 복사하면 완료되고, 날짜별 건수의 메모 필요 수 · 입력 수에 든다', async () => {
    const made = await ready()
    const need = (await viewOf(made)).table.filter((row) => row.hasMemo).length
    await edit(made, TEXT)
    await made.jobs.fromScreen({ type: 'memoCopied', visitKey: NONE.key, text: TEXT } satisfies PrecheckFromScreen)
    const view = await viewOf(made)
    expect(rowOf(view).done).toBe(true)
    const counts = made.posts.filter((m) => m.type === 'dayCounts').at(-1)
    if (counts?.type !== 'dayCounts') throw new Error('dayCounts가 없다')
    expect(counts.rows).toEqual([expect.objectContaining({ visit_date: DAY.from, need_memo: need + 1, entered: 1 })])
  })

  it('AC-19202.1: 써서 생기거나 지워서 없어지면 날짜별 건수를 곧바로 다시 보내고, 쓴 글을 다시 고칠 때는 보내지 않는다', async () => {
    const made = await ready()
    const need = (await viewOf(made)).table.filter((row) => row.hasMemo).length
    const needs = () => made.posts.flatMap((m) => (m.type === 'dayCounts' ? [m.rows.map((row) => row.need_memo)] : []))
    await edit(made, TEXT)
    expect(needs()).toEqual([[need + 1]])
    await edit(made, `${TEXT} 고침`)
    expect(needs()).toHaveLength(1)
    await edit(made, '')
    expect(needs()).toEqual([[need + 1], [need]])
  })

  it('AC-19202.1: 같은 날 두 번 온 진료에 쓴 글은 다른 메모처럼 직접 입력이고 묶음에 들지 않는다', async () => {
    const raw = JSON.parse(MONTH) as { counts: Record<string, number>; s83: Record<string, string>[]; history: Record<string, unknown>[] }
    raw.s83.push(...raw.s83.filter((row) => row['내원번호'] === NONE.key).map((row) => ({ ...row, 내원번호: 'm36b' })))
    raw.history.push(...raw.history.filter((row) => row.v === NONE.key).map((row) => ({ ...row, v: 'm36b' })))
    raw.counts = { ...raw.counts, s83: raw.s83.length, history: raw.history.length }
    const made = await ready({ month: JSON.stringify(raw) })
    await edit(made, TEXT)
    const view = await viewOf(made)
    expect(rowOf(view)).toMatchObject({ hasMemo: true, typed: true, sameDay: 2 })
    expect(groupOf(view)).toBe('manual')
    expect((await press(made)).some((item) => item.visitKey === NONE.key)).toBe(false)
  })

  it('AC-19202.1: 확인 표시가 남은 글은 확인 필요이고, 비트에 다른 메모가 있으면 그 글을 바꿔 넣는다', async () => {
    const made = await ready({ bit: [memoRow('비트의 가상 글')] })
    expect(groupOf(await viewOf(made))).toBe('nomemo')
    await edit(made, '◈[부위 확인] 가상')
    expect(groupOf(await viewOf(made))).toBe('mark')
    await edit(made, TEXT)
    expect(rowOf(await viewOf(made)).compare).toBe('다름')
    expect((await press(made)).find((item) => item.visitKey === NONE.key)).toMatchObject({ memo: TEXT, replaces: '비트의 가상 글' })
  })

  it('AC-19202.2: 달 파일에 글과 표시가 함께 저장되고, 다시 불러와도 입력할 사람이다. 넣은 뒤에는 완료다', async () => {
    const made = await ready({ store: { drafts: { other: '파일 글' } } })
    await edit(made, TEXT)
    expect(saves(made).at(-1)?.drafts).toEqual({ other: '파일 글', [NONE.key]: TEXT, [HAND]: '1' })
    const again = await ready({ store: { drafts: saves(made).at(-1)!.drafts } })
    const view = await viewOf(again)
    expect(rowOf(view)).toMatchObject({ hasMemo: true, typed: true, text: TEXT })
    expect(groupOf(view)).toBe('batch')
    expect(view.table.some((row) => row.key === HAND)).toBe(false)
    const entered = await ready({ store: { drafts: { [NONE.key]: TEXT, [HAND]: '1' }, done: { [NONE.key]: TEXT }, journal: { [NONE.key]: 'done' } }, bit: [memoRow(TEXT)] })
    expect(groupOf(await viewOf(entered))).toBe('done')
  })

  it('AC-19202.2: 점검 답이 오기 전에 고친 글이 와도 있던 표시는 남는다', async () => {
    const made = await ready()
    await load(made, { store: { drafts: { [NONE.key]: TEXT, [HAND]: '1' } }, beforeCheck: () => edit(made, `${TEXT} 고침`) })
    expect(rowOf(await viewOf(made))).toMatchObject({ hasMemo: true, typed: true, text: `${TEXT} 고침` })
  })

  it('AC-19202.2·AC-19203.1: 비트에 넣어 완료로 끝나면 완료가 저장되고, 지킨 학습(learnUsed)으로 세지 않는다', async () => {
    const made = await ready({ settings: LEARNED, store: { drafts: { [NONE.key]: `${LINE}\n${TEXT}`, [HAND]: '1' } } })
    expect((await press(made)).find((item) => item.visitKey === NONE.key)).toMatchObject({ memo: `${LINE}\n${TEXT}` })
    const send = made.sent.find((m) => m.cmd === 'bit.input')!
    await stream(made.jobs, 'input1', JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results: [{ visitKey: NONE.key, result: '완료', reason: '' }] }))
    await made.jobs.fromPort({ type: 'sent', ticket: send.ticket, ok: true, id: 'input1', count: 1 })
    expect(made.posts.filter((m) => m.type === 'inputDone')).toEqual([expect.objectContaining({ ok: true })])
    expect(saves(made).at(-1)?.done).toEqual({ [NONE.key]: `${LINE}\n${TEXT}` })
    expect(groupOf(await viewOf(made))).toBe('done')
    expect(made.posts.filter((m) => m.type === 'learnUsed')).toEqual([])
  })

  it('AC-19202.3: 표시 값이 1이 아니면 표시로 보지 않는다', async () => {
    const made = await ready({ store: { drafts: { [NONE.key]: '옛 가상 글', [HAND]: '0' } } })
    expect(groupOf(await viewOf(made))).toBe('nomemo')
  })

  it('AC-19202.3: 자동 메모가 있는 진료를 고치면 남아 있던 표시를 지운다: 뒤에 자동 메모가 없어져도 그 글은 들어가지 않는다', async () => {
    const made = await ready({ store: { drafts: { m04: '옛 가상 글', ' hand:m04': '1' } } })
    await edit(made, '고친 가상 글', 'm04')
    expect(saves(made).at(-1)?.drafts).toEqual({ m04: '고친 가상 글' })
  })

  it('AC-19202.3: 옛 글의 줄바꿈 모양만 바뀌어 오면 고친 것이 아니다', async () => {
    const made = await ready({ store: { drafts: { [NONE.key]: '옛 가상 글\r\n둘째 줄' } } })
    await edit(made, '옛 가상 글\n둘째 줄')
    expect(saves(made)).toEqual([])
    expect(groupOf(await viewOf(made))).toBe('nomemo')
  })

  it('AC-19202.3: 표시 없이 저장돼 있던 옛 글은 지금처럼 메모 없음이고 묶음에 들지 않는다. 그 글을 고치면 그때부터 직접 쓴 글이다', async () => {
    const made = await ready({ store: { drafts: { [NONE.key]: '옛 가상 글' } } })
    const view = await viewOf(made)
    expect(rowOf(view)).toMatchObject({ hasMemo: false, text: '옛 가상 글' })
    expect(groupOf(view)).toBe('nomemo')
    // 열었다 그대로 닫은 것은 고친 것이 아니다
    await edit(made, '옛 가상 글')
    expect(groupOf(await viewOf(made))).toBe('nomemo')
    expect((await press(made)).some((item) => item.visitKey === NONE.key)).toBe(false)
    await edit(made, TEXT)
    expect(groupOf(await viewOf(made))).toBe('batch')
  })

  it.each(['', ' \n ', '\uFEFF'])('AC-19202.4: 직접 쓴 글을 모두 지우면(%j) 글과 표시가 함께 없어지고 메모 없음으로 돌아간다', async (blank) => {
    const made = await ready({ store: { drafts: { other: '파일 글', [NONE.key]: TEXT, [HAND]: '1' } } })
    await edit(made, blank)
    expect(saves(made).at(-1)?.drafts).toEqual({ other: '파일 글' })
    const view = await viewOf(made)
    expect(rowOf(view)).toMatchObject({ hasMemo: false, text: '', edited: false })
    expect(groupOf(view)).toBe('nomemo')
  })

  it('AC-19202.4·AC-19202.2: 저장이 막힌 채 다시 불러와도 쓴 글은 쓴 대로, 지운 글은 지운 대로다', async () => {
    const wrote = await ready()
    await wrote.jobs.fromScreen({ type: 'storeBlock' } satisfies PrecheckFromScreen)
    await edit(wrote, TEXT)
    await load(wrote, {}, true)
    expect(rowOf(await viewOf(wrote))).toMatchObject({ hasMemo: true, typed: true, text: TEXT })

    const stored = { drafts: { [NONE.key]: TEXT, [HAND]: '1' } }
    const erased = await ready({ store: stored })
    await erased.jobs.fromScreen({ type: 'storeBlock' } satisfies PrecheckFromScreen)
    await edit(erased, '')
    await load(erased, { store: stored }, true)
    expect(rowOf(await viewOf(erased))).toMatchObject({ hasMemo: false, text: '' })
  })
})

describe('REQ-19203 직접 쓴 글에서는 배우지 않는다', { timeout: 60_000 }, () => {
  it('AC-19203.1: 쓰거나 다시 고쳐도 learnAuto가 가지 않고, 처음 학습 종류의 진료 수에도 들지 않는다', async () => {
    const made = await ready()
    const first = async () => {
      made.posts.length = 0
      await made.jobs.fromScreen({ type: 'firstLearn' } satisfies PrecheckFromScreen)
      const answer = made.posts.find((m) => m.type === 'firstLearn')
      if (answer?.type !== 'firstLearn') throw new Error('firstLearn 답이 없다')
      return answer.total
    }
    const total = await first()
    await edit(made, TEXT)
    await edit(made, `${TEXT} 고침\n◈둘째 줄`)
    expect(made.posts.filter((m) => m.type === 'learnAuto')).toEqual([])
    expect(await first()).toBe(total)
    // 자동 메모를 고친 것은 지금처럼 배운다
    await viewOf(made)
    await edit(made, '◈Rt MBB L4,5 시행(가상)', 'm41')
    expect(made.posts.filter((m) => m.type === 'learnAuto')).toHaveLength(1)
  })

  it('AC-19203.1: 직접 쓴 글을 복사해 끝내도 지킨 학습(learnUsed)으로 세지 않는다', async () => {
    const store = { drafts: { [NONE.key]: `${LINE}\n${TEXT}`, [HAND]: '1' } }
    const copied = await ready({ settings: LEARNED, store })
    await copied.jobs.fromScreen({ type: 'memoCopied', visitKey: NONE.key, text: `${LINE}\n${TEXT}` } satisfies PrecheckFromScreen)
    expect(rowOf(await viewOf(copied)).done).toBe(true)
    expect(copied.posts.filter((m) => m.type === 'learnUsed')).toEqual([])
  })

  it('AC-19203.2: 상병 확인은 직접 쓴 글이 아니라 부위 메모만 본다', async () => {
    const month = loadMonth(FAKE('claim-month-dx-check.json'))
    const tables = await loadTables()
    if (!month.ok || !tables.ok) throw new Error('가짜 달을 읽지 못했다')
    const plain = memoViews(month.value, tables.value, { phrases: ourClinicPhrases() })
    const none = plain.memos.filter((memo) => !memo.hasMemo).map((memo) => memo.visitKey)
    expect(none.length).toBeGreaterThan(0)
    const typed = memoViews(month.value, tables.value, { phrases: ourClinicPhrases(), saved: new Map(none.map((key) => [key, TEXT])), byHand: new Set(none) })
    expect(typed.memos.filter((memo) => memo.typed).map((memo) => memo.visitKey)).toEqual(none)
    const missing = (views: typeof plain) => dxViews(month.value, [], views).map((view) => view.missingDx)
    expect(missing(typed)).toEqual(missing(plain))
  })
})
