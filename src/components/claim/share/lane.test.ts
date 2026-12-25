import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShareHead, SharePush, ShareRow } from '@/types/claimShare'
import type { PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { claimChannel } from '../claimLoad'
import { claimShare, type ShareDeps } from './lane'

// 컴퓨터끼리 맞추기의 화면 쪽 차례(specs/claim-share REQ-20604 · REQ-20605): 가짜 Worker · 가짜 통로 · 가짜 서버. 잠긴 글은 뜻 없는 글자다

type Asked<T extends PrecheckFromScreen['type']> = Extract<PrecheckFromScreen, { type: T }>
type Said<T extends PrecheckToScreen['type']> = Extract<PrecheckToScreen, { type: T }>

const HEAD: ShareHead = { kid: 'kid-a', wraps: { '2026-10/1': { iv: 'iv', body: 'body' } } }
const row = (n: number): ShareRow => ({ item: `item${n}`, date: '2026-12-24', iv: `iv${n}`, body: `body${n}` })
/** 올릴 줄 */
const out = (n: number, date = '2026-12-24'): SharePush => ({ ...row(n), date, prev: null })
const MARK = 'f'.repeat(64)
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
    readRows: vi.fn<ShareDeps['db']['readRows']>(async () => ({ ok: true, rows: [] })),
    putItems: vi.fn<ShareDeps['db']['putItems']>(async (_kid, rows) => ({ ok: true, items: rows.map(({ item }) => item) })),
  }
  const stream = vi.fn(async () => ({ id: 'memos-1', count: 1 }))
  const mark = vi.fn<ShareDeps['mark']>(async () => MARK)
  const clock = { now: NOW }
  const share = claimShare(channel, { db, stream: stream as unknown as ShareDeps['stream'], mark, now: () => clock.now })
  channel.startLoad()
  const of = <T extends PrecheckFromScreen['type']>(type: T) => posted.filter((m): m is Asked<T> => m.type === type)
  return { share, channel, worker, db, stream, mark, clock, emit, of }
}
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('맞추기 차례 (REQ-20604)', () => {
  it('AC-20604.1: 머리 → 열쇠 → 기간의 모든 줄 → 합치기 → 올리기 차례다. 바뀐 것이 있으면 알린다', async () => {
    const { share, db, worker, of } = setup()
    db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't1' })
    worker.pull = () => ({ ok: true, changed: 1, push: [out(2)] })
    const seen = vi.fn()
    share.subscribe(seen)
    await share.sync(VISIBLE)
    expect(of('shareKey')).toEqual([expect.objectContaining({ head: HEAD, target: '2026-10', id: null, month: null })])
    expect(db.readItems).toHaveBeenCalledWith(VISIBLE, null, false)
    expect(of('sharePull')).toEqual([expect.objectContaining({ load: 1, range: VISIBLE, rows: [row(1)], all: true })])
    expect(db.putItems).toHaveBeenCalledWith('kid-a', [out(2)])
    expect(of('sharePushed')).toEqual([{ type: 'sharePushed', ivs: ['iv2'], dropped: [] }])
    expect(seen).toHaveBeenCalled()
    expect(share.snapshot()).toEqual({ failed: false, version: 1 })
  })

  it('AC-20601.3 · AC-20601.5: Worker가 달라는 달의 청구메모를 주고, 새 머리 · 더할 자리를 서버에 둔다. 다른 병원 비트면 시작하지 않는다', async () => {
    const { share, db, worker, stream, of, mark, channel } = setup()
    db.readHead.mockResolvedValue({ ok: true, head: null, at: null })
    const won: ShareHead = { kid: 'kid-b', wraps: HEAD.wraps }
    db.start.mockResolvedValue(won)
    worker.key = (m) => (m.head ? { ok: true, kid: m.head.kid, add: { ...m.head, wraps: { ...m.head.wraps, more: { iv: 'x', body: 'y' } } } } : m.id === null ? { ok: false, need: '2026-10' } : { ok: false, start: HEAD })
    await share.sync(VISIBLE)
    expect(stream.mock.calls).toEqual([['claim.memos', { from: '2026-10-01', to: '2026-10-28' }]])
    expect(db.start).toHaveBeenCalledWith(HEAD, MARK)
    expect(of('shareKey').map(({ head, id, month }) => [head, id, month])).toEqual([
      [null, null, null],
      [null, 'memos-1', '2026-10'],
      [won, null, '2026-10'],
    ])
    expect(db.putWraps).toHaveBeenCalledWith(expect.objectContaining({ kid: 'kid-b', wraps: expect.objectContaining({ more: expect.anything() }) }))
    expect(share.snapshot().failed).toBe(false)

    mark.mockResolvedValue(null)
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
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, 't1', false)
    expect(of('sharePull').at(-1)).toMatchObject({ all: false, hold: 'v1' })
    worker.pull = () => ({ ok: true, changed: 0, push: [] })
    await share.sync(VISIBLE)
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, 't1', false)
    await share.sync(VISIBLE)
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, 't2', false)
    expect(db.readHead).toHaveBeenCalledTimes(1)
    channel.startLoad()
    await share.sync(VISIBLE)
    expect(db.readItems).toHaveBeenLastCalledWith(VISIBLE, null, false)
    expect(db.readHead).toHaveBeenCalledTimes(2)
  })

  it('AC-20604.4: 겹쳐 읽어도 새 줄이 없고 10초가 지났으면 그 뒤의 줄만 읽는다. 새 줄이 오면 다시 겹쳐 읽는다', async () => {
    const { share, db, clock } = setup()
    db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't1' })
    const settled = async (seconds: number) => {
      clock.now += seconds * 1000
      await share.sync(VISIBLE)
      return db.readItems.mock.lastCall!.slice(1)
    }
    expect(await settled(0)).toEqual([null, false])
    expect(await settled(1)).toEqual(['t1', false]) // 바로 뒤: 늦게 끝난 저장이 있을 수 있다
    expect(await settled(20)).toEqual(['t1', false])
    expect(await settled(20)).toEqual(['t1', true])
    db.readItems.mockResolvedValue({ ok: true, rows: [row(2)], last: 't2' })
    expect(await settled(20)).toEqual(['t1', true])
    expect(await settled(20)).toEqual(['t2', false])
  })

  it('AC-20603.9: 그새 다른 PC가 바꿔 못 올린 줄이 있으면 모든 줄을 다시 받아 합치고 올린다. 세 번 안에 안 되면 못 맞췄다고 한다', async () => {
    const { share, db, worker, of } = setup()
    db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't1' })
    worker.pull = () => ({ ok: true, changed: 0, push: [out(1), out(2)] })
    db.putItems.mockResolvedValueOnce({ ok: true, items: ['item2'] })
    await share.sync(VISIBLE)
    expect(of('sharePushed')).toEqual([
      { type: 'sharePushed', ivs: ['iv2'], dropped: ['iv1'] },
      { type: 'sharePushed', ivs: ['iv1', 'iv2'], dropped: [] },
    ])
    expect(db.readItems.mock.calls.map((call) => call[1])).toEqual([null, null])
    expect(db.readHead).toHaveBeenCalledTimes(1)
    expect(share.snapshot().failed).toBe(false)
    db.putItems.mockClear()
    db.putItems.mockResolvedValue({ ok: true, items: [] })
    await share.sync(VISIBLE)
    expect(db.putItems).toHaveBeenCalledTimes(3)
    expect(share.snapshot().failed).toBe(true)
  })

  it('AC-20603.9: 못 올린 줄이 그 기간에 없으면(비트에서 진료일이 바뀜) 번호로 읽어 함께 합친다', async () => {
    const { share, db, worker, of } = setup()
    const far: ShareRow = { ...row(7), date: '2026-12-20' }
    db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't1' })
    db.readRows.mockResolvedValue({ ok: true, rows: [far] })
    worker.pull = (m) => ({ ok: true, changed: 0, push: m.rows.length === 1 ? [out(1), out(7)] : [] })
    db.putItems.mockResolvedValueOnce({ ok: true, items: [] })
    await share.sync(VISIBLE)
    expect(db.readRows.mock.calls).toEqual([[['item7']]])
    expect(of('sharePull').map((m) => m.rows)).toEqual([[row(1)], [row(1), far]])
    expect(share.snapshot().failed).toBe(false)
    db.readRows.mockResolvedValue({ ok: false })
    db.putItems.mockResolvedValueOnce({ ok: true, items: [] })
    worker.pull = () => ({ ok: true, changed: 0, push: [out(7)] })
    await share.sync(VISIBLE)
    expect(share.snapshot().failed).toBe(true)
  })

  it('AC-20603.9: 스스로 올리다 그새 바뀐 줄을 만나도 바로 다시 맞춘다', async () => {
    const { share, db, emit, of } = setup()
    await share.sync(VISIBLE)
    db.putItems.mockResolvedValueOnce({ ok: true, items: [] })
    emit({ type: 'sharePush', rows: [out(1)] })
    await flush()
    expect(of('sharePushed')).toEqual([{ type: 'sharePushed', ivs: [], dropped: ['iv1'] }])
    expect(of('sharePull')).toHaveLength(2)
    expect(of('sharePull').at(-1)).toMatchObject({ all: true, range: VISIBLE })
    expect(share.snapshot().failed).toBe(false)
  })

  it('AC-20603.2 · AC-20605.2: Worker가 스스로 내놓은 줄을 올리고 알린다. 열쇠가 없을 때 온 것은 다음 맞추기가 올린다', async () => {
    const { share, db, emit, of } = setup()
    emit({ type: 'sharePush', rows: [out(1)] })
    await flush()
    expect(db.putItems).not.toHaveBeenCalled()
    expect(of('sharePushed')).toEqual([{ type: 'sharePushed', ivs: [], dropped: ['iv1'] }])
    await share.sync(VISIBLE)
    emit({ type: 'sharePush', rows: [out(1), out(2)] })
    db.putItems.mockResolvedValue({ ok: false, items: ['item1'] })
    await flush()
    expect(db.putItems).toHaveBeenCalledWith('kid-a', [out(1), out(2)])
    expect(of('sharePushed').at(-1)).toEqual({ type: 'sharePushed', ivs: ['iv1'], dropped: ['iv2'] })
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

  it('AC-20605.4: 서버가 지우는 120일 넘게 지난 날은 읽지도 올리지도 않는다. 120일째 날까지는 맞춘다', async () => {
    const { share, db, emit, of } = setup() // 오늘 2026-12-25 → 120일째 날은 2026-08-27
    await share.sync({ from: '2026-07-01', to: '2026-08-26' })
    expect(db.readHead).not.toHaveBeenCalled()
    await share.sync({ from: '2026-08-01', to: '2026-09-01' })
    expect(db.readItems).toHaveBeenCalledWith({ from: '2026-08-27', to: '2026-09-01' }, null, false)
    await share.sync({ from: '2026-08-27', to: '2026-08-27' })
    expect(db.readItems).toHaveBeenLastCalledWith({ from: '2026-08-27', to: '2026-08-27' }, null, false)
    emit({ type: 'sharePush', rows: [out(1, '2026-08-26'), out(2, '2026-08-27'), out(3, '2026-08-28')] })
    await flush()
    expect(db.putItems).toHaveBeenCalledWith('kid-a', [out(2, '2026-08-27'), out(3, '2026-08-28')])
    expect(of('sharePushed').at(-1)).toEqual({ type: 'sharePushed', ivs: ['iv2', 'iv3'], dropped: ['iv1'] })
    expect(share.snapshot().failed).toBe(false)
  })

  it('AC-20605.5: 도우미에 물어도 열쇠를 못 얻었으면 저절로 맞추기는 5분 쉰다. 새 불러오기 · [비트에 입력]은 바로 다시 해 본다', async () => {
    const { share, db, stream, mark, clock, channel, worker } = setup()
    const poll = async (seconds: number) => {
      clock.now += seconds * 1000
      share.poll(VISIBLE)
      await flush()
    }
    // 묶인 비트가 없는 병원: 서버가 거절한다
    db.readHead.mockResolvedValue({ ok: true, head: null, at: null })
    db.start.mockResolvedValue(null)
    await share.sync(VISIBLE)
    expect(share.snapshot().failed).toBe(true)
    for (let n = 0; n < 9; n++) await poll(20)
    expect(mark).toHaveBeenCalledTimes(1)
    await share.sync(VISIBLE)
    expect(mark).toHaveBeenCalledTimes(2)
    await poll(299)
    expect(mark).toHaveBeenCalledTimes(2)
    await poll(2)
    expect(mark).toHaveBeenCalledTimes(3)
    channel.startLoad()
    await poll(1)
    expect(mark).toHaveBeenCalledTimes(4)
    // 지난 청구메모를 못 쓰는 병원: 한 달치를 되풀이해 읽지 않는다
    db.readHead.mockResolvedValue({ ok: true, head: HEAD, at: NOW })
    worker.key = (m) => (m.id ? { ok: false, why: 'bad' } : { ok: false, need: '2026-10' })
    channel.startLoad()
    for (let n = 0; n < 9; n++) await poll(20)
    expect(stream).toHaveBeenCalledTimes(1)
    // 되면 맞춘다. 그 뒤 올리기가 끊겨도 쉬지 않는다
    worker.key = (m) => ({ ok: true, kid: m.head!.kid })
    await share.sync(VISIBLE)
    expect(share.snapshot().failed).toBe(false)
    db.readItems.mockClear()
    worker.pull = () => ({ ok: true, changed: 0, push: [out(1)] })
    db.putItems.mockResolvedValueOnce({ ok: false, items: [] })
    await poll(20)
    await poll(20)
    expect(db.readItems).toHaveBeenCalledTimes(2)
  })

  it('AC-20605.1: 서버만 끊긴 것이면 저절로 맞추기가 20초 뒤 바로 다시 해 본다', async () => {
    const { share, db } = setup()
    db.readHead.mockResolvedValueOnce({ ok: false })
    await share.sync(VISIBLE)
    share.poll(VISIBLE)
    await flush()
    expect(share.snapshot().failed).toBe(false)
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
