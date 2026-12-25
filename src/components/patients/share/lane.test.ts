import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ShareHead, SharePush, ShareRow } from '@/types/claimShare'
import type { PatientsScreenMessage, PatientsWorkerMessage } from '@/types/patients'
import type { PatientsWorkerHandle } from '../usePatientsWorker'
import { contactShare, type ContactShareDeps } from './lane'

// 연락 표시 맞추기의 화면 쪽 차례(specs/account-share REQ-20901 · REQ-20902): 가짜 Worker · 가짜 통로 · 가짜 서버. 잠긴 글은 뜻 없는 글자다

type Asked<T extends PatientsScreenMessage['type']> = Extract<PatientsScreenMessage, { type: T }>
type Said<T extends PatientsWorkerMessage['type']> = Extract<PatientsWorkerMessage, { type: T }>
const HEAD: ShareHead = { kid: 'kid-a', wraps: { '2026-10/1': { iv: 'iv', body: 'body' } } }
const row = (n: number): ShareRow => ({ item: `item${n}`, date: '2026-12-24', iv: `iv${n}`, body: `body${n}` })
const out = (n: number): SharePush => ({ ...row(n), prev: null })
const NOW = Date.parse('2026-12-25T10:00:00+09:00')
const RANGE = { from: '2026-08-27', to: '2027-01-24' }

function setup() {
  const listeners = new Set<(event: Event) => void>()
  const posted: PatientsScreenMessage[] = []
  const answer = {
    key: (m: Asked<'share-key'>): Partial<Said<'share-key'>> | null => (m.head ? { ok: true, kid: m.head.kid } : { ok: false, start: HEAD }),
    pull: (m: Asked<'share-pull'>): Record<string, unknown> | null => ({ ok: true, changed: m.rows.length, push: [] }),
  }
  const emit = (data: object) => listeners.forEach((fn) => fn({ data } as unknown as Event))
  const worker: PatientsWorkerHandle = {
    postMessage(message: unknown) {
      const m = message as PatientsScreenMessage
      posted.push(m)
      const said = m.type === 'share-key' ? answer.key(m) : m.type === 'share-pull' ? answer.pull(m) : null
      if (said) queueMicrotask(() => emit({ type: m.type, ask: (m as { ask: number }).ask, ...said }))
    },
    addEventListener: (type, fn) => void (type === 'message' && listeners.add(fn)),
    removeEventListener: (_type, fn) => void listeners.delete(fn),
  }
  const db = {
    readHead: vi.fn<ContactShareDeps['db']['readHead']>(async () => ({ ok: true, head: HEAD, at: NOW })),
    start: vi.fn<ContactShareDeps['db']['start']>(async (head) => head),
    putWraps: vi.fn<ContactShareDeps['db']['putWraps']>(async () => true),
    readItems: vi.fn<ContactShareDeps['db']['readItems']>(async () => ({ ok: true, rows: [], last: null })),
    putItems: vi.fn<ContactShareDeps['db']['putItems']>(async (_kid, rows) => ({ ok: true, items: rows.map(({ item }) => item) })),
  }
  const memos = vi.fn<ContactShareDeps['memos']>(async () => 'memos-1')
  const clock = { now: NOW }
  const deps: ContactShareDeps = { db, memos, mark: async () => 'f'.repeat(64), now: () => clock.now }
  const share = contactShare(worker, deps)
  const stop = share.listen()
  const of = <T extends PatientsScreenMessage['type']>(type: T) => posted.filter((m): m is Asked<T> => m.type === type)
  return { share, stop, listeners, worker, deps, answer, db, memos, clock, emit, posted, of }
}
const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('AC-20901.1: 켜기를 먼저 알리고, 머리 → 열쇠 → 120일치 줄 → 합치기 → 올리기 차례다. 다음에는 새 줄만 읽는다. Worker 하나에 차례 하나다', async () => {
  const { share, worker, deps, db, answer, posted, of } = setup()
  expect(posted).toEqual([{ type: 'share-on' }])
  expect(contactShare(worker, deps)).toBe(share)
  db.readItems.mockResolvedValue({ ok: true, rows: [row(1)], last: 't1' })
  answer.pull = () => ({ ok: true, changed: 1, push: [out(2)] })
  share.open()
  await flush()
  expect(of('share-key')).toEqual([expect.objectContaining({ head: HEAD, target: '2026-10', id: null, month: null })])
  expect(db.readItems).toHaveBeenCalledWith(RANGE, null, false)
  expect(of('share-pull')).toEqual([expect.objectContaining({ rows: [row(1)], all: true })])
  expect(db.putItems).toHaveBeenCalledWith('kid-a', [out(2)])
  expect(of('share-pushed')).toEqual([{ type: 'share-pushed', ivs: ['iv2'], dropped: [] }])
  answer.pull = () => ({ ok: true, changed: 0, push: [] })
  share.poll()
  await flush()
  expect(db.readItems).toHaveBeenLastCalledWith(RANGE, 't1', false)
  expect(of('share-pull').at(-1)).toMatchObject({ all: false })
  expect(db.readHead).toHaveBeenCalledTimes(1)
  // [다시 불러오기] 뒤에는 모두 다시 받는다
  share.open()
  await flush()
  expect(db.readItems).toHaveBeenLastCalledWith(RANGE, null, false)
  expect(share.failed()).toBe(false)
})

it('AC-20901.1: Worker가 스스로 내놓은 줄을 올리고, 그새 바뀐 줄이면 모두 다시 받아 합쳐 올린다. 세 번 안 되면 못 맞춘 것이다', async () => {
  const { share, db, answer, emit, of } = setup()
  share.open()
  await flush()
  emit({ type: 'share-push', rows: [out(1)] })
  await flush()
  expect(db.putItems).toHaveBeenLastCalledWith('kid-a', [out(1)])
  expect(db.readItems).toHaveBeenCalledTimes(1)

  db.putItems.mockResolvedValueOnce({ ok: true, items: [] })
  emit({ type: 'share-push', rows: [out(2)] })
  await flush()
  expect(of('share-pushed').at(-1)).toEqual({ type: 'share-pushed', ivs: [], dropped: ['iv2'] })
  expect(db.readItems).toHaveBeenCalledTimes(2)
  expect(share.failed()).toBe(false)

  db.putItems.mockResolvedValue({ ok: true, items: [] })
  answer.pull = () => ({ ok: true, changed: 0, push: [out(3)] })
  share.poll()
  await flush()
  expect(db.readItems).toHaveBeenCalledTimes(5)
  expect(share.failed()).toBe(true)
})

it('AC-20901.7: 서버가 안 되거나 답이 없으면 던지지 않고 못 맞춤만 알리고, 되면 저절로 없어진다. Worker가 저장을 못 읽었으면 알리지 않는다', async () => {
  const { share, db, answer } = setup()
  const seen = vi.fn()
  share.subscribe(seen)
  db.readHead.mockResolvedValueOnce({ ok: false })
  share.open()
  await flush()
  expect(share.failed()).toBe(true)
  expect(seen).toHaveBeenCalledTimes(1)
  share.poll()
  await flush()
  expect(share.failed()).toBe(false)
  answer.pull = () => ({ ok: false, why: 'store' })
  share.poll()
  await flush()
  expect(share.failed()).toBe(false)
  // 받은 것을 도우미에 저장하지 못했거나 Worker가 답하지 않으면 다른 PC의 표시가 안 보이는 것이다: 명단이 모르는 일이라 알린다
  answer.pull = () => ({ ok: false, why: 'save' })
  share.poll()
  await flush()
  expect(share.failed()).toBe(true)
  answer.pull = () => ({ ok: true, changed: 0, push: [] })
  share.poll()
  await flush()
  expect(share.failed()).toBe(false)
  answer.pull = () => null
  share.poll()
  await vi.advanceTimersByTimeAsync(90_000)
  expect(share.failed()).toBe(true)
  answer.pull = () => ({ ok: true, changed: 0, push: [] })
  share.poll()
  await flush()
  expect(share.failed()).toBe(false)
  db.readItems.mockReturnValueOnce(new Promise(() => {}))
  share.poll()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(share.failed()).toBe(true)
  // 올리기가 안 되면 다음에 머리부터 다시 본다(다른 PC가 새 열쇠로 다시 시작했을 수 있다)
  answer.pull = () => ({ ok: true, changed: 0, push: [out(1)] })
  db.putItems.mockResolvedValueOnce({ ok: false, items: [] })
  share.poll()
  await flush()
  expect(share.failed()).toBe(true)
  const heads = db.readHead.mock.calls.length
  share.poll()
  await flush()
  expect(db.readHead).toHaveBeenCalledTimes(heads + 1)
  expect(share.failed()).toBe(false)
})

it('AC-20901.7: 지난 메모가 거의 없는 병원은 알리지 않고, 열쇠를 못 얻으면 5분 쉰다. 다시 열면 바로 묻는다', async () => {
  const { share, db, answer, memos, clock } = setup()
  db.readHead.mockResolvedValue({ ok: true, head: null, at: null })
  answer.key = (m) => (m.id === null ? { ok: false, need: '2026-10' } : { ok: false, why: 'few' })
  share.open()
  await flush()
  expect(memos.mock.calls).toEqual([[{ from: '2026-10-01', to: '2026-10-28' }]])
  expect(share.failed()).toBe(false)
  expect(db.readItems).not.toHaveBeenCalled()
  share.poll()
  await flush()
  expect(memos).toHaveBeenCalledTimes(1)
  clock.now += 5 * 60_000
  share.poll()
  await flush()
  expect(memos).toHaveBeenCalledTimes(2)
  share.open()
  await flush()
  expect(memos).toHaveBeenCalledTimes(3)
})

it('AC-20901.7: 화면이 사라지면 듣기를 그치고 기다리던 답을 놓는다. 다시 뜨면 처음부터 맞춘다', async () => {
  const { share, stop, listeners, db, answer, of } = setup()
  const reply = answer.key
  answer.key = () => null
  share.open()
  await flush()
  stop()
  await flush()
  expect(listeners.size).toBe(0)
  expect(share.failed()).toBe(false)
  answer.key = reply
  share.listen()
  share.open()
  await flush()
  expect(db.readItems).toHaveBeenCalledTimes(1)
  expect(of('share-pull')).toHaveLength(1)
})

it('AC-20902.3 · AC-20901.7: 그친 뒤에는 기다리던 차례도 서버에 올리거나 Worker에 묻지 않는다. 다시 뜨면 막힌 것 없이 바로 맞춘다', async () => {
  const { share, stop, db, emit, of } = setup()
  share.open()
  await flush()
  let give!: (value: Awaited<ReturnType<ContactShareDeps['db']['readItems']>>) => void
  db.readItems.mockReturnValueOnce(new Promise((resolve) => (give = resolve)))
  share.poll()
  await flush()
  emit({ type: 'share-push', rows: [out(1)] })
  stop()
  const asked = of('share-pull').length
  give({ ok: true, rows: [row(2)], last: 't1' })
  await flush()
  expect(db.putItems).not.toHaveBeenCalled()
  expect(of('share-pull')).toHaveLength(asked)
  share.listen()
  share.open()
  await flush()
  expect(of('share-pull')).toHaveLength(asked + 1)
  expect(share.failed()).toBe(false)
})
