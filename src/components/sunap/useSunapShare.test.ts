// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { loadSunapDay, SunapStorageError, type SunapDay } from '@/lib/storage/sunap'
import { listSunapShare, saveSunapCells, saveSunapFixed, type SunapShareRead } from '@/lib/storage/sunapShare'
import { SUNAP_TOTAL_KEYS, type SunapFixedDay, type SunapShareCell, type SunapTotals } from '@/types/sunap'
import type { SunapLedgerView, SunapOutbox } from '@/workers/sunap/messages'
import { SHARE_POLL_MS, SHARE_PRIVATE_TEXT, SHARE_SAVED_TEXT, SHARE_SEND_MS, useSunapShare } from './useSunapShare'
import type { SunapWorkerApi } from './useSunapWorker'

// 수납일지 함께 보기 화면 훅(spec sunap-share REQ-1105·AC-1107.4, design.md 8-2). 저장 함수·Supabase·Worker 통로는 흉내 낸다
// (실제 Supabase·비트에 붙지 않는다). 차트번호·금액·비고·날짜는 지어낸 값이다.
// 받기 한 번 = listSunapShare + loadSunapDay → (마감 줄이면 onServerDay) → merge → (마감 줄 없으면 onServerDay(null)).
// 보내기 = outbox → 1초 안 saveSunapCells(+saveSunapFixed) → shareDone. 30초마다 받기(가려진 창·받는 중·hold면 건너뜀)

const CLIENT = vi.hoisted(() => ({ fake: 'client' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => CLIENT }))
vi.mock('@/lib/storage/sunapShare', () => ({ listSunapShare: vi.fn(), saveSunapCells: vi.fn(), saveSunapFixed: vi.fn() }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/sunap')>()),
  loadSunapDay: vi.fn(),
}))

let visibility: DocumentVisibilityState = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })

const DAY = '2026-11-16'
const OTHER = '2026-11-17'
const TOTALS = Object.fromEntries(SUNAP_TOTAL_KEYS.map((key) => [key, 0])) as SunapTotals
const CELLS: SunapShareCell[] = [{ chart: '10231', field: 'card', value: 20000 }]
const CELLS2: SunapShareCell[] = [
  { chart: '10231', field: 'card', value: 25000 },
  { chart: '10232', field: 'note', value: '가상 비고' },
]
const FIXED: SunapFixedDay = { late: false, fixed: { '10231': 'none' } }
const CLOSED: SunapDay = { day: DAY, closedAt: '2026-11-16T09:52:00.000Z', late: false, totals: TOTALS }
const EMPTY: SunapShareRead = { cells: [], fixed: null, savedAt: null }
const SENT = { savedAt: '2026-11-16T09:52:30.000Z', blocked: 0 } // 한국 18:52

type ShareWorker = Pick<SunapWorkerApi, 'view' | 'loadedAt' | 'outbox' | 'merge' | 'shareAll' | 'shareDone'>
type FakeApi = {
  view: SunapLedgerView | null
  loadedAt: Date | null
  outbox: SunapOutbox | null
  merge: Mock<ShareWorker['merge']>
  shareAll: Mock<ShareWorker['shareAll']>
  shareDone: Mock<ShareWorker['shareDone']>
}
type Props = { day: string; api: FakeApi; hold: boolean }

const viewOf = (day: string) => ({ day }) as SunapLedgerView

function makeApi(day = DAY): FakeApi {
  return {
    view: viewOf(day),
    loadedAt: new Date('2026-11-16T09:00:00.000Z'),
    outbox: null,
    merge: vi.fn<ShareWorker['merge']>(async () => ({ taken: 0 })),
    shareAll: vi.fn<ShareWorker['shareAll']>(async () => ({ day, cells: [], fixed: null, held: 0 })),
    shareDone: vi.fn<ShareWorker['shareDone']>(),
  }
}

function setup(start: Partial<Props> = {}) {
  const onServerDay = vi.fn()
  const say = vi.fn()
  let current: Props = { day: DAY, api: makeApi(start.day ?? DAY), hold: false, ...start }
  const hook = renderHook((p: Props) => useSunapShare({ ...p, onServerDay, say }), { initialProps: current })
  const update = (next: Partial<Props>) => {
    current = { ...current, ...next }
    hook.rerender(current)
  }
  // Worker가 저절로 보낸 outbox(ask null)가 훅 상태로 들어온 것처럼
  const send = (outbox: SunapOutbox) => update({ api: { ...current.api, outbox } })
  return { hook, onServerDay, say, update, send, api: () => current.api }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve()
  })
const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await settle()
}
const firstCall = (fn: unknown) => (fn as Mock).mock.invocationCallOrder[0]

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  vi.mocked(listSunapShare).mockReset().mockResolvedValue(EMPTY)
  vi.mocked(loadSunapDay).mockReset().mockResolvedValue(null)
  vi.mocked(saveSunapCells).mockReset().mockResolvedValue(SENT)
  vi.mocked(saveSunapFixed).mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AC-1105.2 그날 장부가 불러와지면 바로 받기·합치기', () => {
  it('AC-1105.2: listSunapShare·loadSunapDay를 읽어 merge(cells·closedAt·fixed)하고, 마감 줄은 merge 앞에 넘기며, taken이 others', async () => {
    vi.mocked(listSunapShare).mockResolvedValue({ cells: CELLS, fixed: FIXED, savedAt: '2026-11-16T09:47:00.000Z' })
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED)
    const api = makeApi()
    api.merge.mockResolvedValue({ taken: 2 })
    const { hook, onServerDay } = setup({ api })
    await settle()
    expect(listSunapShare).toHaveBeenCalledWith(CLIENT, DAY)
    expect(loadSunapDay).toHaveBeenCalledWith(CLIENT, DAY)
    expect(api.merge).toHaveBeenCalledTimes(1)
    expect(api.merge).toHaveBeenCalledWith({ day: DAY, cells: CELLS, closedAt: CLOSED.closedAt, fixed: FIXED })
    expect(onServerDay).toHaveBeenCalledTimes(1)
    expect(onServerDay).toHaveBeenCalledWith(CLOSED)
    expect(firstCall(onServerDay)).toBeLessThan(firstCall(api.merge))
    expect(hook.result.current.others).toBe(2)
  })

  it('AC-1105.2: 마감 줄이 없으면 merge가 풀린 뒤에 onServerDay(null)', async () => {
    const api = makeApi()
    const merging = deferred<{ taken: number }>()
    api.merge.mockReturnValueOnce(merging.promise)
    const { onServerDay } = setup({ api })
    await settle()
    expect(api.merge).toHaveBeenCalledWith({ day: DAY, cells: [], closedAt: null, fixed: null })
    expect(onServerDay).not.toHaveBeenCalled()
    merging.resolve({ taken: 0 })
    await settle()
    expect(onServerDay).toHaveBeenCalledTimes(1)
    expect(onServerDay).toHaveBeenCalledWith(null)
  })

  it('AC-1105.2: 다음 불러오기(loadedAt 바뀜) 때 others는 0으로 돌아가고 그 답의 taken이 된다', async () => {
    const api = makeApi()
    api.merge.mockResolvedValueOnce({ taken: 3 })
    const { hook, update } = setup({ api })
    await settle()
    expect(hook.result.current.others).toBe(3)
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    api.merge.mockResolvedValueOnce({ taken: 1 })
    update({ api: { ...api, loadedAt: new Date('2026-11-16T09:05:00.000Z') } })
    expect(hook.result.current.others).toBe(0)
    reading.resolve(EMPTY)
    await settle()
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    expect(hook.result.current.others).toBe(1)
  })

  it('AC-1105.2: 장부가 그 날 것이 아니면(다른 날·아직 없음) 받지도 합치지도 않는다', async () => {
    const api = { ...makeApi(), view: viewOf(OTHER) }
    const { update } = setup({ api })
    await settle()
    update({ api: { ...api, view: null } })
    await settle()
    expect(listSunapShare).not.toHaveBeenCalled()
    expect(api.merge).not.toHaveBeenCalled()
    update({ api: { ...api, view: viewOf(DAY), loadedAt: new Date('2026-11-16T09:06:00.000Z') } })
    await settle()
    expect(api.merge).toHaveBeenCalledTimes(1)
  })

  it('AC-1105.2: 받는 사이 날이 바뀌면 앞 날 답은 합치지 않고 마감 줄도 넘기지 않는다', async () => {
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED)
    const api = makeApi()
    const { hook, update, onServerDay } = setup({ api })
    await settle()
    update({ day: OTHER, api: { ...api, view: null } })
    reading.resolve({ cells: CELLS, fixed: null, savedAt: '2026-11-16T09:47:00.000Z' })
    await settle()
    expect(api.merge).not.toHaveBeenCalled()
    expect(onServerDay).not.toHaveBeenCalled()
    expect(hook.result.current.savedAt).toBeNull()
  })
})

describe('AC-1105.3·AC-1107.4 장부를 보는 동안 30초마다 받기', () => {
  it('AC-1105.3: 30초마다 같은 받기·합치기를 하되 others는 바꾸지 않는다', async () => {
    const api = makeApi()
    api.merge.mockResolvedValueOnce({ taken: 2 }).mockResolvedValue({ taken: 5 })
    const { hook, onServerDay } = setup({ api })
    await settle()
    expect(listSunapShare).toHaveBeenCalledTimes(1)
    await advance(SHARE_POLL_MS - 1)
    expect(listSunapShare).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    expect(loadSunapDay).toHaveBeenCalledTimes(2)
    expect(api.merge).toHaveBeenCalledTimes(2)
    expect(onServerDay).toHaveBeenLastCalledWith(null)
    expect(hook.result.current.others).toBe(2)
    await advance(SHARE_POLL_MS)
    expect(api.merge).toHaveBeenCalledTimes(3)
    expect(hook.result.current.others).toBe(2)
  })

  it('AC-1105.3: 창이 가려져 있으면 건너뛰고, 다시 보이면 바로 받는다', async () => {
    const api = makeApi()
    setup({ api })
    await settle()
    visibility = 'hidden'
    await advance(SHARE_POLL_MS * 2)
    expect(listSunapShare).toHaveBeenCalledTimes(1)
    visibility = 'visible'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await settle()
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    expect(api.merge).toHaveBeenCalledTimes(2)
  })

  it('AC-1105.3: 받기가 진행 중이면 새로 받지 않는다', async () => {
    const api = makeApi()
    setup({ api })
    await settle()
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    await advance(SHARE_POLL_MS)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    await advance(SHARE_POLL_MS)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    reading.resolve(EMPTY)
    await settle()
    await advance(SHARE_POLL_MS)
    expect(listSunapShare).toHaveBeenCalledTimes(3)
  })

  it('AC-1105.3·AC-1107.4: 마감·풀기 중(hold)이면 30초 받기를 하지 않는다', async () => {
    const api = makeApi()
    const { update } = setup({ api })
    await settle()
    update({ hold: true })
    await advance(SHARE_POLL_MS * 2)
    expect(listSunapShare).toHaveBeenCalledTimes(1)
    update({ hold: false })
    await advance(SHARE_POLL_MS)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
  })

  it('AC-1107.4: hold가 켜지기 전에 시작한 받기의 답은 합치지 않고 마감 줄도 넘기지 않는다', async () => {
    const api = makeApi()
    const { update, onServerDay } = setup({ api })
    await settle()
    expect(onServerDay).toHaveBeenCalledTimes(1)
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    vi.mocked(loadSunapDay).mockResolvedValueOnce(CLOSED)
    await advance(SHARE_POLL_MS)
    update({ hold: true })
    reading.resolve(EMPTY)
    await settle()
    expect(api.merge).toHaveBeenCalledTimes(1)
    expect(onServerDay).toHaveBeenCalledTimes(1)
  })

  it('AC-1107.4: hold가 켜졌다 꺼진 뒤에 온 그 전 받기의 답도 버린다(마감 직후 옛 마감 전 답이 PC 마감을 풀지 않음)', async () => {
    const api = makeApi()
    const { update, onServerDay } = setup({ api })
    await settle()
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    await advance(SHARE_POLL_MS)
    update({ hold: true })
    update({ hold: false })
    reading.resolve(EMPTY)
    await settle()
    expect(api.merge).toHaveBeenCalledTimes(1)
    expect(onServerDay).toHaveBeenCalledTimes(1)
  })
})

describe('AC-1105.3·AC-1105.2 배경 받기(첫 받기·30초)와 이 PC 보내기가 겹칠 때', () => {
  // 보내기 전에 읽은 옛 서버 값을 받음(shareDone) 뒤에 합치면 방금 보낸 칸이 다음 받기까지 옛 값으로 되돌아간다
  const OLD: SunapShareRead = { cells: CELLS, fixed: null, savedAt: '2026-11-16T09:47:00.000Z' }
  const NEW: SunapShareRead = { cells: CELLS2, fixed: null, savedAt: SENT.savedAt }
  const mergedCells = (api: FakeApi) => api.merge.mock.calls.map(([input]) => input.cells)

  it('AC-1105.3: 30초 받기가 읽는 사이 보내기가 시작해 끝나면 그 옛 답은 합치지 않고, 다시 읽어 합친다', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    const stale = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(stale.promise).mockResolvedValueOnce(NEW)
    await advance(SHARE_POLL_MS)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(api.shareDone).toHaveBeenCalledWith(DAY, CELLS2)
    stale.resolve(OLD)
    await settle()
    expect(listSunapShare).toHaveBeenCalledTimes(3)
    expect(mergedCells(api)).toEqual([[], CELLS2])
  })

  it('AC-1105.3: 받기 전에 시작한 보내기의 받음이 읽는 사이에 와도 그 옛 답은 합치지 않는다', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    const sending = deferred<{ savedAt: string | null; blocked: number }>()
    vi.mocked(saveSunapCells).mockReturnValueOnce(sending.promise)
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
    const stale = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(stale.promise).mockResolvedValueOnce(NEW)
    await advance(SHARE_POLL_MS - SHARE_SEND_MS)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    sending.resolve(SENT)
    await settle()
    expect(api.shareDone).toHaveBeenCalledWith(DAY, CELLS2)
    stale.resolve(OLD)
    await settle()
    expect(mergedCells(api)).toEqual([[], CELLS2])
  })

  it('AC-1105.3: 다시 읽는 사이에도 보내기가 끝나면 그 받기는 합치지 않고 다음 30초 받기를 기다린다', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    const first = deferred<SunapShareRead>()
    const second = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await advance(SHARE_POLL_MS)
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    first.resolve(OLD)
    await settle()
    expect(listSunapShare).toHaveBeenCalledTimes(3)
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(api.shareDone).toHaveBeenCalledTimes(2)
    second.resolve(OLD)
    await settle()
    expect(listSunapShare).toHaveBeenCalledTimes(3)
    expect(mergedCells(api)).toEqual([[]])
    await advance(SHARE_POLL_MS)
    expect(mergedCells(api)).toEqual([[], []])
  })

  it('AC-1105.2: 첫 받기도 읽는 사이 보내기가 끝나면 옛 답을 버리고 다시 읽어 합치며, others는 그 답의 taken이다', async () => {
    const first = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(first.promise).mockResolvedValueOnce(NEW)
    const api = makeApi()
    api.merge.mockResolvedValue({ taken: 1 })
    const { hook, send } = setup({ api })
    await settle()
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(api.shareDone).toHaveBeenCalledTimes(1)
    first.resolve(OLD)
    await settle()
    expect(mergedCells(api)).toEqual([CELLS2])
    expect(hook.result.current.others).toBe(1)
  })
})

describe('AC-1105.4 고친 칸 보내기', () => {
  it('AC-1105.4: 칸이 있는 outbox를 받으면 1초 안에 saveSunapCells로 보내고, 되면 shareDone(그 날, 보낸 칸)', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS - 1)
    expect(saveSunapCells).not.toHaveBeenCalled()
    await advance(1)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
    expect(saveSunapCells).toHaveBeenCalledWith(CLIENT, DAY, CELLS)
    expect(saveSunapFixed).not.toHaveBeenCalled()
    expect(api.shareDone).toHaveBeenCalledTimes(1)
    expect(api.shareDone).toHaveBeenCalledWith(DAY, CELLS)
  })

  it('AC-1105.4: 칸·고정값이 없는 outbox는 보내지 않는다', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    send({ day: DAY, cells: [], fixed: null, held: 0 })
    await advance(SHARE_SEND_MS * 3)
    expect(saveSunapCells).not.toHaveBeenCalled()
    expect(api.shareDone).not.toHaveBeenCalled()
  })

  it('AC-1105.4: 1초 안에 outbox가 여러 번 오면 가장 새 outbox의 칸을 한 번 보낸다', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(500)
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS - 500)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
    expect(saveSunapCells).toHaveBeenCalledWith(CLIENT, DAY, CELLS2)
    expect(api.shareDone).toHaveBeenCalledWith(DAY, CELLS2)
  })

  it('AC-1105.4: 고정값이 있으면 칸 뒤에 saveSunapFixed로 보내고, 뒤 outbox에 고정값이 없어도 보낼 때까지 쥔다', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    send({ day: DAY, cells: CELLS, fixed: FIXED, held: 0 })
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledWith(CLIENT, DAY, CELLS2)
    expect(saveSunapFixed).toHaveBeenCalledTimes(1)
    expect(saveSunapFixed).toHaveBeenCalledWith(CLIENT, DAY, FIXED)
    expect(firstCall(saveSunapCells)).toBeLessThan(firstCall(saveSunapFixed))
    expect(firstCall(saveSunapFixed)).toBeLessThan(firstCall(api.shareDone))
    // 고정값만 있는 outbox도 보낸다
    send({ day: DAY, cells: [], fixed: { late: true, fixed: {} }, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(saveSunapFixed).toHaveBeenCalledTimes(2)
    expect(saveSunapFixed).toHaveBeenLastCalledWith(CLIENT, DAY, { late: true, fixed: {} })
  })

  it('AC-1105.4: 보내는 중에 새 outbox가 오면 끝난 뒤 한 번 더 보낸다(한 번에 하나씩)', async () => {
    const api = makeApi()
    const { send } = setup({ api })
    await settle()
    const sending = deferred<{ savedAt: string | null; blocked: number }>()
    vi.mocked(saveSunapCells).mockReturnValueOnce(sending.promise)
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS * 2)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
    sending.resolve(SENT)
    await settle()
    expect(saveSunapCells).toHaveBeenCalledTimes(2)
    expect(saveSunapCells).toHaveBeenLastCalledWith(CLIENT, DAY, CELLS2)
    expect(api.shareDone.mock.calls).toEqual([
      [DAY, CELLS],
      [DAY, CELLS2],
    ])
  })

  it('AC-1105.4: 날을 바꿔도 앞 날 보내기는 끝까지 보내고, 그 결과는 지금 날 상태를 바꾸지 않는다', async () => {
    const api = makeApi()
    const { hook, send, update } = setup({ api })
    await settle()
    send({ day: DAY, cells: CELLS, fixed: FIXED, held: 0 })
    update({ day: OTHER, api: { ...api, view: null, outbox: null } })
    expect(hook.result.current.status).toBe('idle')
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledWith(CLIENT, DAY, CELLS)
    expect(saveSunapFixed).toHaveBeenCalledWith(CLIENT, DAY, FIXED)
    expect(api.shareDone).toHaveBeenCalledWith(DAY, CELLS)
    expect(hook.result.current.status).toBe('idle')
    expect(hook.result.current.savedAt).toBeNull()
  })

  it('AC-1105.4: 앞 날 보내기가 실패해도 지금 날은 failed가 아니다', async () => {
    vi.mocked(saveSunapCells).mockRejectedValueOnce(new SunapStorageError('offline'))
    const api = makeApi()
    const { hook, send, update } = setup({ api })
    await settle()
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    update({ day: OTHER, api: { ...api, view: null, outbox: null } })
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
    expect(api.shareDone).not.toHaveBeenCalled()
    expect(hook.result.current.status).toBe('idle')
  })
})

describe('AC-1105.5 상태', () => {
  it('AC-1105.5: 서버에 그날 칸 줄이 없고 보낸 적도 없으면 idle·savedAt null', async () => {
    const { hook } = setup()
    await settle()
    expect(hook.result.current.status).toBe('idle')
    expect(hook.result.current.savedAt).toBeNull()
  })

  it('AC-1105.5: 받기에서 본 updated_at이 있으면 saved이고 savedAt은 그 한국 시각 HH:MM', async () => {
    vi.mocked(listSunapShare).mockResolvedValue({ cells: CELLS, fixed: null, savedAt: '2026-11-16T09:47:00.000Z' })
    const { hook } = setup()
    await settle()
    expect(hook.result.current.status).toBe('saved')
    expect(hook.result.current.savedAt).toBe('18:47')
  })

  it('AC-1105.5: 보낼 칸을 기다리거나 보내는 중이면 saving, 되면 saved(받기·보내기에서 본 가장 늦은 때)', async () => {
    vi.mocked(listSunapShare).mockResolvedValue({ cells: CELLS, fixed: null, savedAt: '2026-11-16T09:47:00.000Z' })
    const { hook, send } = setup()
    await settle()
    const sending = deferred<{ savedAt: string | null; blocked: number }>()
    vi.mocked(saveSunapCells).mockReturnValueOnce(sending.promise)
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    expect(hook.result.current.status).toBe('saving')
    await advance(SHARE_SEND_MS)
    expect(hook.result.current.status).toBe('saving')
    sending.resolve(SENT)
    await settle()
    expect(hook.result.current.status).toBe('saved')
    expect(hook.result.current.savedAt).toBe('18:52')
    // 더 이른 때를 본 받기는 시각을 되돌리지 않는다
    await advance(SHARE_POLL_MS)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    expect(hook.result.current.savedAt).toBe('18:52')
  })

  it('AC-1105.5: 보내기가 실패하면 failed, 저절로 다시 보내는 동안에도 failed, 되면 saved', async () => {
    vi.mocked(saveSunapCells).mockRejectedValueOnce(new SunapStorageError('offline'))
    const { hook, send } = setup()
    await settle()
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(hook.result.current.status).toBe('failed')
    const again = deferred<{ savedAt: string | null; blocked: number }>()
    vi.mocked(saveSunapCells).mockReturnValueOnce(again.promise)
    send({ day: DAY, cells: CELLS2, fixed: null, held: 0 })
    expect(hook.result.current.status).toBe('failed')
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledTimes(2)
    expect(hook.result.current.status).toBe('failed')
    again.resolve({ savedAt: '2026-11-16T09:53:00.000Z', blocked: 0 })
    await settle()
    expect(hook.result.current.status).toBe('saved')
    expect(hook.result.current.savedAt).toBe('18:53')
  })

  it('AC-1105.5: 날이 바뀌면 idle·savedAt null·others 0으로 돌아간다', async () => {
    vi.mocked(listSunapShare).mockResolvedValue({ cells: CELLS, fixed: null, savedAt: '2026-11-16T09:47:00.000Z' })
    const api = makeApi()
    api.merge.mockResolvedValue({ taken: 2 })
    const { hook, update } = setup({ api })
    await settle()
    expect(hook.result.current).toMatchObject({ status: 'saved', savedAt: '18:47', others: 2 })
    update({ day: OTHER, api: { ...api, view: null } })
    expect(hook.result.current).toMatchObject({ status: 'idle', savedAt: null, others: 0 })
  })
})

describe('AC-1105.6 [저장]', () => {
  it('AC-1105.6: save()는 saving이 되고 받기 → merge → shareAll → saveSunapCells → saveSunapFixed → shareDone 차례 뒤 saved와 저장 알림', async () => {
    const api = makeApi()
    const { hook, say } = setup({ api })
    await settle()
    vi.mocked(listSunapShare).mockClear()
    api.merge.mockClear()
    api.shareAll.mockResolvedValue({ day: DAY, cells: CELLS2, fixed: FIXED, held: 0 })
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    let saving!: Promise<void>
    act(() => {
      saving = hook.result.current.save()
    })
    expect(hook.result.current.status).toBe('saving')
    reading.resolve(EMPTY)
    await act(async () => {
      await saving
    })
    expect(listSunapShare).toHaveBeenCalledWith(CLIENT, DAY)
    expect(api.merge).toHaveBeenCalledWith({ day: DAY, cells: [], closedAt: null, fixed: null })
    expect(api.shareAll).toHaveBeenCalledTimes(1)
    expect(saveSunapCells).toHaveBeenCalledWith(CLIENT, DAY, CELLS2)
    expect(saveSunapFixed).toHaveBeenCalledWith(CLIENT, DAY, FIXED)
    expect(api.shareDone).toHaveBeenCalledWith(DAY, CELLS2)
    const order = [listSunapShare, api.merge, api.shareAll, saveSunapCells, saveSunapFixed, api.shareDone].map(firstCall)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(hook.result.current.status).toBe('saved')
    expect(hook.result.current.savedAt).toBe('18:52')
    expect(say).toHaveBeenCalledTimes(1)
    expect(say).toHaveBeenCalledWith(SHARE_SAVED_TEXT)
  })

  it('AC-1105.6: 보내기가 실패하면 failed이고 알림은 없다', async () => {
    const api = makeApi()
    api.shareAll.mockResolvedValue({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    vi.mocked(saveSunapCells).mockRejectedValueOnce(new SunapStorageError('failed'))
    const { hook, say } = setup({ api })
    await settle()
    await act(async () => {
      await hook.result.current.save()
    })
    expect(hook.result.current.status).toBe('failed')
    expect(api.shareDone).not.toHaveBeenCalled()
    expect(say).not.toHaveBeenCalled()
  })

  it('AC-1105.6: 받기·합치기·shareAll이 실패하면 뒤 차례 없이 failed이고 알림은 없다', async () => {
    const api = makeApi()
    const { hook, say } = setup({ api })
    await settle()
    vi.mocked(listSunapShare).mockRejectedValueOnce(new SunapStorageError('offline'))
    await act(async () => {
      await hook.result.current.save()
    })
    expect(hook.result.current.status).toBe('failed')
    expect(api.shareAll).not.toHaveBeenCalled()
    api.merge.mockResolvedValueOnce({ code: 'E-STORE-FAILED' })
    await act(async () => {
      await hook.result.current.save()
    })
    expect(hook.result.current.status).toBe('failed')
    expect(api.shareAll).not.toHaveBeenCalled()
    api.shareAll.mockResolvedValueOnce({ code: 'E-BRIDGE-REJECTED' })
    await act(async () => {
      await hook.result.current.save()
    })
    expect(hook.result.current.status).toBe('failed')
    expect(saveSunapCells).not.toHaveBeenCalled()
    expect(say).not.toHaveBeenCalled()
  })

  it('AC-1105.6: failed여도 [저장] 중에는 saving이고, 되면 saved', async () => {
    vi.mocked(saveSunapCells).mockRejectedValueOnce(new SunapStorageError('offline'))
    const api = makeApi()
    api.shareAll.mockResolvedValue({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    const { hook, send } = setup({ api })
    await settle()
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(hook.result.current.status).toBe('failed')
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    let saving!: Promise<void>
    act(() => {
      saving = hook.result.current.save()
    })
    expect(hook.result.current.status).toBe('saving')
    reading.resolve(EMPTY)
    await act(async () => {
      await saving
    })
    expect(hook.result.current.status).toBe('saved')
  })

  it('AC-1105.6: 이미 저장 중이면 아무것도 하지 않는다', async () => {
    const api = makeApi()
    api.shareAll.mockResolvedValue({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    const { hook } = setup({ api })
    await settle()
    vi.mocked(listSunapShare).mockClear()
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    let first!: Promise<void>
    let second!: Promise<void>
    act(() => {
      first = hook.result.current.save()
      second = hook.result.current.save()
    })
    reading.resolve(EMPTY)
    await act(async () => {
      await Promise.all([first, second])
    })
    expect(listSunapShare).toHaveBeenCalledTimes(1)
    expect(api.shareAll).toHaveBeenCalledTimes(1)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
  })
})

describe('AC-1105.7 개인정보 모양 비고 알림', () => {
  it('AC-1105.7: 저절로 보낸 칸에 개인정보 모양 비고가 있었으면(held > 0) 보내기가 된 뒤 알림', async () => {
    const { send, say } = setup()
    await settle()
    send({ day: DAY, cells: [{ chart: '10231', field: 'note', value: null }], fixed: null, held: 1 })
    await advance(SHARE_SEND_MS)
    expect(say).toHaveBeenCalledTimes(1)
    expect(say).toHaveBeenCalledWith(SHARE_PRIVATE_TEXT)
  })

  it('AC-1105.7: held가 0이거나 보내기가 실패하면 그 알림은 없다', async () => {
    vi.mocked(saveSunapCells).mockResolvedValueOnce(SENT).mockRejectedValueOnce(new SunapStorageError('offline'))
    const { send, say } = setup()
    await settle()
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    send({ day: DAY, cells: [{ chart: '10231', field: 'note', value: null }], fixed: null, held: 1 })
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledTimes(2)
    expect(say).not.toHaveBeenCalled()
  })

  it('AC-1105.7: [저장]으로 보낸 칸에 그런 비고가 있으면 저장 알림만 뜬다', async () => {
    const api = makeApi()
    api.shareAll.mockResolvedValue({ day: DAY, cells: [{ chart: '10231', field: 'note', value: null }], fixed: null, held: 1 })
    const { hook, say } = setup({ api })
    await settle()
    await act(async () => {
      await hook.result.current.save()
    })
    expect(say.mock.calls).toEqual([[SHARE_SAVED_TEXT]])
  })
})

describe('AC-1105.8 마감 전 맞추기 sync()', () => {
  it('AC-1105.8: 기다리던 보내기를 바로 보내고(1초를 기다리지 않음) 받기·합치기를 한 번 한 뒤 참', async () => {
    const api = makeApi()
    const { hook, send } = setup({ api })
    await settle()
    vi.mocked(listSunapShare).mockClear()
    api.merge.mockClear()
    send({ day: DAY, cells: CELLS, fixed: FIXED, held: 0 })
    let result!: boolean
    await act(async () => {
      result = await hook.result.current.sync()
    })
    expect(result).toBe(true)
    expect(saveSunapCells).toHaveBeenCalledWith(CLIENT, DAY, CELLS)
    expect(saveSunapFixed).toHaveBeenCalledWith(CLIENT, DAY, FIXED)
    expect(api.shareDone).toHaveBeenCalledWith(DAY, CELLS)
    expect(listSunapShare).toHaveBeenCalledTimes(1)
    expect(api.merge).toHaveBeenCalledTimes(1)
    expect(firstCall(api.shareDone)).toBeLessThan(firstCall(listSunapShare))
    // 기다리던 타이머는 지웠다: 1초 뒤 다시 보내지 않는다
    await advance(SHARE_SEND_MS)
    expect(saveSunapCells).toHaveBeenCalledTimes(1)
  })

  it('AC-1105.8: 보내는 중이던 칸은 끝날 때까지 기다린 뒤 받는다', async () => {
    const api = makeApi()
    const { hook, send } = setup({ api })
    await settle()
    vi.mocked(listSunapShare).mockClear()
    const sending = deferred<{ savedAt: string | null; blocked: number }>()
    vi.mocked(saveSunapCells).mockReturnValueOnce(sending.promise)
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    let syncing!: Promise<boolean>
    act(() => {
      syncing = hook.result.current.sync()
    })
    await settle()
    expect(listSunapShare).not.toHaveBeenCalled()
    sending.resolve(SENT)
    let result!: boolean
    await act(async () => {
      result = await syncing
    })
    expect(result).toBe(true)
    expect(listSunapShare).toHaveBeenCalledTimes(1)
  })

  it('AC-1105.8: hold와 상관없이 받고, hold가 켜진 뒤 온 답도 합친다', async () => {
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED)
    const api = makeApi()
    const { hook, update, onServerDay } = setup({ api })
    await settle()
    api.merge.mockClear()
    onServerDay.mockClear()
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    let syncing!: Promise<boolean>
    act(() => {
      syncing = hook.result.current.sync()
    })
    update({ hold: true })
    reading.resolve({ cells: CELLS, fixed: FIXED, savedAt: '2026-11-16T09:47:00.000Z' })
    let result!: boolean
    await act(async () => {
      result = await syncing
    })
    expect(result).toBe(true)
    expect(onServerDay).toHaveBeenCalledWith(CLOSED)
    expect(api.merge).toHaveBeenCalledWith({ day: DAY, cells: CELLS, closedAt: CLOSED.closedAt, fixed: FIXED })
  })

  it('AC-1105.8: sync()의 받기는 읽는 사이 보내기가 끝나도 버리지 않고 합친다(지금 그대로)', async () => {
    const api = makeApi()
    const { hook, send } = setup({ api })
    await settle()
    api.merge.mockClear()
    const reading = deferred<SunapShareRead>()
    vi.mocked(listSunapShare).mockReturnValueOnce(reading.promise)
    let syncing!: Promise<boolean>
    act(() => {
      syncing = hook.result.current.sync()
    })
    await settle()
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    await advance(SHARE_SEND_MS)
    expect(api.shareDone).toHaveBeenCalledTimes(1)
    reading.resolve({ cells: CELLS2, fixed: null, savedAt: null })
    let result!: boolean
    await act(async () => {
      result = await syncing
    })
    expect(result).toBe(true)
    expect(listSunapShare).toHaveBeenCalledTimes(2)
    expect(api.merge).toHaveBeenCalledTimes(1)
    expect(api.merge).toHaveBeenCalledWith({ day: DAY, cells: CELLS2, closedAt: null, fixed: null })
  })

  it('AC-1105.8: 보내기·받기·합치기 중 하나라도 실패하면 거짓', async () => {
    const api = makeApi()
    const { hook, send } = setup({ api })
    await settle()
    const run = async () => {
      let result!: boolean
      await act(async () => {
        result = await hook.result.current.sync()
      })
      return result
    }
    vi.mocked(saveSunapCells).mockRejectedValueOnce(new SunapStorageError('offline'))
    send({ day: DAY, cells: CELLS, fixed: null, held: 0 })
    expect(await run()).toBe(false)
    vi.mocked(listSunapShare).mockRejectedValueOnce(new SunapStorageError('offline'))
    expect(await run()).toBe(false)
    api.merge.mockResolvedValueOnce({ code: 'E-STORE-FAILED' })
    expect(await run()).toBe(false)
    expect(await run()).toBe(true)
  })
})
