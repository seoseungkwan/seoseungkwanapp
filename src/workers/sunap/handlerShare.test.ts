import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
import { DEFAULT_RSV_KINDS, type SunapLocalDay, type SunapLocalMonth, type SunapReply, type SunapShareCell } from '@/types/sunap'
import { createHandler } from './handler'
import type { SunapStreamRef, SunapWorkerMessage } from './messages'

// 수납일지 장부 Worker의 함께 보기 메시지(spec sunap-share REQ-1104, design.md 7절): merge · share-done · share-all · outbox · PC 저장의 unsent.
// 가짜 포트(통로)·가짜 post(화면)로 handler를 바로 부른다(도우미는 handler.test.ts에서 옮겨 씀).
// 시험 자료는 모두 지어낸 값이다(이름 '가상환자NN', 원장님 '가상원장가', 차트번호·금액·비고·날짜)

const DAY = '2026-11-16'
const MONTH = '2026-11'
const OTHER_DAY = '2026-11-15'
const BLOCK: RxGroupDef = { id: 'g-block', codes: ['MM110'] }
const PT: RxGroupDef = { id: 'g-pt', codes: ['MM301'] }

// 도우미 0.9.0(v2) 답: 줄 끝이 진료의 코드. 비트 값 — 10231 카드 15,000·Block·물리치료 / 10232 현금 5,000·물리치료 / 10233 0원
const REPLY: SunapReply = {
  v: 2,
  day: DAY,
  unsure: false,
  rows: [
    ['10231', '가상환자01', '09:02', 're', 0, 15000, 0, 0, ['MM110', 'MM301'], ['202611191030', '주사 오전'], 'D01'],
    ['10232', '가상환자02', '09:15', 'new', 5000, 0, 0, 0, ['MM301'], null, 'D02'],
    ['10233', '가상환자03', '10:40', 'd90', 0, 0, 0, 0, [], ['202611201400', '경과 오후'], 'D01'],
  ],
  paid: [['20788', '가상환자04', '11:20', 10000, 0]],
  doctors: [
    ['D01', '가상원장가'],
    ['D02', '가상원장나'],
  ],
}
// 다른 날의 PC 저장(그대로 다시 보내야 한다)
const OTHER: SunapLocalDay = { edits: { '30001': { note: '다른 날' } }, unsent: { '30001': ['note'] } }
const FIXED = { '10231': 'inj', '10232': 'none', '10233': 'unknown' }
const PHONE_NOTE = '010-0000-0000 전화 요망'

type Sent = { type: string; ticket: number | string; cmd: string; payload: string }
type Saved = { month: string; sunap: SunapLocalMonth }
type Outbox = Extract<SunapWorkerMessage, { type: 'outbox' }>

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
// SHA-256은 스레드에서 돌아 틱만으로 재지 못하므로, 틱으로 안 오면 쉬며 기다린다
async function until(ready: () => boolean, label: string) {
  for (let i = 0; i < 2000; i++) {
    if (ready()) return
    await tick()
  }
  for (let i = 0; i < 200; i++) {
    if (ready()) return
    await sleep(25)
  }
  throw new Error(`기다린 일이 오지 않음: ${label}`)
}
const settle = async () => {
  for (let i = 0; i < 30; i++) await tick()
}

const monthFile = (sunap: unknown) => ({ months: { [MONTH]: { drafts: {}, done: {}, journal: {}, sunap } } })
const cell = (chart: string, field: SunapShareCell['field'], value: SunapShareCell['value']): SunapShareCell => ({ chart, field, value })
const outbox = (cells: SunapShareCell[], extra: Partial<Outbox> = {}): Outbox => ({
  type: 'outbox',
  ask: null,
  day: DAY,
  cells,
  fixed: null,
  held: 0,
  ...extra,
})
const merge = (extra: Record<string, unknown> = {}) => ({ type: 'merge', ask: 7, day: DAY, cells: [], closedAt: null, fixed: null, ...extra })
const rejected = (op: string, ask?: number) => ({ type: 'error', op, code: 'E-BRIDGE-REJECTED', ...(ask === undefined ? {} : { ask }) })

function harness() {
  const posted: SunapWorkerMessage[] = []
  const sent: Sent[] = []
  const handler = createHandler({ post: (message) => posted.push(message as SunapWorkerMessage) })
  handler.setPort({ postMessage: (message) => sent.push(message as Sent) })
  let nextId = 0
  const newId = () => `req-${++nextId}`

  const all = <T extends SunapWorkerMessage['type']>(type: T) =>
    posted.filter((message): message is Extract<SunapWorkerMessage, { type: T }> => message.type === type)
  const last = <T extends SunapWorkerMessage['type']>(type: T) => {
    const list = all(type)
    if (!list.length) throw new Error(`메시지 없음: ${type}`)
    return list[list.length - 1]
  }
  // 지금까지 온 메시지 수 → 그 뒤에 온 메시지
  const mark = () => posted.length
  const since = (at: number) => posted.slice(at)

  // 통로 포트로 답 하나(chunk … end)
  function deliver(id: string, value: unknown, chunks = 3) {
    const text = JSON.stringify(value)
    const step = Math.max(1, Math.ceil(text.length / chunks))
    let seq = 0
    for (let at = 0; at < text.length; at += step) handler.onPort({ type: 'chunk', id, seq: seq++, data: text.slice(at, at + step) })
    handler.onPort({
      type: 'end',
      id,
      count: seq,
      bytes: Buffer.byteLength(text, 'utf8'),
      sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
    })
  }

  const loadMessage = (targets: SunapStreamRef, store: SunapStreamRef, day = DAY) => ({
    type: 'load',
    day,
    kinds: DEFAULT_RSV_KINDS,
    blockDef: BLOCK,
    ptDef: PT,
    targets,
    store,
  })

  // 화면 흐름: 두 스트림이 끝난 뒤 그 id를 load에 실어 보낸다. 답(ledger·outbox 또는 error)을 기다려 그 뒤에 온 메시지를 돌려준다
  async function load(options: { reply?: unknown; month?: unknown; day?: string } = {}) {
    const day = options.day ?? DAY
    const targets = newId()
    const store = newId()
    deliver(targets, options.reply ?? { ...REPLY, day })
    deliver(store, monthFile(options.month ?? {}))
    const before = posted.length
    handler.onScreen(loadMessage({ id: targets }, { id: store }, day))
    await until(() => posted.length > before, 'load 답')
    await settle()
    return posted.slice(before)
  }

  // 지금 나간 store.save에 통로가 답한다
  async function ack(ok = true, code?: string) {
    const out = sent[sent.length - 1]
    handler.onPort({ type: 'sent', ticket: out.ticket, ok, ...(code ? { code } : {}) })
    await settle()
  }

  async function screen(message: unknown) {
    handler.onScreen(message)
    await settle()
  }

  const saved = (index = sent.length - 1): Saved => JSON.parse(sent[index].payload) as Saved

  return { handler, posted, sent, all, last, mark, since, load, ack, screen, saved }
}

// ── AC-1104.1 edit → unsent · outbox ─────────────────────────────

describe('AC-1104.1 edit: PC 저장에 unsent가 함께 들어가고 저장 답 뒤 ledger → outbox', () => {
  it('AC-1104.1: edit 저장 몸통의 그날 값에 바뀐 칸이 unsent로 함께 들어가고, 저장 답 뒤 ledger 다음에 outbox(ask null)를 보낸다', async () => {
    const h = harness()
    await h.load({ month: { [OTHER_DAY]: OTHER } })
    const at = h.mark()
    await h.screen({ type: 'edit', chart: '10232', patch: { cash: 7000, note: '나눠 냄' } })
    expect(h.saved().sunap).toEqual({
      [OTHER_DAY]: OTHER,
      [DAY]: { edits: { '10232': { cash: 7000, note: '나눠 냄' } }, unsent: { '10232': ['cash', 'note'] } },
    })
    // 저장 답 전에는 아무것도 보내지 않는다
    expect(h.since(at)).toEqual([])
    await h.ack()
    const out = h.since(at)
    expect(out.map((message) => message.type)).toEqual(['ledger', 'outbox'])
    expect(out[1]).toEqual(outbox([cell('10232', 'cash', 7000), cell('10232', 'note', '나눠 냄')]))
  })

  it('AC-1104.1: 아직 안 보낸 칸은 차트마다 칸 차례로 겹침 없이 쌓이고, 되돌린 칸은 value null로 싣는다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10231': { card: 12000 } } } } })
    await h.screen({ type: 'edit', chart: '10231', patch: { note: '카드 나눔' } })
    await h.ack()
    await h.screen({ type: 'edit', chart: '10232', patch: { block: true } })
    await h.ack()
    await h.screen({ type: 'edit', chart: '10231', patch: { revert: 'card' } })
    expect(h.saved().sunap[DAY]).toEqual({
      edits: { '10231': { note: '카드 나눔' }, '10232': { block: true } },
      unsent: { '10231': ['card', 'note'], '10232': ['block'] },
    })
    await h.ack()
    expect(h.last('outbox')).toEqual(outbox([cell('10231', 'card', null), cell('10231', 'note', '카드 나눔'), cell('10232', 'block', true)]))
    // 같은 값으로 다시 고쳐도 unsent는 겹치지 않는다
    await h.screen({ type: 'edit', chart: '10231', patch: { note: '카드 나눔 2' } })
    expect(h.saved().sunap[DAY]?.unsent).toEqual({ '10231': ['card', 'note'], '10232': ['block'] })
  })

  it('AC-1104.1: 비고가 개인정보 모양이면 PC에는 그대로 저장하고 outbox value는 null, held는 그 수다', async () => {
    const h = harness()
    await h.load()
    await h.screen({ type: 'edit', chart: '10233', patch: { note: PHONE_NOTE } })
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10233': { note: PHONE_NOTE } }, unsent: { '10233': ['note'] } })
    await h.ack()
    expect(h.last('outbox')).toEqual(outbox([cell('10233', 'note', null)], { held: 1 }))
  })

  it('AC-1104.1: edit 저장이 실패하면 outbox 없이 오류 번호만 보내고 unsent도 그 전 그대로다', async () => {
    const h = harness()
    await h.load()
    const at = h.mark()
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1000 } })
    await h.ack(false, 'E-STORE-FAILED')
    expect(h.since(at)).toEqual([{ type: 'error', op: 'edit', code: 'E-STORE-FAILED' }])
    await h.screen({ type: 'edit', chart: '10232', patch: { card: 2 } })
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10232': { card: 2 } }, unsent: { '10232': ['card'] } })
  })

  it.each<[string, unknown]>([
    ['unsent가 배열', []],
    ['unsent가 글자', 'cash'],
    ['unsent가 null', null],
    ['차트 값이 배열 아님', { '10231': 'cash' }],
    ['모르는 칸 이름', { '10231': ['name'] }],
    ['칸 이름이 숫자', { '10231': [1] }],
    ['같은 칸 두 번', { '10231': ['cash', 'cash'] }],
  ])('AC-1104.1: PC 저장의 unsent 모양이 틀리면(%s) E-STORE-BROKEN이고 outbox를 보내지 않는다', async (_label, unsent) => {
    const h = harness()
    const out = await h.load({ month: { [DAY]: { edits: { '10231': { cash: 1000 } }, unsent } } })
    expect(out).toEqual([{ type: 'error', op: 'load', code: 'E-STORE-BROKEN' }])
    expect(h.all('outbox')).toEqual([])
  })
})

// ── AC-1104.2 load → outbox ─────────────────────────────────────

describe('AC-1104.2 load: 장부 바로 뒤에 그날 outbox', () => {
  it('AC-1104.2: 아직 안 보낸 칸이 없으면 장부 바로 뒤에 빈 outbox를 보내고 저장하지 않는다', async () => {
    const h = harness()
    const out = await h.load({ month: { [DAY]: { edits: { '10231': { cash: 1000 } } } } })
    expect(out.map((message) => message.type)).toEqual(['ledger', 'outbox'])
    expect(out[1]).toEqual(outbox([]))
    expect(h.sent).toEqual([])
  })

  it('AC-1104.2: PC 저장에 남은 unsent 칸은 지금 값(없으면 null)으로 싣는다', async () => {
    const h = harness()
    const local: SunapLocalDay = {
      edits: { '10231': { cash: 1000 }, '10232': { note: '다른 메모' } },
      unsent: { '10231': ['cash', 'note'], '10232': ['note'] },
    }
    const out = await h.load({ month: { [DAY]: local, [OTHER_DAY]: OTHER } })
    expect(out.map((message) => message.type)).toEqual(['ledger', 'outbox'])
    expect(out[1]).toEqual(outbox([cell('10231', 'cash', 1000), cell('10231', 'note', null), cell('10232', 'note', '다른 메모')]))
    expect(h.last('ledger').rows[0]).toMatchObject({ cash: 1000, edited: ['cash'] })
    expect(h.sent).toEqual([])
  })
})

// ── AC-1104.3 merge ─────────────────────────────────────────────

describe('AC-1104.3 merge: 서버의 그날 → mergeShared → (바뀌면 저장) → ledger → merged → outbox', () => {
  it('AC-1104.3: 바뀌면 store.save 한 번 뒤 ledger → merged(taken) → outbox. 장부에 없는 차트 칸도 PC에 두고 taken에는 세지 않는다', async () => {
    const h = harness()
    await h.load({ month: { [OTHER_DAY]: OTHER } })
    const at = h.mark()
    await h.screen(
      merge({
        cells: [cell('10231', 'card', 12000), cell('10232', 'note', '다른 PC 메모'), cell('10233', 'cash', null), cell('99999', 'cash', 3000)],
      }),
    )
    expect(h.sent).toHaveLength(1)
    expect(h.saved().sunap).toEqual({
      [OTHER_DAY]: OTHER,
      [DAY]: { edits: { '10231': { card: 12000 }, '10232': { note: '다른 PC 메모' }, '99999': { cash: 3000 } } },
    })
    expect(h.since(at)).toEqual([])
    await h.ack()
    const out = h.since(at)
    expect(out.map((message) => message.type)).toEqual(['ledger', 'merged', 'outbox'])
    expect(out[1]).toEqual({ type: 'merged', ask: 7, day: DAY, taken: 2 })
    expect(out[2]).toEqual(outbox([]))
    expect(h.last('ledger').rows[0]).toMatchObject({ card: 12000, edited: ['card'] })
    expect(h.last('ledger').rows[1].note).toBe('다른 PC 메모')
    expect(h.sent).toHaveLength(1)
  })

  it('AC-1104.3: 바뀐 것이 없으면 저장 없이 merged·outbox만 보낸다(ledger 없음)', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10231': { card: 12000 } } } } })
    const at = h.mark()
    await h.screen(merge({ ask: 3, cells: [cell('10231', 'card', 12000), cell('10232', 'cash', null)] }))
    expect(h.sent).toEqual([])
    expect(h.since(at)).toEqual([{ type: 'merged', ask: 3, day: DAY, taken: 0 }, outbox([])])
  })

  it('AC-1104.3: 이 PC에만 있는 칸(서버 줄 없음)은 unsent로 저장하고 outbox에 싣는다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10231': { card: 12000, note: '앞서 고침' } } } } })
    await h.screen(merge({ cells: [cell('10231', 'card', 12000)] }))
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10231': { card: 12000, note: '앞서 고침' } }, unsent: { '10231': ['note'] } })
    await h.ack()
    expect(h.last('outbox')).toEqual(outbox([cell('10231', 'note', '앞서 고침')]))
  })

  it('AC-1104.3: 서버에 고정값이 없고 이 PC에 있으면(needFixed) outbox.fixed = 이 PC 고정값·늦은 마감', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { fixed: FIXED, late: true } } })
    const at = h.mark()
    await h.screen(merge())
    expect(h.sent).toEqual([])
    expect(h.since(at)).toEqual([{ type: 'merged', ask: 7, day: DAY, taken: 0 }, outbox([], { fixed: { late: true, fixed: FIXED } })])
  })

  it('AC-1104.3: 서버에 고정값이 있으면 PC fixed·late를 서버 값으로 저장하고 outbox.fixed는 null이다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { fixed: { '10231': 'inj' }, late: false } } })
    const fixed = { '10231': 'visit', '10232': 'none', '10233': 'etc' }
    await h.screen(merge({ fixed: { late: true, fixed } }))
    expect(h.saved().sunap[DAY]).toEqual({ fixed, late: true })
    await h.ack()
    expect(h.last('ledger').rows.map((row) => row.rsv.kind)).toEqual(['visit', 'none', 'etc'])
    expect(h.last('outbox')).toEqual(outbox([]))
  })

  const many = Array.from({ length: 3001 }, (_, i) => cell(`c${i}`, 'cash', 1))
  it.each<[string, Record<string, unknown>]>([
    ['다른 날', { day: OTHER_DAY }],
    ['날 없음', { day: undefined }],
    ['칸이 배열 아님', { cells: {} }],
    ['칸 3,001개', { cells: many }],
    ['같은 칸 두 번', { cells: [cell('10231', 'cash', 1), cell('10231', 'cash', 2)] }],
    ['모르는 칸 이름', { cells: [{ chart: '10231', field: 'name', value: '가상환자01' }] }],
    ['차트 빈 글', { cells: [cell('', 'cash', 1)] }],
    ['차트 21자', { cells: [cell('1'.repeat(21), 'cash', 1)] }],
    ['차트 숫자', { cells: [{ chart: 10231, field: 'cash', value: 1 }] }],
    ['금액 −1', { cells: [cell('10231', 'cash', -1)] }],
    ['금액 100,000,000', { cells: [cell('10231', 'card', 100_000_000)] }],
    ['금액 1.5', { cells: [cell('10231', 'transfer', 1.5)] }],
    ['금액 글자', { cells: [cell('10231', 'unpaid', '1000')] }],
    ['Block 글자', { cells: [cell('10231', 'block', 'true')] }],
    ['예약 unknown', { cells: [cell('10231', 'rsv', 'unknown')] }],
    ['비고 101자', { cells: [cell('10231', 'note', 'ㄱ'.repeat(101))] }],
    ['값 없음', { cells: [{ chart: '10231', field: 'cash' }] }],
    ['closedAt 빈 글', { closedAt: '' }],
    ['closedAt 숫자', { closedAt: 5 }],
    ['fixed 종류 틀림', { fixed: { late: false, fixed: { '10231': 'x' } } }],
    ['fixed late 글자', { fixed: { late: 'yes', fixed: {} } }],
    ['fixed 표가 배열', { fixed: { late: false, fixed: [] } }],
    ['fixed가 글자', { fixed: 'inj' }],
  ])('AC-1104.3: 받을 수 없는 merge(%s)는 저장 없이 error op merge(ask 실음)', async (_label, extra) => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10231': { cash: 500 } } } } })
    const at = h.mark()
    await h.screen(merge(extra))
    expect(h.since(at)).toEqual([rejected('merge', 7)])
    expect(h.sent).toEqual([])
  })

  it('AC-1104.3: ask가 정수가 아니면 ask 없이 error op merge이고 저장하지 않는다', async () => {
    const h = harness()
    await h.load()
    const at = h.mark()
    await h.screen(merge({ ask: 1.5, cells: [cell('10231', 'cash', 1)] }))
    await h.screen(merge({ ask: '2', cells: [cell('10231', 'cash', 1)] }))
    await h.screen(merge({ ask: undefined, cells: [cell('10231', 'cash', 1)] }))
    expect(h.since(at)).toEqual([rejected('merge'), rejected('merge'), rejected('merge')])
    expect(h.sent).toEqual([])
  })

  it('AC-1104.3: 불러오기 전 merge는 error op merge(ask)', async () => {
    const h = harness()
    await h.screen(merge({ ask: 2 }))
    expect(h.posted).toEqual([rejected('merge', 2)])
  })

  it('AC-1104.3: 마감한 날에도 합친다', async () => {
    const h = harness()
    const closedAt = '2026-11-16T09:30:00.000Z'
    await h.load({ month: { [DAY]: { closedAt, fixed: FIXED, late: false } } })
    await h.screen(merge({ closedAt, fixed: { late: false, fixed: FIXED }, cells: [cell('10232', 'cash', 6000)] }))
    expect(h.saved().sunap[DAY]).toEqual({ closedAt, fixed: FIXED, late: false, edits: { '10232': { cash: 6000 } } })
    await h.ack()
    expect(h.last('ledger')).toMatchObject({ closedAt })
    expect(h.last('ledger').rows[1]).toMatchObject({ cash: 6000, edited: ['cash'] })
    expect(h.last('merged')).toEqual({ type: 'merged', ask: 7, day: DAY, taken: 1 })
  })

  it('AC-1104.3: 서버 closedAt이 null이면 PC 마감이 풀리고 fixed·late는 남으며, 그 뒤 edit을 받는다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { closedAt: '2026-11-16T09:30:00.000Z', fixed: FIXED, late: true } } })
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1 } })
    expect(h.last('error')).toEqual(rejected('edit'))
    await h.screen(merge({ fixed: { late: true, fixed: FIXED } }))
    expect(h.saved().sunap[DAY]).toEqual({ fixed: FIXED, late: true })
    await h.ack()
    expect(h.last('ledger')).toMatchObject({ closedAt: null, late: true })
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1 } })
    expect(h.sent).toHaveLength(2)
    expect(h.saved().sunap[DAY]).toMatchObject({ edits: { '10231': { cash: 1 } }, unsent: { '10231': ['cash'] } })
  })

  it('AC-1104.3: 서버 closedAt이 있으면 PC도 마감으로 적고, 그 뒤 edit은 거절한다', async () => {
    const h = harness()
    await h.load()
    const closedAt = '2026-11-16T10:00:00.000Z'
    await h.screen(merge({ closedAt, fixed: { late: false, fixed: FIXED } }))
    expect(h.saved().sunap[DAY]).toEqual({ closedAt, fixed: FIXED, late: false })
    await h.ack()
    expect(h.last('ledger')).toMatchObject({ closedAt })
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1 } })
    expect(h.last('error')).toEqual(rejected('edit'))
    expect(h.sent).toHaveLength(1)
  })

  it('AC-1104.3: edit과 같은 줄에서 차례대로 한다 — 앞 edit 저장 답 뒤, 그 결과 위에 합치고 아직 안 보낸 칸은 지킨다', async () => {
    const h = harness()
    await h.load()
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1000 } })
    await h.screen(merge({ cells: [cell('10231', 'cash', 2000), cell('10232', 'card', 3000)] }))
    expect(h.sent).toHaveLength(1)
    expect(h.all('merged')).toEqual([])
    await h.ack()
    expect(h.sent).toHaveLength(2)
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10231': { cash: 1000 }, '10232': { card: 3000 } }, unsent: { '10231': ['cash'] } })
    await h.ack()
    expect(h.last('merged')).toEqual({ type: 'merged', ask: 7, day: DAY, taken: 1 })
    expect(h.last('outbox')).toEqual(outbox([cell('10231', 'cash', 1000)]))
    expect(h.last('ledger').rows.map((row) => [row.cash, row.card])).toEqual([
      [1000, 15000],
      [5000, 3000],
      [0, 0],
    ])
  })

  it('AC-1104.3: 합친 값 저장이 실패하면 오류 번호(ask)만 보내고 메모리·PC 저장은 그 전 그대로다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10231': { cash: 500 } } } } })
    const at = h.mark()
    await h.screen(merge({ cells: [cell('10231', 'cash', 900), cell('10232', 'note', '다른 PC')] }))
    await h.ack(false, 'E-STORE-FAILED')
    expect(h.since(at)).toEqual([{ type: 'error', op: 'merge', ask: 7, code: 'E-STORE-FAILED' }])
    await h.screen({ type: 'share-all', ask: 8 })
    expect(h.last('outbox')).toEqual(outbox([cell('10231', 'cash', 500)], { ask: 8 }))
    await h.screen({ type: 'edit', chart: '10233', patch: { pt: true } })
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10231': { cash: 500 }, '10233': { pt: true } }, unsent: { '10233': ['pt'] } })
  })

  it('AC-1104.3: 새 load가 앞서면 기다리던 merge는 ask를 실은 E-BRIDGE-REJECTED로 끝난다', async () => {
    const h = harness()
    await h.load()
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1000 } })
    await h.screen(merge({ ask: 4, cells: [cell('10232', 'card', 3000)] }))
    await h.screen(merge({ ask: 5, cells: [cell('10233', 'card', 3000)] }))
    await h.load()
    expect(h.all('error')).toEqual(expect.arrayContaining([rejected('merge', 4), rejected('merge', 5)]))
    expect(h.all('merged')).toEqual([])
  })

  it('AC-1104.3: 저장 답을 기다리는 사이 새 load가 앞서면 그 merge도 ask를 실은 E-BRIDGE-REJECTED로 끝난다', async () => {
    const h = harness()
    await h.load()
    await h.screen(merge({ ask: 6, cells: [cell('10232', 'card', 3000)] }))
    expect(h.sent).toHaveLength(1)
    await h.load()
    await h.ack()
    expect(h.all('error')).toEqual([rejected('merge', 6)])
    expect(h.all('merged')).toEqual([])
  })
})

// ── AC-1104.4 share-done ─────────────────────────────────────────

describe('AC-1104.4 share-done: 서버가 받은 칸을 unsent에서 뺀다', () => {
  async function edited() {
    const h = harness()
    await h.load()
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1000, note: '보낼 비고' } })
    await h.ack()
    await h.screen({ type: 'edit', chart: '10232', patch: { pt: false } })
    await h.ack()
    return h
  }

  it('AC-1104.4: 지금 날이면 보낸 값과 같은 칸만 unsent에서 빼 저장하고, 저장 답 뒤 outbox를 보낸다(ledger 없음)', async () => {
    const h = await edited()
    const at = h.mark()
    await h.screen({ type: 'share-done', day: DAY, cells: [cell('10231', 'cash', 1000), cell('10231', 'note', '보낼 비고')] })
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10231': { cash: 1000, note: '보낼 비고' }, '10232': { pt: false } }, unsent: { '10232': ['pt'] } })
    expect(h.since(at)).toEqual([])
    await h.ack()
    expect(h.since(at)).toEqual([outbox([cell('10232', 'pt', false)])])
  })

  it('AC-1104.4: 보내는 사이 다시 고친 칸(값이 다름)은 남기고, 바뀐 것이 없으면 저장도 답도 없다', async () => {
    const h = await edited()
    const saves = h.sent.length
    const at = h.mark()
    await h.screen({ type: 'share-done', day: DAY, cells: [cell('10231', 'cash', 999), cell('10233', 'cash', 1)] })
    expect(h.sent).toHaveLength(saves)
    expect(h.since(at)).toEqual([])
  })

  it('AC-1104.4: 모두 받으면 unsent 열쇠를 뺀다', async () => {
    const h = await edited()
    await h.screen({
      type: 'share-done',
      day: DAY,
      cells: [cell('10231', 'cash', 1000), cell('10231', 'note', '보낼 비고'), cell('10232', 'pt', false)],
    })
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10231': { cash: 1000, note: '보낼 비고' }, '10232': { pt: false } } })
    await h.ack()
    expect(h.last('outbox')).toEqual(outbox([]))
  })

  it('AC-1104.4: 다른 날의 share-done·불러오기 전 share-done은 아무것도 하지 않는다', async () => {
    const before = harness()
    await before.screen({ type: 'share-done', day: DAY, cells: [cell('10231', 'cash', 1000)] })
    expect(before.posted).toEqual([])
    const h = await edited()
    const saves = h.sent.length
    const at = h.mark()
    await h.screen({ type: 'share-done', day: OTHER_DAY, cells: [cell('10231', 'cash', 1000)] })
    expect(h.sent).toHaveLength(saves)
    expect(h.since(at)).toEqual([])
  })

  it('AC-1104.4: 칸 모양이 틀린 share-done은 저장 없이 error op share-done', async () => {
    const h = await edited()
    const saves = h.sent.length
    const at = h.mark()
    await h.screen({ type: 'share-done', day: DAY, cells: [{ chart: '10231', field: 'name', value: '가상환자01' }] })
    await h.screen({ type: 'share-done', day: DAY, cells: 'cash' })
    expect(h.since(at)).toEqual([rejected('share-done'), rejected('share-done')])
    expect(h.sent).toHaveLength(saves)
  })

  it('AC-1104.4: 앞 edit 저장이 끝난 뒤 차례대로 하고, 받음 저장이 실패하면 오류 번호만 보내고 unsent는 그대로다', async () => {
    const h = await edited()
    await h.screen({ type: 'edit', chart: '10233', patch: { cash: 3 } })
    await h.screen({ type: 'share-done', day: DAY, cells: [cell('10232', 'pt', false)] })
    const saves = h.sent.length
    await h.ack()
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved().sunap[DAY]?.unsent).toEqual({ '10231': ['cash', 'note'], '10233': ['cash'] })
    const at = h.mark()
    await h.ack(false, 'E-STORE-FAILED')
    expect(h.since(at)).toEqual([{ type: 'error', op: 'share-done', code: 'E-STORE-FAILED' }])
    await h.screen({ type: 'share-all', ask: 1 })
    expect(h.last('outbox').cells).toContainEqual(cell('10232', 'pt', false))
    await h.screen({ type: 'edit', chart: '10233', patch: { cash: 4 } })
    expect(h.saved().sunap[DAY]?.unsent).toEqual({ '10231': ['cash', 'note'], '10232': ['pt'], '10233': ['cash'] })
  })
})

describe('AC-1104.4 다른 날·다시 불러오기 사이에 온 share-done: 그 날을 다시 불러올 때 뺀다', () => {
  // PC A: 그날 현금 6000으로 고침 → 1초 안에 앞 날로 옮김 → 그 사이 서버가 6000을 받고 share-done(그날)이 옴(PC 저장 unsent에는 아직 현금)
  async function movedAway() {
    const h = harness()
    await h.load()
    await h.screen({ type: 'edit', chart: '10232', patch: { cash: 6000 } })
    await h.ack()
    expect(h.last('outbox')).toEqual(outbox([cell('10232', 'cash', 6000)]))
    const pc = h.saved().sunap
    expect(pc[DAY]?.unsent).toEqual({ '10232': ['cash'] })
    await h.load({ day: OTHER_DAY, month: pc })
    const saves = h.sent.length
    const at = h.mark()
    await h.screen({ type: 'share-done', day: DAY, cells: [cell('10232', 'cash', 6000)] })
    // 지금 날이 아니므로 답도 저장도 없다
    expect(h.sent).toHaveLength(saves)
    expect(h.since(at)).toEqual([])
    return { h, pc }
  }

  it('AC-1104.4: 다른 날에 온 share-done은 쥐었다가 그 날을 다시 불러오면 unsent에서 빼 저장하고, 그 뒤 outbox에 옛 값을 다시 싣지 않는다', async () => {
    const { h, pc } = await movedAway()
    const saves = h.sent.length
    const at = h.mark()
    const out = await h.load({ month: pc })
    // 장부는 바로, outbox는 받은 칸을 뺀 저장 답 뒤에
    expect(out.map((message) => message.type)).toEqual(['ledger'])
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved().sunap).toEqual({ [DAY]: { edits: { '10232': { cash: 6000 } } } })
    await h.ack()
    expect(h.since(at).map((message) => message.type)).toEqual(['ledger', 'outbox'])
    expect(h.last('outbox')).toEqual(outbox([]))
    // 한 번 뺐으면 다시 쥐지 않는다: 같은 PC 저장으로 또 열어도 저장 없이 빈 outbox
    const again = await h.load({ month: h.saved().sunap })
    expect(again.map((message) => message.type)).toEqual(['ledger', 'outbox'])
    expect(again[1]).toEqual(outbox([]))
    expect(h.sent).toHaveLength(saves + 1)
  })

  it('AC-1104.4·AC-1104.3: 그 사이 다른 PC B가 서버 값을 7000으로 고쳤으면 다시 연 A는 7000을 받고, 옛 6000을 다시 보내지 않는다', async () => {
    const { h, pc } = await movedAway()
    const from = h.all('outbox').length
    await h.load({ month: pc })
    await h.ack()
    await h.screen(merge({ ask: 9, cells: [cell('10232', 'cash', 7000)] }))
    expect(h.saved().sunap[DAY]).toEqual({ edits: { '10232': { cash: 7000 } } })
    await h.ack()
    expect(h.last('merged')).toEqual({ type: 'merged', ask: 9, day: DAY, taken: 1 })
    expect(h.last('ledger').rows.find((row) => row.chart === '10232')).toMatchObject({ cash: 7000 })
    // 다시 연 뒤 어느 outbox에도 A의 옛 값(6000)이 없다 → 서버는 B의 7000 그대로
    const sentCells = h.all('outbox').slice(from).flatMap((box) => box.cells)
    expect(sentCells).toEqual([])
  })

  it('AC-1104.4·AC-1104.2: 다시 불러올 때 받은 칸 빼기 저장이 실패하면 오류 번호 뒤에 그날 outbox를 그대로 보내고, 다음 불러오기 때 다시 뺀다', async () => {
    const { h, pc } = await movedAway()
    const at = h.mark()
    await h.load({ month: pc })
    await h.ack(false, 'E-STORE-FAILED')
    expect(h.since(at).slice(1)).toEqual([{ type: 'error', op: 'share-done', code: 'E-STORE-FAILED' }, outbox([cell('10232', 'cash', 6000)])])
    const saves = h.sent.length
    await h.load({ month: pc })
    expect(h.sent).toHaveLength(saves + 1)
    expect(h.saved().sunap).toEqual({ [DAY]: { edits: { '10232': { cash: 6000 } } } })
  })

  it('AC-1104.4: 같은 날을 다시 불러와 줄에서 빠진 share-done도 그 불러오기 때 뺀다', async () => {
    const h = harness()
    await h.load()
    await h.screen({ type: 'edit', chart: '10232', patch: { cash: 6000 } })
    await h.ack()
    const pc = h.saved().sunap
    // 다른 칸 저장 답을 기다리는 사이 share-done이 줄에 서고, 그때 [비트에서 다시 불러오기]
    await h.screen({ type: 'edit', chart: '10231', patch: { note: '가' } })
    await h.screen({ type: 'share-done', day: DAY, cells: [cell('10232', 'cash', 6000)] })
    const ledgers = h.all('ledger').length
    await h.load({ month: pc })
    await until(() => h.all('ledger').length > ledgers, '다시 불러온 장부')
    // 앞 날 저장 답(옛 흐름)이 온 뒤 받은 칸을 뺀 그날 값을 저장한다
    await h.ack()
    expect(h.saved().sunap).toEqual({ [DAY]: { edits: { '10232': { cash: 6000 } } } })
    await h.ack()
    expect(h.last('outbox')).toEqual(outbox([]))
  })
})

// ── AC-1104.5 share-all ──────────────────────────────────────────

describe('AC-1104.5 share-all: 앞 일이 끝난 뒤 저장 없이 모든 고친 칸 + 고정값', () => {
  it('AC-1104.5: 앞 edit 저장 답이 온 뒤 outbox(ask, 값 있는 모든 칸 + unsent의 지운 칸, fixed, held)를 보내고 저장하지 않는다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10231': { card: 12000, note: PHONE_NOTE } }, fixed: FIXED, late: false } } })
    await h.screen({ type: 'edit', chart: '10232', patch: { cash: 6000 } })
    await h.screen({ type: 'share-all', ask: 9 })
    expect(h.all('outbox').filter((message) => message.ask === 9)).toEqual([])
    await h.ack()
    await h.screen({ type: 'edit', chart: '10231', patch: { revert: 'card' } })
    await h.screen({ type: 'share-all', ask: 10 })
    const saves = h.sent.length
    await h.ack()
    expect(h.sent).toHaveLength(saves)
    expect(h.all('outbox').find((message) => message.ask === 9)).toEqual(
      // 차례: unsent 차트(10232) 먼저 → 고친 칸 차트(10231)
      outbox([cell('10232', 'cash', 6000), cell('10231', 'card', 12000), cell('10231', 'note', null)], {
        ask: 9,
        fixed: { late: false, fixed: FIXED },
        held: 1,
      }),
    )
    expect(h.last('outbox')).toEqual(
      // 숫자 모양 차트번호 열쇠는 객체가 작은 수 차례로 둔다(unsent 10231 → 10232)
      outbox([cell('10231', 'card', null), cell('10231', 'note', null), cell('10232', 'cash', 6000)], {
        ask: 10,
        fixed: { late: false, fixed: FIXED },
        held: 1,
      }),
    )
  })

  it('AC-1104.5: 고정값이 없으면 fixed는 null이다', async () => {
    const h = harness()
    await h.load()
    const at = h.mark()
    await h.screen({ type: 'share-all', ask: 1 })
    expect(h.since(at)).toEqual([outbox([], { ask: 1 })])
    expect(h.sent).toEqual([])
  })

  it('AC-1104.5: 불러온 날이 없으면 error op share-all(ask), ask가 정수가 아니면 ask 없이', async () => {
    const h = harness()
    await h.screen({ type: 'share-all', ask: 3 })
    await h.screen({ type: 'share-all', ask: 'x' })
    expect(h.posted).toEqual([rejected('share-all', 3), rejected('share-all')])
    await h.load()
    const at = h.mark()
    await h.screen({ type: 'share-all' })
    expect(h.since(at)).toEqual([rejected('share-all')])
  })
})

// ── AC-1104.6 close의 closed에 fixed ──────────────────────────────

describe('AC-1104.6 close: closed에 그날 고정값', () => {
  it('AC-1104.6: 저장 답 뒤 ledger → closed {day, totals, late, fixed} → outbox 차례다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10232': { rsv: 'visit' } }, unsent: { '10232': ['rsv'] } } } })
    const at = h.mark()
    await h.screen({ type: 'close', now: new Date('2026-11-16T18:30:00+09:00').getTime() })
    await h.ack()
    const out = h.since(at)
    expect(out.map((message) => message.type)).toEqual(['ledger', 'closed', 'outbox'])
    expect(out[1]).toMatchObject({ type: 'closed', day: DAY, late: false, fixed: { '10231': 'inj', '10233': 'visit' } })
    expect(Object.keys(out[1]).sort()).toEqual(['day', 'fixed', 'late', 'totals', 'type'])
    expect(out[2]).toEqual(outbox([cell('10232', 'rsv', 'visit')]))
  })

  it('AC-1104.6: 이미 고정값이 있으면 그 값, 장부 줄이 없어 고정값이 비면 {}', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { fixed: { '10231': 'etc' }, late: true } } })
    await h.screen({ type: 'close', now: Date.now() })
    await h.ack()
    expect(h.last('closed')).toMatchObject({ late: true, fixed: { '10231': 'etc' } })
    const empty = harness()
    await empty.load({ reply: { ...REPLY, rows: [], doctors: [] } })
    await empty.screen({ type: 'close', now: new Date('2026-11-16T18:30:00+09:00').getTime() })
    await empty.ack()
    expect(empty.last('closed').fixed).toEqual({})
  })
})

// ── AC-1104.7 화면으로 가는 것 ─────────────────────────────────────

describe('AC-1104.7 outbox·merged에는 차트번호·칸 이름·고친 값·고정값·숫자만', () => {
  it('AC-1104.7: 이름·접수 시각·내원 구분·처방코드·비트 금액·예약 메모·진료의가 글자로 없다', async () => {
    const h = harness()
    await h.load({ month: { [DAY]: { edits: { '10233': { note: '앞서 고침' } } } } })
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 1234, rsv: 'etc', note: '나눠 냄' } })
    await h.ack()
    await h.screen(merge({ cells: [cell('10232', 'card', 4321), cell('10232', 'block', true)] }))
    await h.ack()
    await h.screen({ type: 'share-done', day: DAY, cells: [cell('10231', 'cash', 1234)] })
    await h.ack()
    await h.screen({ type: 'close', now: new Date('2026-11-16T18:30:00+09:00').getTime() })
    await h.ack()
    await h.screen({ type: 'share-all', ask: 2 })
    const shared = h.posted.filter((message) => message.type === 'outbox' || message.type === 'merged')
    expect(shared.length).toBeGreaterThanOrEqual(6)
    for (const message of shared) {
      const text = JSON.stringify(message)
      for (const bad of [/가상환자/, /가상원장/, /D0[12]/, /09:02|09:15|10:40|11:20/, /"(re|new|d90)"/, /MM110|MM301/, /15000|5000|10000/, /주사 오전|경과 오후/, /2026111/]) {
        expect(text).not.toMatch(bad)
      }
      if (message.type === 'merged') expect(Object.keys(message).sort()).toEqual(['ask', 'day', 'taken', 'type'])
      else {
        expect(Object.keys(message).sort()).toEqual(['ask', 'cells', 'day', 'fixed', 'held', 'type'])
        for (const item of message.cells) expect(Object.keys(item).sort()).toEqual(['chart', 'field', 'value'])
        if (message.fixed !== null) expect(Object.keys(message.fixed).sort()).toEqual(['fixed', 'late'])
      }
    }
    // 포트로는 store.save만
    expect(h.sent.every((m) => m.type === 'send' && m.cmd === 'store.save' && typeof m.payload === 'string')).toBe(true)
  })
})

// ── AC-1104.8 마감한 날 ───────────────────────────────────────────

describe('AC-1104.8 마감한 날: edit은 거절, merge·share-done·share-all은 받는다', () => {
  it('AC-1104.8: 마감한 날 edit은 지금처럼 거절하고 merge·share-done·share-all은 받는다', async () => {
    const h = harness()
    const closedAt = '2026-11-16T09:30:00.000Z'
    await h.load({ month: { [DAY]: { closedAt, fixed: FIXED, late: false, edits: { '10231': { cash: 1 } }, unsent: { '10231': ['cash'] } } } })
    await h.screen({ type: 'edit', chart: '10231', patch: { cash: 2 } })
    expect(h.last('error')).toEqual(rejected('edit'))
    expect(h.sent).toEqual([])
    await h.screen({ type: 'share-all', ask: 1 })
    expect(h.last('outbox')).toEqual(outbox([cell('10231', 'cash', 1)], { ask: 1, fixed: { late: false, fixed: FIXED } }))
    await h.screen({ type: 'share-done', day: DAY, cells: [cell('10231', 'cash', 1)] })
    expect(h.saved().sunap[DAY]).toEqual({ closedAt, fixed: FIXED, late: false, edits: { '10231': { cash: 1 } } })
    await h.ack()
    await h.screen(merge({ closedAt, fixed: { late: false, fixed: FIXED }, cells: [cell('10231', 'cash', 1), cell('10233', 'pt', true)] }))
    expect(h.saved().sunap[DAY]).toMatchObject({ closedAt, edits: { '10231': { cash: 1 }, '10233': { pt: true } } })
    await h.ack()
    expect(h.last('merged')).toEqual({ type: 'merged', ask: 7, day: DAY, taken: 1 })
  })
})
