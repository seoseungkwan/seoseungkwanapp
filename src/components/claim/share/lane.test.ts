import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShareHead, ShareRow } from '@/types/claimShare'
import type { PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { claimChannel } from '../claimLoad'
import { claimShare, type ShareDeps } from './lane'

// 컴퓨터끼리 맞추기의 화면 쪽 차례(specs/claim-share REQ-20604 · REQ-20605): 가짜 Worker · 가짜 통로 · 가짜 서버. 잠긴 글은 뜻 없는 글자다

type Asked<T extends PrecheckFromScreen['type']> = Extract<PrecheckFromScreen, { type: T }>
type Said<T extends PrecheckToScreen['type']> = Extract<PrecheckToScreen, { type: T }>

const HEAD: ShareHead = { kid: 'kid-a', wraps: { '2026-10/1': { iv: 'iv', body: 'body' } } }
const row = (n: number): ShareRow => ({ item: `item${n}`, date: '2026-12-24', iv: `iv${n}`, body: `body${n}` })
const VISIBLE = { from: '2026-12-24', to: '2026-12-24' }
const NOW = Date.parse('2026-12-25T10:00:00+09:00')
const DAY_MS = 86_400_000

function setup() {
  let listen: (event: Event) => void = () => {}
  const posted: PrecheckFromScreen[] = []
  /** Worker의 답. 시험이 바꾼다 */
  const worker = {
    key: (m: Asked<'shareKey'>): Partial<Said<'shareKey'>> => (m.head ? { ok: true, kid: m.head.kid } : { ok: false, start: HEAD }),
    pull: (m: Asked<'sharePull'>): Partial<Said<'sharePull'>> & Record<string, unknown> => ({ ok: true, changed: m.rows.length, push: [] }),
  }
  const emit = (data: object) => listen({ data } as unknown as Event)
  const channel = claimChannel({
    postMessage(message: unknown) {
      const m = message as PrecheckFromScreen
      posted.push(m)
      if (m.type === 'shareKey') queueMicrotask(() => emit({ type: 'shareKey', ask: m.ask, ...worker.key(m) }))
      if (m.type === 'sharePull') queueMicrotask(() => emit({ type: 'sharePull', ask: m.ask, ...worker.pull(m) }))
    },
    addEventListener: (type: string, fn: (event: Event) => void) => void (type === 'message' && (listen = fn)),
  })
  const db = {
    readHead: vi.fn<ShareDeps['db']['readHead']>(async () => ({ ok: true, head: HEAD, at: NOW - DAY_MS })),
    start: vi.fn<ShareDeps['db']['start']>(async (head) => head),
    putWraps: vi.fn<ShareDeps['db']['putWraps']>(async () => true),
    readItems: vi.fn<ShareDeps['db']['readItems']>(async () => ({ ok: true, rows: [], last: null })),
    putItems: vi.fn<ShareDeps['db']['putItems']>(async (_kid, rows) => rows.map(({ item }) => item)),
  }
  const stream = vi.fn(async () => ({ id: 'memos-1', count: 1 }))
  const mine = vi.fn(async () => true)
  const share = claimShare(channel, { db, stream: stream as unknown as ShareDeps['stream'], mine, now: () => NOW })
  channel.startLoad()
  const of = <T extends PrecheckFromScreen['type']>(type: T) => posted.filter((m): m is Asked<T> => m.type === type)
  return { share, channel, worker, db, stream, mine, emit, of }
}
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('맞추기 차례 (REQ-20604)', () => {
  it('AC-20604.1: 머리 → 열쇠 → 기간의 모든 줄 → 합치기 → 올리기 차례다. 바뀐 것이 있으면 알린다', async () => {
    const { share, db, worker, of } = setup()
    db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't1' })
    worker.pull = () => ({ ok: true, changed: 1, push: [row(2)] })
    const seen = vi.fn()
    share.subscribe(seen)
    await share.sync(VISIBLE)
    expect(of('shareKey')).toEqual([expect.objectContaining({ head: HEAD, target: '2026-10', id: null, month: null })])
    expect(db.readItems).toHaveBeenCalledWith(VISIBLE, null)
    expect(of('sharePull')).toEqual([expect.objectContaining({ load: 1, range: VISIBLE, rows: [row(1)], all: true })])
    expect(db.putItems).toHaveBeenCalledWith('kid-a', [row(2)])
    expect(of('sharePushed')).toEqual([{ type: 'sharePushed', ivs: ['iv2'] }])
    expect(seen).toHaveBeenCalled()
    expect(share.snapshot()).toEqual({ failed: false, version: 1 })
  })

  it('AC-20601.3 · AC-20601.5: Worker가 달라는 달의 청구메모를 주고, 새 머리 · 더할 자리를 서버에 둔다. 다른 병원 비트면 시작하지 않는다', async () => {
    const { share, db, worker, stream, of, mine, channel } = setup()
    db.readHead.mockResolvedValue({ ok: true, head: null, at: null })
    const won: ShareHead = { kid: 'kid-b', wraps: HEAD.wraps }
    db.start.mockResolvedValue(won)
    worker.key = (m) => (m.head ? { ok: true, kid: m.head.kid, add: { ...m.head, wraps: { ...m.head.wraps, more: { iv: 'x', body: 'y' } } } } : m.id === null ? { ok: false, need: '2026-10' } : { ok: false, start: HEAD })
    await share.sync(VISIBLE)
    expect(stream.mock.calls).toEqual([['claim.memos', { from: '2026-10-01', to: '2026-10-28' }]])
    expect(of('shareKey').map(({ head, id, month }) => [head, id, month])).toEqual([
      [null, null, null],
      [null, 'memos-1', '2026-10'],
      [won, null, '2026-10'],
    ])
    expect(db.putWraps).toHaveBeenCalledWith(expect.objectContaining({ kid: 'kid-b', wraps: expect.objectContaining({ more: expect.anything() }) }))
    expect(share.snapshot().failed).toBe(false)

    mine.mockResolvedValue(false)
    db.start.mockClear()
    channel.startLoad()
    await share.sync(VISIBLE)
    expect(db.start).not.toHaveBeenCalled()
    expect(share.snapshot().failed).toBe(true)
  })

  it('AC-20601.6: 풀지 못하는 머리는 45일 넘게 그대로일 때만 새로 시작한다. 20일 지난 머리는 풀리면 새로 고친다', async () => {
    const { share, db, worker, channel } = setup()
    worker.key = (m) => (m.head === HEAD ? { ok: false, why: 'key' } : m.head ? { ok: true, kid: m.head.kid } : { ok: false, start: { ...HEAD, kid: 'kid-new' } })
    db.readHead.mockResolvedValue({ ok: true, head: HEAD, at: NOW - 44 * DAY_MS })
    await share.sync(VISIBLE)
    expect(db.start).not.toHaveBeenCalled()
    expect(share.snapshot().failed).toBe(true)
    db.readHead.mockResolvedValue({ ok: true, head: HEAD, at: NOW - 46 * DAY_MS })
    channel.startLoad()
    await share.sync(VISIBLE)
    expect(db.start).toHaveBeenCalledTimes(1)
    expect(share.snapshot().failed).toBe(false)
    expect(db.putWraps).not.toHaveBeenCalled()

    worker.key = (m) => ({ ok: true, kid: m.head!.kid })
    db.readHead.mockResolvedValue({ ok: true, head: HEAD, at: NOW - 21 * DAY_MS })
    channel.startLoad()
    await share.sync(VISIBLE)
    expect(db.putWraps).toHaveBeenCalledWith(HEAD)
  })

  it('AC-20604.4: 다음부터는 새로 바뀐 줄만 읽는다. 고치는 중이라 미룬 줄이 있으면 그 줄부터 다시 읽는다. 새 불러오기는 처음부터다', async () => {
    const { share, db, worker, of, channel } = setup()
    db.readItems.mockResolvedValue({ ok: true, rows: [], last: 't1' })
    await share.sync(VISIBLE)
    worker.pull = () => ({ ok: true, changed: 0, push: [], held: true })
    db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't2' })
    share.hold(() => 'v1')
    await share.sync(VISIBLE)
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, 't1')
    expect(of('sharePull').at(-1)).toMatchObject({ all: false, hold: 'v1' })
    worker.pull = () => ({ ok: true, changed: 0, push: [] })
    await share.sync(VISIBLE)
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, 't1')
    await share.sync(VISIBLE)
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, 't2')
    expect(db.readHead).toHaveBeenCalledTimes(1)
    channel.startLoad()
    await share.sync(VISIBLE)
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, null)
    expect(db.readHead).toHaveBeenCalledTimes(2)
  })

  it('AC-20603.2: Worker가 스스로 내놓은 줄을 올리고 알린다. 열쇠가 없을 때 온 것은 다음 맞추기가 올린다', async () => {
    const { share, db, emit, of } = setup()
    emit({ type: 'sharePush', rows: [row(1)] })
    await flush()
    expect(db.putItems).not.toHaveBeenCalled()
    await share.sync(VISIBLE)
    emit({ type: 'sharePush', rows: [row(1), row(2)] })
    db.putItems.mockResolvedValue(['item1'])
    await flush()
    expect(db.putItems).toHaveBeenCalledWith('kid-a', [row(1), row(2)])
    expect(of('sharePushed')).toEqual([{ type: 'sharePushed', ivs: ['iv1'] }])
    // 못 올린 것이 있으면 다음에 열쇠부터 다시 본다(다른 PC가 새 열쇠로 다시 시작했을 수 있다)
    expect(share.snapshot().failed).toBe(true)
    await share.sync(VISIBLE)
    expect(db.readHead).toHaveBeenCalledTimes(2)
  })
})

describe('안 될 때는 지금처럼 (REQ-20605)', () => {
  it('AC-20605.1: 서버를 못 읽거나 줄을 못 읽으면 던지지 않고 못 맞췄다고 한다. 다시 되면 없어진다', async () => {
    const { share, db, of } = setup()
    db.readHead.mockResolvedValueOnce({ ok: false })
    await share.sync(VISIBLE)
    expect(share.snapshot().failed).toBe(true)
    db.readHead.mockRejectedValueOnce(new Error('가짜'))
    await share.sync(VISIBLE)
    db.readItems.mockResolvedValueOnce({ ok: false })
    await share.sync(VISIBLE)
    expect(share.snapshot().failed).toBe(true)
    expect(of('sharePull')).toEqual([])
    await share.sync(VISIBLE)
    expect(share.snapshot().failed).toBe(false)
  })

  it('AC-20605.1: 3초 넘게 걸리면 기다리지 않고, 뒤에서 마저 맞춘 뒤 알린다. 그사이에는 못 맞췄다고 하지 않는다', async () => {
    const { share, db } = setup()
    let answer = () => {}
    db.readHead.mockReturnValue(new Promise((resolve) => (answer = () => resolve({ ok: true, head: HEAD, at: NOW }))))
    db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't1' })
    const done = vi.fn()
    void share.sync(VISIBLE).then(done)
    await vi.advanceTimersByTimeAsync(2900)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(done).toHaveBeenCalled()
    expect(share.snapshot()).toEqual({ failed: false, version: 0 })
    answer()
    await flush()
    expect(share.snapshot()).toEqual({ failed: false, version: 1 })
  })

  it('AC-20605.1: 답이 영영 없는 서버는 20초 뒤 실패로 보고 다음 맞추기를 막지 않는다', async () => {
    const { share, db } = setup()
    db.readHead.mockReturnValueOnce(new Promise(() => {}))
    void share.sync(VISIBLE)
    await vi.advanceTimersByTimeAsync(20_100)
    expect(share.snapshot().failed).toBe(true)
    await share.sync(VISIBLE)
    expect(share.snapshot().failed).toBe(false)
  })

  it('AC-20605.3: 열쇠를 만들 만큼 지난 메모가 없는 병원은 맞추지 않고 못 맞췄다고 하지도 않는다', async () => {
    const { share, db, worker } = setup()
    db.readHead.mockResolvedValue({ ok: true, head: null, at: null })
    worker.key = () => ({ ok: false, why: 'few' })
    await share.sync(VISIBLE)
    expect(db.readItems).not.toHaveBeenCalled()
    expect(share.snapshot().failed).toBe(false)
  })

  it('AC-20605.1: 서버가 지우는 120일 넘게 지난 날은 맞추지 않는다. 걸친 기간은 그 뒤만 맞춘다', async () => {
    const { share, db } = setup()
    await share.sync({ from: '2026-07-01', to: '2026-08-01' })
    expect(db.readHead).not.toHaveBeenCalled()
    await share.sync({ from: '2026-08-01', to: '2026-09-01' })
    expect(db.readItems).toHaveBeenCalledWith({ from: '2026-08-28', to: '2026-09-01' }, null)
  })

  it('AC-20604.4: 저절로 맞추기는 앞 맞추기가 도는 중이면 쌓이지 않는다', async () => {
    const { share, db } = setup()
    let answer = () => {}
    db.readHead.mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve({ ok: true, head: HEAD, at: NOW }))))
    share.poll(VISIBLE)
    share.poll(VISIBLE)
    share.poll(VISIBLE)
    await flush()
    answer()
    await flush()
    expect(db.readItems).toHaveBeenCalledTimes(1)
  })
})
