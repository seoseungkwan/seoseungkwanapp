import { afterEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import type { CheckSettings, ClaimView, PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { emptyState } from '@/lib/precheck/memo/autoState'
import type { BuildResult, TuneResult } from '@/types/memoAuto'
import {
  askMemoAutoBuild,
  askMemoAutoTune,
  claimChannel,
  MEMO_AUTO_WAIT,
  pressClaimLoad,
  runClaimCheck,
  runClaimExcel,
  runClaimLoad,
  reloadStore, rereadStore,
  runMemoReload,
  sendMemoAutoOn,
  whileWorking,
  type KeptClaim,
  type LoadStep,
} from './claimLoad'

// 화면이 Worker에 보내는 차례(약속 전문: types/precheck.ts PrecheckFromScreen, design.md 6-2). 가짜 통로·가짜 Worker로 본다

type Listener = (event: Event) => void

function fakeWorker() {
  const listeners = new Map<string, Set<Listener>>()
  const posted: PrecheckFromScreen[] = []
  const log: string[] = []
  return {
    posted,
    log,
    postMessage(message: unknown) {
      posted.push(message as PrecheckFromScreen)
      log.push(`post ${(message as { type: string }).type}`)
    },
    addEventListener(type: string, fn: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    emit(data: PrecheckToScreen) {
      for (const fn of listeners.get('message') ?? []) fn({ data } as unknown as Event)
    },
    fire(type: 'error' | 'messageerror') {
      for (const fn of listeners.get(type) ?? []) fn(new Event(type))
    },
  }
}
type Fake = ReturnType<typeof fakeWorker>

/** 부를 때마다 약속을 하나 만들어 시험이 끝낸다 */
function fakeStream(worker: Fake) {
  const calls: { cmd: string; args: unknown; resolve(id: string): void; reject(code: string): void }[] = []
  const stream = vi.fn((cmd: string, args: unknown) => {
    worker.log.push(`stream ${cmd}`)
    return new Promise<{ id: string; count: number }>((resolve, reject) => {
      calls.push({ cmd, args, resolve: (id) => resolve({ id, count: 1 }), reject: (code) => reject(new BridgeError(code)) })
    })
  })
  return { stream: stream as unknown as Parameters<typeof runClaimLoad>[1], calls }
}

const tick = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}
const DAY = { from: '2026-10-28', to: '2026-10-28' }
const SETTINGS: CheckSettings = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: null, dxLinks: [] }
const VIEW = { visits: [] } as unknown as ClaimView

/** 불러오기를 시작하고 차례대로 답을 줄 도구 */
function start(worker = fakeWorker(), visible = DAY) {
  const channel = claimChannel(worker)
  const { stream, calls } = fakeStream(worker)
  const steps: LoadStep[] = []
  const result = runClaimLoad(channel, stream, visible, (step) => steps.push(step))
  return { worker, channel, stream, calls, steps, result }
}
const posted = (worker: Fake, type: string) => worker.posted.filter((m) => m.type === type)
const monthOk = (id: string, load: number): PrecheckToScreen => ({ type: 'month', id, load, ok: true, visits: 3, months: ['2026-10'] })
const partOk = (part: 'memos' | 'store', id: string, load: number): PrecheckToScreen => ({ type: 'loadPart', part, id, load, ok: true })

describe('AC-013.12 번호는 Worker 하나에 하나', () => {
  it('AC-013.12: 같은 Worker면 같은 번호 칸이라 화면을 다시 그려도 번호가 되풀이되지 않는다', () => {
    const worker = fakeWorker()
    const first = claimChannel(worker).startLoad()
    const again = claimChannel(worker).startLoad()
    expect(claimChannel(worker)).toBe(claimChannel(worker))
    expect(again).toBeGreaterThan(first)
    expect(worker.posted).toEqual([
      { type: 'loadStart', load: first },
      { type: 'loadStart', load: again },
    ])
  })

  it('AC-20701.4: 저절로 하던 점검이 비키며 남긴 것의 주인은 새 불러오기를 시작하면 지워진다', () => {
    const channel = claimChannel(fakeWorker())
    const left = { owner: { user: 'u', institution: 'i' }, visible: { from: '2026-12-24', to: '2026-12-24' } }
    channel.drop({ keepEdits: true })
    channel.keepLeft(left)
    expect(channel.left()).toEqual(left)
    channel.startLoad({ keepEdits: true })
    expect(channel.left()).toBeNull()
  })

  it('AC-19107.1: 폰이 부른 다시 읽기(keepChoices)와 그 멈추기는 맡긴 입력 결과를 남긴다. PC 불러오기는 지금처럼 지운다', () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const result = { status: 'finished' } as unknown as NonNullable<ReturnType<typeof channel.keptMemo>>['result']
    const bit = {} as NonNullable<ReturnType<typeof channel.keptMemo>>['bit']
    channel.keepMemo({ result, bit })
    channel.startLoad({ keepEdits: true, keepChoices: true })
    expect(channel.keptMemo()).toEqual({ result, bit: null })
    channel.drop({ keepEdits: true, keepChoices: true })
    expect(channel.keptMemo()).toEqual({ result, bit: null })
    expect(posted(worker, 'loadStart').at(-1)).toMatchObject({ keepEdits: true, keepChoices: true })
    channel.startLoad({ keepEdits: true })
    expect(channel.keptMemo()).toBeNull()
    channel.startLoad({ keepChoices: true })
    expect(channel.keptMemo()).toBeNull()
  })

  it('AC-013.12: 다른 Worker는 따로 센다', () => {
    const a = claimChannel(fakeWorker()).startLoad()
    const b = claimChannel(fakeWorker()).startLoad()
    expect(a).toBe(b)
  })

  it('AC-013.12: load는 1씩 오른다', () => {
    const channel = claimChannel(fakeWorker())
    const first = channel.startLoad()
    expect(channel.startLoad()).toBe(first + 1)
  })
})

describe('AC-013.10 claim.month 차례', () => {
  it('AC-013.10: loadStart가 stream(claim.month) 바로 앞에 간다. 읽는 기간은 AC-013.13이다', async () => {
    const { worker, calls } = start()
    expect(worker.log).toEqual(['post loadStart', 'stream claim.month'])
    expect(calls[0].args).toEqual({ from: '2026-09-28', to: '2026-10-28' })
    await tick()
    expect(posted(worker, 'month')).toEqual([])
  })

  it('AC-013.10: stream이 끝나면 id와 번호로 month를 보낸다', async () => {
    const { worker, calls } = start()
    calls[0].resolve('m1')
    await tick()
    expect(posted(worker, 'month')).toEqual([{ type: 'month', id: 'm1', load: 1 }])
  })

  it('AC-013.10: stream 거절이면 month를 보내지 않고 그 번호로 실패한다', async () => {
    const { worker, calls, result } = start()
    calls[0].reject('E-BIT-READ-FAILED')
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-BIT-READ-FAILED' })
    expect(posted(worker, 'month')).toEqual([])
  })

  it('AC-013.10: BridgeError가 아닌 거절은 원래 글 없이 E-BRIDGE-REJECTED다', async () => {
    const worker = fakeWorker()
    const stream = (() => Promise.reject(new Error('환자 글자'))) as unknown as Parameters<typeof runClaimLoad>[1]
    await expect(runClaimLoad(claimChannel(worker), stream, DAY)).resolves.toEqual({ status: 'failed', code: 'E-BRIDGE-REJECTED' })
  })

  it('AC-013.10: 옛 번호의 거절은 보이지 않고 버린다', async () => {
    const worker = fakeWorker()
    const first = start(worker)
    const second = start(worker)
    first.calls[0].reject('E-BIT-READ-FAILED')
    await expect(first.result).resolves.toEqual({ status: 'replaced' })
    second.calls[0].reject('E-BIT-READ-FAILED')
    await expect(second.result).resolves.toEqual({ status: 'failed', code: 'E-BIT-READ-FAILED' })
  })

  it('AC-013.10: 불러오기 둘이 겹쳐도 옛 stream이 끝나면 month를 보내(글자를 찾아 가게) 하고 옛 답으로 점검으로 가지 않는다', async () => {
    const worker = fakeWorker()
    const first = start(worker)
    const second = start(worker)
    first.calls[0].resolve('old')
    await tick()
    expect(posted(worker, 'month')).toEqual([{ type: 'month', id: 'old', load: 1 }])
    worker.emit(monthOk('old', 1))
    await expect(first.result).resolves.toEqual({ status: 'replaced' })
    expect(first.calls.map((c) => c.cmd)).toEqual(['claim.month'])
    expect(second.calls.map((c) => c.cmd)).toEqual(['claim.month'])
  })

  it('AC-013.10: 답의 load가 마지막 번호와 다르면 ok와 상관없이 버린다(id로 견주지 않는다)', async () => {
    const worker = fakeWorker()
    const first = start(worker)
    const second = start(worker)
    second.calls[0].resolve('new')
    await tick()
    // 옛 번호의 ok:true가 먼저 와도 새 불러오기는 그대로 기다린다
    worker.emit({ type: 'month', id: 'new', load: 1, ok: true, visits: 1, months: [] })
    await tick()
    expect(second.calls.map((c) => c.cmd)).toEqual(['claim.month'])
    worker.emit(monthOk('new', 2))
    await tick()
    expect(second.calls.map((c) => c.cmd)).toEqual(['claim.month', 'claim.memos'])
    void first
  })

  it('AC-013.10: SHA-256이 달라 month가 ok:false면 stream이 끝났어도 점검으로 가지 않는다', async () => {
    const { worker, calls, result } = start()
    calls[0].resolve('m1')
    await tick()
    worker.emit({ type: 'month', id: 'm1', load: 1, ok: false, code: 'E-CLAIM-PARTIAL' })
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-CLAIM-PARTIAL' })
    expect(calls.map((c) => c.cmd)).toEqual(['claim.month'])
  })

  it('AC-013.10: partial로 판단하지 않는다', async () => {
    const { worker, calls, result } = start()
    calls[0].resolve('m1')
    await tick()
    worker.emit({ type: 'partial', id: 'm1', code: 'E-CLAIM-PARTIAL' })
    await tick()
    worker.emit(monthOk('m1', 1))
    await tick()
    expect(calls.map((c) => c.cmd)).toEqual(['claim.month', 'claim.memos'])
    for (const index of [1, 2, 3]) {
      calls[index].reject('E-HELPER-UNKNOWN-COMMAND')
      await tick()
    }
    await expect(result).resolves.toMatchObject({ status: 'ok' })
  })
})

describe('AC-013.2·AC-019.4 [자료 불러오기]: 고른 기간의 claim.dates를 loadStart 앞에 묻는다', () => {
  const OTHER = { from: '2026-10-29', to: '2026-10-29' }
  function pressing(worker = fakeWorker()) {
    const channel = claimChannel(worker)
    const { stream, calls } = fakeStream(worker)
    const asks: { args: unknown; answer(days: { date: string; visits: number; memoInBit: number }[]): void; fail(): void }[] = []
    const call = vi.fn((cmd: string, args: unknown) => {
      worker.log.push(`call ${cmd}`)
      return new Promise<{ days: { date: string; visits: number; memoInBit: number }[] }>((resolve, reject) => {
        asks.push({ args, answer: (days) => resolve({ days }), fail: () => reject(new BridgeError('E-BIT-READ-FAILED')) })
      })
    })
    const held: { load: number; visits: ReadonlyMap<string, number> | null }[] = []
    const press = (visible = DAY) => pressClaimLoad(channel, stream, call as never, visible, () => {}, { keepEdits: true, hold: (load, visits) => held.push({ load, visits }) })
    return { worker, channel, stream, calls, asks, call, held, press }
  }
  const DAYS = [{ date: DAY.from, visits: 23, memoInBit: 1 }]

  it('AC-013.2: claim.dates가 loadStart보다 먼저이고 고른 기간을 묻는다. 답이 오기 전에는 loadStart도 stream도 없다', async () => {
    const made = pressing()
    void made.press()
    expect(made.asks.map((ask) => ask.args)).toEqual([DAY])
    expect(made.worker.log).toEqual(['call claim.dates'])
    made.asks[0].answer(DAYS)
    await tick()
    expect(made.worker.log).toEqual(['call claim.dates', 'post loadStart', 'stream claim.month'])
    expect(posted(made.worker, 'loadStart')).toEqual([{ type: 'loadStart', load: 1, keepEdits: true }])
  })

  it('AC-019.3: 받은 진료 수는 loadStart로 받은 번호와 함께 둔다', async () => {
    const made = pressing()
    void made.press()
    expect(made.held).toEqual([])
    made.asks[0].answer(DAYS)
    await tick()
    expect(made.held).toEqual([{ load: 1, visits: new Map([[DAY.from, 23]]) }])
  })

  it('AC-013.2·AC-019.3: 묻지 못해도 불러오기가 이어지고, 진료 수는 모른다(null)로 둔다', async () => {
    const made = pressing()
    void made.press()
    made.asks[0].fail()
    await tick()
    expect(made.worker.log).toEqual(['call claim.dates', 'post loadStart', 'stream claim.month'])
    expect(made.held).toEqual([{ load: 1, visits: null }])
  })

  it('AC-013.2: 답을 기다리는 사이에 drop([멈추기])하면 그 뒤로 loadStart·stream이 더 없고 진료 수를 두지 않는다', async () => {
    const made = pressing()
    const result = made.press()
    made.channel.drop({ keepEdits: true })
    const after = [...made.worker.log]
    made.asks[0].answer(DAYS)
    await expect(result).resolves.toEqual({ status: 'replaced' })
    await tick()
    expect(made.worker.log).toEqual(after)
    expect(made.calls).toEqual([])
    expect(made.held).toEqual([])
    expect(posted(made.worker, 'loadStart')).toHaveLength(1) // drop 자신의 것뿐이다
  })

  it('AC-013.2: 답을 기다리는 사이에 화면을 떠나면(cancelPress) loadStart를 보내지 않아 맡긴 결과가 남는다', async () => {
    const made = pressing()
    const kept = { result: {}, period: DAY, page: 'result', stale: false } as unknown as KeptClaim
    made.channel.keep(kept)
    const result = made.press()
    made.channel.cancelPress()
    made.asks[0].answer(DAYS)
    await expect(result).resolves.toEqual({ status: 'replaced' })
    expect(posted(made.worker, 'loadStart')).toEqual([])
    expect(made.channel.kept()).toBe(kept)
  })

  it('AC-013.2: 묻지 못한 답이 와도 떠났으면 loadStart를 보내지 않는다', async () => {
    const made = pressing()
    const result = made.press()
    made.channel.cancelPress()
    made.asks[0].fail()
    await expect(result).resolves.toEqual({ status: 'replaced' })
    expect(posted(made.worker, 'loadStart')).toEqual([])
    expect(made.held).toEqual([])
  })

  it.each([
    ['앞 답이 먼저', [0, 1]],
    ['뒤 답이 먼저', [1, 0]],
  ])('AC-013.2: 둘을 겹쳐 누르면 %s 와도 마지막으로 누른 것만 시작한다', async (_name, order) => {
    const made = pressing()
    const first = made.press(DAY)
    const second = made.press(OTHER)
    expect(made.asks.map((ask) => ask.args)).toEqual([DAY, OTHER])
    made.asks[order[0]].answer([{ date: order[0] === 0 ? DAY.from : OTHER.from, visits: 1, memoInBit: 0 }])
    await tick()
    made.asks[order[1]].answer([{ date: order[1] === 0 ? DAY.from : OTHER.from, visits: 1, memoInBit: 0 }])
    await tick()
    await expect(first).resolves.toEqual({ status: 'replaced' })
    expect(posted(made.worker, 'loadStart')).toHaveLength(1)
    expect(made.calls.map((call) => call.cmd)).toEqual(['claim.month'])
    expect(made.held).toEqual([{ load: 1, visits: new Map([[OTHER.from, 1]]) }])
    void second
  })

  it('AC-013.2: 앞 불러오기가 시작한 뒤에 또 눌러도 뒤의 답을 기다렸다가 새 번호로 시작한다', async () => {
    const made = pressing()
    void made.press(DAY)
    made.asks[0].answer(DAYS)
    await tick()
    void made.press(OTHER)
    expect(posted(made.worker, 'loadStart')).toHaveLength(1)
    made.asks[1].answer([{ date: OTHER.from, visits: 2, memoInBit: 0 }])
    await tick()
    expect(posted(made.worker, 'loadStart').map((m) => (m as { load: number }).load)).toEqual([1, 2])
    expect(made.held.at(-1)).toEqual({ load: 2, visits: new Map([[OTHER.from, 2]]) })
  })

  it('AC-013.10: 답을 받은 뒤 loadStart와 stream(claim.month)은 같은 차례다', async () => {
    const made = pressing()
    void made.press()
    made.asks[0].answer(DAYS)
    await Promise.resolve()
    await Promise.resolve()
    const start = made.worker.log.indexOf('post loadStart')
    expect(start).toBeGreaterThan(-1)
    expect(made.worker.log[start + 1]).toBe('stream claim.month')
  })
})

describe('AC-013.11 claim.memos·store.load 차례', () => {
  async function toMemos() {
    const made = start()
    made.calls[0].resolve('m1')
    await tick()
    made.worker.emit(monthOk('m1', 1))
    await tick()
    return made
  }

  it('AC-013.11·AC-013.13: 고른 기간으로 두 자료를 부르고 끝난 id마다 loadPart로 물어 ok:true를 받아야 끝난다', async () => {
    const { worker, calls, steps, result } = await toMemos()
    expect(calls[1]).toMatchObject({ cmd: 'claim.memos', args: DAY })
    calls[1].resolve('memos1')
    await tick()
    expect(posted(worker, 'loadPart')).toEqual([{ type: 'loadPart', part: 'memos', id: 'memos1', load: 1 }])
    worker.emit(partOk('memos', 'memos1', 1))
    await tick()
    expect(calls[2]).toMatchObject({ cmd: 'store.load', args: { months: ['2026-10'] } })
    calls[2].resolve('store1')
    await tick()
    expect(posted(worker, 'loadPart')[1]).toEqual({ type: 'loadPart', part: 'store', id: 'store1', load: 1 })
    worker.emit(partOk('store', 'store1', 1))
    await tick()
    expect(calls[3]).toMatchObject({ cmd: 'store.load', args: { settings: true } })
    calls[3].resolve('copy1')
    await tick()
    expect(posted(worker, 'loadPart')[2]).toEqual({ type: 'loadPart', part: 'store', id: 'copy1', load: 1 })
    worker.emit(partOk('store', 'copy1', 1))
    await expect(result).resolves.toEqual({ status: 'ok', load: 1 })
    expect(steps).toEqual(['month', 'memos', 'store'])
  })

  /** 달 저장까지 끝내 설정 사본 호출 앞에 선다 */
  async function toCopy() {
    const made = await toMemos()
    made.calls[1].resolve('memos1')
    await tick()
    made.worker.emit(partOk('memos', 'memos1', 1))
    await tick()
    made.calls[2].resolve('store1')
    await tick()
    made.worker.emit(partOk('store', 'store1', 1))
    await tick()
    return made
  }

  it('AC-013.9: store.load 한 호출에 달과 설정 사본이 함께 없다(도우미는 파일 하나만 막혀도 호출 전체를 같은 번호로 거절한다)', async () => {
    const { calls } = await toCopy()
    const stores = calls.filter((call) => call.cmd === 'store.load').map((call) => call.args as Record<string, unknown>)
    expect(stores).toEqual([{ months: ['2026-10'] }, { settings: true }])
    for (const args of stores) {
      expect('months' in args && ('settings' in args || 'contact' in args)).toBe(false)
    }
  })

  it('AC-013.9: 설정 사본 호출이 E-BIT-HOSPITAL-MISMATCH면 사본 없이 계속한다(달 자료는 받아 두었다)', async () => {
    const { calls, result } = await toCopy()
    calls[3].reject('E-BIT-HOSPITAL-MISMATCH')
    await expect(result).resolves.toEqual({ status: 'ok', load: 1 })
  })

  it('AC-013.2: 설정 사본 호출이 E-HELPER-UNKNOWN-COMMAND면 사본 없이 계속한다', async () => {
    const { calls, result } = await toCopy()
    calls[3].reject('E-HELPER-UNKNOWN-COMMAND')
    await expect(result).resolves.toEqual({ status: 'ok', load: 1 })
  })

  it('AC-013.11: 설정 사본 호출의 다른 번호는 멈춘다', async () => {
    const { calls, result } = await toCopy()
    calls[3].reject('E-STORE-BROKEN')
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-STORE-BROKEN' })
  })

  it('AC-018.17: 달 호출의 E-BIT-HOSPITAL-MISMATCH는 멈추지 않고 저장 막힘을 표시해 점검으로 간다. Worker에 알리고 설정 사본도 따로 묻는다', async () => {
    const { calls, worker, result } = await toMemos()
    calls[1].resolve('memos1')
    await tick()
    worker.emit(partOk('memos', 'memos1', 1))
    await tick()
    calls[2].reject('E-BIT-HOSPITAL-MISMATCH')
    await tick()
    expect(worker.posted.at(-1)).toEqual({ type: 'storeBlock' })
    expect(calls.map((call) => call.cmd)).toEqual(['claim.month', 'claim.memos', 'store.load', 'store.load'])
    expect(calls[3].args).toEqual({ settings: true })
    calls[3].resolve('copy1')
    await tick()
    worker.emit(partOk('store', 'copy1', 1))
    await expect(result).resolves.toEqual({ status: 'ok', load: 1, stuckMonth: true })
  })

  it('AC-018.17: 달 칸의 store.load와 settings·contact를 한 호출에 섞지 않는다', async () => {
    const { calls, worker, result } = await toMemos()
    calls[1].resolve('memos1')
    await tick()
    worker.emit(partOk('memos', 'memos1', 1))
    await tick()
    expect(calls[2].args).toEqual({ months: ['2026-10'] })
    calls[2].resolve('store1')
    await tick()
    worker.emit(partOk('store', 'store1', 1))
    await tick()
    expect(calls[3].args).toEqual({ settings: true })
    calls[3].resolve('copy1')
    await tick()
    worker.emit(partOk('store', 'copy1', 1))
    await expect(result).resolves.toEqual({ status: 'ok', load: 1 })
  })

  it('AC-013.11: 설정 사본 호출의 옛 번호 거절은 버린다', async () => {
    const { channel, calls, result } = await toCopy()
    channel.startLoad()
    calls[3].reject('E-STORE-BROKEN')
    await expect(result).resolves.toEqual({ status: 'replaced' })
  })

  it('AC-013.11: stream이 끝난 것만으로는 끝나지 않는다', async () => {
    const { calls, result } = await toMemos()
    calls[1].resolve('memos1')
    await tick()
    let done = false
    void result.then(() => (done = true))
    await tick()
    expect(done).toBe(false)
  })

  it.each(['memos', 'store'] as const)('AC-013.11: %s 답이 ok:false면 멈춘다', async (part) => {
    const { worker, calls, result } = await toMemos()
    calls[1].resolve('memos1')
    await tick()
    if (part === 'memos') {
      worker.emit({ type: 'loadPart', part, id: 'memos1', load: 1, ok: false, code: 'E-CLAIM-PARTIAL' })
    } else {
      worker.emit(partOk('memos', 'memos1', 1))
      await tick()
      calls[2].resolve('store1')
      await tick()
      worker.emit({ type: 'loadPart', part, id: 'store1', load: 1, ok: false, code: 'E-CLAIM-PARTIAL' })
    }
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-CLAIM-PARTIAL' })
  })

  it('AC-013.2: E-HELPER-UNKNOWN-COMMAND면 그 자료 없이 계속한다(loadPart를 보내지 않는다)', async () => {
    const { worker, calls, result } = await toMemos()
    for (const index of [1, 2, 3]) {
      calls[index].reject('E-HELPER-UNKNOWN-COMMAND')
      await tick()
    }
    await expect(result).resolves.toEqual({ status: 'ok', load: 1 })
    expect(posted(worker, 'loadPart')).toEqual([])
  })

  it('AC-013.2·AC-013.11: 다른 번호의 거절은 멈춘다', async () => {
    const { calls, result } = await toMemos()
    calls[1].reject('E-BIT-READ-FAILED')
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-BIT-READ-FAILED' })
    expect(calls.map((c) => c.cmd)).toEqual(['claim.month', 'claim.memos'])
  })

  it('AC-013.11: 옛 번호의 거절은 버린다', async () => {
    const { channel, calls, result } = await toMemos()
    channel.startLoad()
    calls[1].reject('E-BIT-READ-FAILED')
    await expect(result).resolves.toEqual({ status: 'replaced' })
  })

  it('AC-013.11: 옛 불러오기도 끝난 id는 loadPart로 찾아 가게 보낸다', async () => {
    const { worker, channel, calls, result } = await toMemos()
    channel.startLoad()
    calls[1].resolve('memos1')
    await tick()
    expect(posted(worker, 'loadPart')).toEqual([{ type: 'loadPart', part: 'memos', id: 'memos1', load: 1 }])
    worker.emit({ type: 'loadPart', part: 'memos', id: 'memos1', load: 1, ok: false, code: 'E-CLAIM-PARTIAL' })
    await expect(result).resolves.toEqual({ status: 'replaced' })
    expect(calls.map((c) => c.cmd)).toEqual(['claim.month', 'claim.memos'])
  })

  it('AC-016.7: run을 실은 다시 불러오기 답은 이 불러오기의 답으로 치지 않는다', async () => {
    const { worker, calls } = await toMemos()
    calls[1].resolve('memos1')
    await tick()
    worker.emit({ type: 'loadPart', part: 'memos', id: 'other', load: 1, run: 5, ok: false, code: 'E-CLAIM-PARTIAL' })
    await tick()
    worker.emit(partOk('memos', 'memos1', 1))
    await tick()
    expect(calls.map((c) => c.cmd)).toEqual(['claim.month', 'claim.memos', 'store.load'])
  })
})

describe('Worker가 죽어도 화면이 기다리다 멈추지 않는다', () => {
  it.each(['error', 'messageerror'] as const)('%s면 기다리던 답을 E-CLAIM-PARTIAL로 끝낸다', async (type) => {
    const { worker, calls, result } = start()
    calls[0].resolve('m1')
    await tick()
    worker.fire(type)
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-CLAIM-PARTIAL' })
  })

  it('AC-013.4: 기다리는 답이 없을 때 error가 와도(Worker가 시작하지 못함) 다음 엑셀은 보내지 않고 바로 실패한다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    worker.fire('error')
    await expect(runClaimExcel(channel, 7)).resolves.toEqual({ ok: false, code: 'E-CLAIM-PARTIAL' })
    expect(posted(worker, 'excel')).toEqual([])
  })

  it('AC-013.2: 그 뒤 불러오기도 Worker 답을 기다리다 멈추지 않고 번호로 실패한다', async () => {
    const worker = fakeWorker()
    claimChannel(worker)
    worker.fire('error')
    const { calls, result } = start(worker)
    calls[0].resolve('m1')
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-CLAIM-PARTIAL' })
    expect(posted(worker, 'month')).toEqual([])
  })

  it('AC-013.14: 그 뒤 점검도 바로 실패한다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    worker.fire('error')
    await expect(runClaimCheck(channel, load, DAY, SETTINGS)).resolves.toEqual({ status: 'failed', code: 'E-CLAIM-PARTIAL' })
    expect(posted(worker, 'check')).toEqual([])
  })

  it('messageerror는 그 답 하나만 잃은 것이다: Worker는 살아 있어 다음 물음을 보낸다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    worker.fire('messageerror')
    void runClaimExcel(channel, 7)
    expect(posted(worker, 'excel')).toEqual([{ type: 'excel', check: 7 }])
  })
})

describe('AC-013.2·AC-013.14 점검 차례', () => {
  it('AC-013.2: 마지막 번호로 check를 보내고 답을 돌려준다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    const result = runClaimCheck(channel, load, DAY, SETTINGS)
    await tick()
    const sent = posted(worker, 'check')[0] as Extract<PrecheckFromScreen, { type: 'check' }>
    expect(sent).toMatchObject({ type: 'check', load, visible: DAY, settings: SETTINGS })
    worker.emit({ type: 'check', check: sent.check, load, ok: true, view: VIEW, usedCopy: null })
    await expect(result).resolves.toEqual({ status: 'ok', check: sent.check, view: VIEW, usedCopy: null })
  })

  it('AC-013.14: ok:false면 번호로 실패한다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    const result = runClaimCheck(channel, load, DAY, SETTINGS)
    await tick()
    const { check } = posted(worker, 'check')[0] as { check: number }
    worker.emit({ type: 'check', check, load, ok: false, code: 'E-SETTINGS-FAILED' })
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-SETTINGS-FAILED' })
  })

  it('AC-013.10: 그새 새 불러오기를 시작했으면 보내지 않는다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    channel.startLoad()
    await expect(runClaimCheck(channel, load, DAY, SETTINGS)).resolves.toEqual({ status: 'replaced' })
    expect(posted(worker, 'check')).toEqual([])
  })

  it('AC-013.10: 답을 기다리는 사이 새 불러오기를 시작했으면 ok여도 버린다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    const result = runClaimCheck(channel, load, DAY, SETTINGS)
    await tick()
    const { check } = posted(worker, 'check')[0] as { check: number }
    channel.startLoad()
    worker.emit({ type: 'check', check, load, ok: true, view: VIEW, usedCopy: null })
    await expect(result).resolves.toEqual({ status: 'replaced' })
  })

  it('AC-013.6: [다시 점검]이 겹치면 마지막 번호의 답만 쓴다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    const first = runClaimCheck(channel, load, DAY, SETTINGS)
    const second = runClaimCheck(channel, load, DAY, SETTINGS)
    await tick()
    const [a, b] = posted(worker, 'check') as { check: number }[]
    expect(b.check).toBeGreaterThan(a.check)
    worker.emit({ type: 'check', check: a.check, load, ok: true, view: VIEW, usedCopy: null })
    await expect(first).resolves.toEqual({ status: 'replaced' })
    worker.emit({ type: 'check', check: b.check, load, ok: true, view: VIEW, usedCopy: null })
    await expect(second).resolves.toMatchObject({ status: 'ok', check: b.check })
  })
})

describe('AC-013.4 엑셀 차례', () => {
  it('AC-013.4: 그 점검 번호로 묻고 바이트를 돌려준다', async () => {
    const worker = fakeWorker()
    const result = runClaimExcel(claimChannel(worker), 7)
    await tick()
    expect(posted(worker, 'excel')).toEqual([{ type: 'excel', check: 7 }])
    const bytes = new ArrayBuffer(2)
    worker.emit({ type: 'excel', check: 7, ok: true, bytes, fileName: '사전점검.xlsx' })
    await expect(result).resolves.toEqual({ type: 'excel', check: 7, ok: true, bytes, fileName: '사전점검.xlsx' })
  })
})

describe('AC-013.6 떠났다 돌아올 결과는 그 탭 메모리에만 있다', () => {
  const KEPT = { owner: { user: 'u1', institution: '12345678' }, period: DAY, page: 'result', stale: false } as unknown as KeptClaim

  it('AC-013.6: 맡긴 것을 그대로 돌려주고, 처음에는 없다', () => {
    const channel = claimChannel(fakeWorker())
    expect(channel.kept()).toBeNull()
    channel.keep(KEPT)
    expect(channel.kept()).toBe(KEPT)
    channel.keep(null)
    expect(channel.kept()).toBeNull()
  })

  it('AC-013.6: 새 불러오기·drop은 맡긴 것을 지운다(Worker의 달이 비므로 다시 점검할 수 없다)', () => {
    const channel = claimChannel(fakeWorker())
    channel.keep(KEPT)
    channel.startLoad()
    expect(channel.kept()).toBeNull()
    channel.keep(KEPT)
    channel.drop()
    expect(channel.kept()).toBeNull()
  })
})

describe('화면을 떠나면 달을 버린다', () => {
  it('drop: 새 번호의 loadStart로 Worker의 달을 비우고 진행 중인 불러오기를 버린다', async () => {
    const { worker, channel, calls, result } = start()
    channel.drop()
    expect(posted(worker, 'loadStart')).toEqual([
      { type: 'loadStart', load: 1 },
      { type: 'loadStart', load: 2 },
    ])
    calls[0].reject('E-BRIDGE-DISCONNECTED')
    await expect(result).resolves.toEqual({ status: 'replaced' })
  })
})

describe('openClaimChannel: 확장이 있는 PC 크롬에서만 Worker를 만든다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  class FakeWorkerClass {
    static made = 0
    constructor() {
      FakeWorkerClass.made++
    }
    postMessage() {}
    addEventListener() {}
  }
  /** 탭 하나 범위의 Worker를 비운 새 모듈(새 탭과 같다) */
  const freshTab = async () => {
    vi.resetModules()
    FakeWorkerClass.made = 0
    return (await import('./claimLoad')).openClaimChannel
  }

  it('AC-013.8: chrome.runtime이 없으면(휴대폰·확장 없는 곳) Worker를 만들지 않는다', async () => {
    const open = await freshTab()
    vi.stubGlobal('Worker', FakeWorkerClass)
    expect(open()).toBeNull()
    expect(FakeWorkerClass.made).toBe(0)
  })

  it('AC-013.12: 같은 탭에서는 Worker 하나를 계속 쓴다', async () => {
    const open = await freshTab()
    vi.stubGlobal('Worker', FakeWorkerClass)
    vi.stubGlobal('chrome', { runtime: {} })
    const first = open()
    expect(first).not.toBeNull()
    expect(open()).toBe(first)
    expect(FakeWorkerClass.made).toBe(1)
  })

  it('AC-013.6: 로그아웃의 전체 페이지 이동(새 모듈)에는 맡긴 결과가 남지 않고 Worker도 새것이다', async () => {
    const open = await freshTab()
    vi.stubGlobal('Worker', FakeWorkerClass)
    vi.stubGlobal('chrome', { runtime: {} })
    open()!.keep({ page: 'result' } as unknown as KeptClaim)
    const reopened = await freshTab()
    expect(reopened()!.kept()).toBeNull()
    expect(FakeWorkerClass.made).toBe(1)
  })

  it('Worker를 만들지 못하면 null이다', async () => {
    const open = await freshTab()
    vi.stubGlobal('chrome', { runtime: {} })
    vi.stubGlobal('Worker', class {
      constructor() {
        throw new Error('막힘')
      }
    })
    expect(open()).toBeNull()
  })

  it('서버에서 그릴 때(Worker 없음) null이다', async () => {
    const open = await freshTab()
    vi.stubGlobal('chrome', { runtime: {} })
    vi.stubGlobal('Worker', undefined)
    expect(open()).toBeNull()
  })

  // 확장 없이 바로 잇기(spec helper-direct AC-10813.2): 크롬 허용(granted·옛 크롬 unknown)은 물어야 알아 부르는 쪽(ClaimEntry)이 알아 와 reachable로 넘긴다
  it('AC-10813.2·AC-013.12: chrome.runtime이 없어도 크롬 허용이 된 PC(reachable)면 Worker를 만들고, 같은 탭에서는 그 Worker 하나를 계속 쓴다', async () => {
    const open = await freshTab()
    vi.stubGlobal('Worker', FakeWorkerClass)
    vi.stubGlobal('chrome', undefined)
    const first = open({ reachable: true })
    expect(first).not.toBeNull()
    expect(open({ reachable: true })).toBe(first)
    expect(FakeWorkerClass.made).toBe(1)
  })

  it('AC-10813.2·AC-013.8: 크롬 허용이 안 된 PC(reachable 아님 — prompt·denied)는 지금처럼 Worker를 만들지 않는다', async () => {
    const open = await freshTab()
    vi.stubGlobal('Worker', FakeWorkerClass)
    vi.stubGlobal('chrome', undefined)
    expect(open({ reachable: false })).toBeNull()
    expect(open()).toBeNull()
    expect(FakeWorkerClass.made).toBe(0)
  })

  it('AC-10813.2: 허용이 됐어도 Worker가 없는 곳(휴대폰·서버)이면 null이다', async () => {
    const open = await freshTab()
    vi.stubGlobal('chrome', undefined)
    vi.stubGlobal('Worker', undefined)
    expect(open({ reachable: true })).toBeNull()
  })
})

describe('AC-19705.2 저장된 작업만 다시 읽기(specs/phone-always)', () => {
  const readied = () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const { stream, calls } = fakeStream(worker)
    const load = channel.startLoad()
    worker.posted.length = 0
    return { worker, channel, stream, calls, load }
  }

  it('AC-19705.2: 불러온 기간이 든 달의 store.load만 읽어 같은 불러오기 번호로 Worker에 넘긴다', async () => {
    const { worker, channel, stream, calls, load } = readied()
    const result = reloadStore(channel, stream, { from: '2026-09-30', to: '2026-10-28' })
    expect(calls.map(({ cmd, args }) => ({ cmd, args }))).toEqual([{ cmd: 'store.load', args: { months: ['2026-09', '2026-10'] } }])
    calls[0].resolve('s1')
    await tick()
    expect(worker.posted).toEqual([{ type: 'loadPart', part: 'store', id: 's1', load }])
    worker.emit({ type: 'loadPart', part: 'store', id: 's1', load, ok: true })
    await expect(result).resolves.toBe(true)
  })

  it('AC-19705.2: 아직 불러온 적이 없거나, 도우미 · Worker가 거절하거나, 그새 새로 불러오면 거짓이다', async () => {
    const { channel: empty, stream: unused, calls: none } = (() => {
      const worker = fakeWorker()
      return { channel: claimChannel(worker), ...fakeStream(worker) }
    })()
    await expect(reloadStore(empty, unused, DAY)).resolves.toBe(false)
    expect(none).toHaveLength(0)

    const first = readied()
    const refused = reloadStore(first.channel, first.stream, DAY)
    first.calls[0].reject('E-STORE-BROKEN')
    await expect(refused).resolves.toBe(false)

    const second = readied()
    const bad = reloadStore(second.channel, second.stream, DAY)
    second.calls[0].resolve('s1')
    await tick()
    second.worker.emit({ type: 'loadPart', part: 'store', id: 's1', load: second.load, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    await expect(bad).resolves.toBe(false)

    const third = readied()
    const late = reloadStore(third.channel, third.stream, DAY)
    third.calls[0].resolve('s1')
    await tick()
    third.channel.startLoad()
    third.worker.emit({ type: 'loadPart', part: 'store', id: 's1', load: third.load, ok: true })
    await expect(late).resolves.toBe(false)
  })
})

describe('AC-19705.4 저장된 작업을 다시 읽지 못한 번호(specs/phone-always)', () => {
  const readied = () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const { stream, calls } = fakeStream(worker)
    const load = channel.startLoad()
    return { worker, channel, stream, calls, load }
  }

  it('AC-19705.4: 되면 null, 도우미 · Worker가 거절하면 그 번호다. 읽는 중에 도우미가 사라지면 멈춤 번호다', async () => {
    const good = readied()
    const ok = rereadStore(good.channel, good.stream, DAY)
    good.calls[0].resolve('s1')
    await tick()
    good.worker.emit({ type: 'loadPart', part: 'store', id: 's1', load: good.load, ok: true })
    await expect(ok).resolves.toBeNull()

    for (const [code, shown] of [['E-STORE-BROKEN', 'E-STORE-BROKEN'], ['E-HELPER-MISSING', 'E-HELPER-STOPPED']]) {
      const refused = readied()
      const answer = rereadStore(refused.channel, refused.stream, DAY)
      refused.calls[0].reject(code)
      await expect(answer).resolves.toBe(shown)
    }

    const cut = readied()
    const partial = rereadStore(cut.channel, cut.stream, DAY)
    cut.calls[0].resolve('s1')
    await tick()
    cut.worker.emit({ type: 'loadPart', part: 'store', id: 's1', load: cut.load, ok: false, code: 'E-CLAIM-PARTIAL' })
    await expect(partial).resolves.toBe('E-CLAIM-PARTIAL')
  })
})

describe('AC-018.24·AC-016.7 비트 메모 다시 불러오기', () => {
  const readyChannel = () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const { stream, calls } = fakeStream(worker)
    return { worker, channel, stream, calls }
  }

  it('AC-018.24: run은 load와 같은 곳에서 받아 되풀이되지 않는다(화면을 다시 그려도 같은 Worker면 같은 칸이다)', () => {
    const { worker, channel } = readyChannel()
    expect(channel.nextRun()).toBe(1)
    expect(channel.nextRun()).toBe(2)
    expect(claimChannel(worker).nextRun()).toBe(3)
    expect(claimChannel(worker).lastRun()).toBe(3)
  })

  it('AC-016.7: stream 바로 앞에 memoReloadStart를 보내고, 끝나면 run을 실어 묻는다. claim.month는 부르지 않는다', async () => {
    const { worker, channel, stream, calls } = readyChannel()
    const result = runMemoReload(channel, stream, 7, DAY)
    expect(worker.log).toEqual(['post memoReloadStart', 'stream claim.memos'])
    expect(worker.posted[0]).toEqual({ type: 'memoReloadStart', run: 1 })
    expect(calls[0].args).toEqual(DAY)
    calls[0].resolve('r1')
    await tick()
    expect(worker.posted.at(-1)).toEqual({ type: 'loadPart', part: 'memos', id: 'r1', load: 7, run: 1 })
    worker.emit({ type: 'loadPart', part: 'memos', id: 'r1', load: 7, run: 1, ok: true })
    await expect(result).resolves.toEqual({ status: 'ok' })
    expect(calls.map((call) => call.cmd)).toEqual(['claim.memos'])
  })

  it('AC-016.8: stream 거절은 그 번호의 실패이고 Worker에 묻지 않는다', async () => {
    const { worker, channel, stream, calls } = readyChannel()
    const result = runMemoReload(channel, stream, 7, DAY)
    calls[0].reject('E-BIT-READ-FAILED')
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-BIT-READ-FAILED' })
    expect(worker.posted.filter((m) => m.type === 'loadPart')).toEqual([])
  })

  it('AC-9315.1: 읽는 중에 도우미가 사라지면(E-HELPER-MISSING) 도우미가 일하는 중에 멈춤(E-HELPER-STOPPED)이다', async () => {
    const { channel, stream, calls } = readyChannel()
    const result = runMemoReload(channel, stream, 7, DAY)
    calls[0].reject('E-HELPER-MISSING')
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-HELPER-STOPPED' })
  })

  it('AC-016.7: 겹치면 마지막 번호의 답만 친다. 옛 stream도 끝나면 물어 조각을 찾아 간다', async () => {
    const { worker, channel, stream, calls } = readyChannel()
    const first = runMemoReload(channel, stream, 7, DAY)
    const second = runMemoReload(channel, stream, 7, DAY)
    calls[0].resolve('old')
    await tick()
    expect(worker.posted).toContainEqual({ type: 'loadPart', part: 'memos', id: 'old', load: 7, run: 1 })
    worker.emit({ type: 'loadPart', part: 'memos', id: 'old', load: 7, run: 1, ok: true })
    await expect(first).resolves.toEqual({ status: 'replaced' })
    calls[1].resolve('new')
    await tick()
    worker.emit({ type: 'loadPart', part: 'memos', id: 'new', load: 7, run: 2, ok: false, code: 'E-CLAIM-PARTIAL' })
    await expect(second).resolves.toEqual({ status: 'failed', code: 'E-CLAIM-PARTIAL' })
  })

  it('AC-016.7: 새 [자료 불러오기]가 시작되면 그 다시 불러오기는 버린다', async () => {
    const { worker, channel, stream, calls } = readyChannel()
    channel.startLoad()
    const result = runMemoReload(channel, stream, 1, DAY)
    channel.startLoad()
    calls[0].resolve('r1')
    await tick()
    worker.emit({ type: 'loadPart', part: 'memos', id: 'r1', load: 1, run: 1, ok: true })
    await expect(result).resolves.toEqual({ status: 'replaced' })
  })
})

describe('AC-9315.1 일하는 중에 온 도우미 없음', () => {
  it('AC-9315.1: whileWorking은 E-HELPER-MISSING만 E-HELPER-STOPPED로 바꾸고 다른 번호는 그대로 둔다', () => {
    expect(whileWorking('E-HELPER-MISSING')).toBe('E-HELPER-STOPPED')
    for (const code of ['E-BIT-READ-FAILED', 'E-STORE-BROKEN', 'E-BRIDGE-DISCONNECTED', 'E-CLAIM-PARTIAL']) expect(whileWorking(code)).toBe(code)
  })
})

describe('AC-9315.2 저장 파일이 깨진 달', () => {
  /** 불러오기 하나를 그 번호로 끝까지 간다. storeFail이면 달 칸 store.load를 그 번호로 거절한다 */
  async function loadOnce(worker: Fake, load: number, visible = DAY, storeFail?: string) {
    const channel = claimChannel(worker)
    const { stream, calls } = fakeStream(worker)
    const result = runClaimLoad(channel, stream, visible, () => {})
    calls[0].resolve(`m${load}`)
    await tick()
    worker.emit(monthOk(`m${load}`, load))
    await tick()
    calls[1].resolve(`memos${load}`)
    await tick()
    worker.emit(partOk('memos', `memos${load}`, load))
    await tick()
    if (storeFail) {
      calls[2].reject(storeFail)
      return result
    }
    calls[2].resolve(`store${load}`)
    await tick()
    worker.emit(partOk('store', `store${load}`, load))
    await tick()
    calls[3].resolve(`copy${load}`)
    await tick()
    worker.emit(partOk('store', `copy${load}`, load))
    return result
  }

  it('AC-9315.2: 달 칸 store.load가 E-STORE-BROKEN이면 지금처럼 실패하고, 다음 불러오기가 성공하면 그 달을 brokenMonths로 한 번 알린다', async () => {
    const worker = fakeWorker()
    await expect(loadOnce(worker, 1, DAY, 'E-STORE-BROKEN')).resolves.toEqual({ status: 'failed', code: 'E-STORE-BROKEN' })
    await expect(loadOnce(worker, 2)).resolves.toEqual({ status: 'ok', load: 2, brokenMonths: ['2026-10'] })
    // 알린 달은 잊는다: 그다음 불러오기에는 없다
    await expect(loadOnce(worker, 3)).resolves.toEqual({ status: 'ok', load: 3 })
  })

  it('AC-9315.2: 기간의 달이 여럿이면 그 달마다 알리고, 이번 불러오기에 들지 않은 달은 남겨 두었다가 그 달을 불러올 때 알린다', async () => {
    const worker = fakeWorker()
    const TWO = { from: '2026-10-28', to: '2026-11-03' }
    await loadOnce(worker, 1, TWO, 'E-STORE-BROKEN')
    await expect(loadOnce(worker, 2, { from: '2026-11-02', to: '2026-11-03' })).resolves.toEqual({ status: 'ok', load: 2, brokenMonths: ['2026-11'] })
    await expect(loadOnce(worker, 3, DAY)).resolves.toEqual({ status: 'ok', load: 3, brokenMonths: ['2026-10'] })
  })

  it('AC-9315.2: 다른 번호의 실패·설정 사본 호출의 E-STORE-BROKEN은 깨진 달로 기억하지 않는다', async () => {
    const worker = fakeWorker()
    await loadOnce(worker, 1, DAY, 'E-BIT-READ-FAILED')
    await expect(loadOnce(worker, 2)).resolves.toEqual({ status: 'ok', load: 2 })
    const channel = claimChannel(worker)
    const { stream, calls } = fakeStream(worker)
    const result = runClaimLoad(channel, stream, DAY, () => {})
    calls[0].resolve('m3')
    await tick()
    worker.emit(monthOk('m3', 3))
    await tick()
    calls[1].resolve('memos3')
    await tick()
    worker.emit(partOk('memos', 'memos3', 3))
    await tick()
    calls[2].resolve('store3')
    await tick()
    worker.emit(partOk('store', 'store3', 3))
    await tick()
    calls[3].reject('E-STORE-BROKEN')
    await expect(result).resolves.toEqual({ status: 'failed', code: 'E-STORE-BROKEN' })
    await expect(loadOnce(worker, 4)).resolves.toEqual({ status: 'ok', load: 4 })
  })

  it('AC-9315.2: 깨진 달은 Worker(탭)마다 따로다', async () => {
    const one = fakeWorker()
    await loadOnce(one, 1, DAY, 'E-STORE-BROKEN')
    await expect(loadOnce(fakeWorker(), 1)).resolves.toEqual({ status: 'ok', load: 1 })
    await expect(loadOnce(one, 2)).resolves.toEqual({ status: 'ok', load: 2, brokenMonths: ['2026-10'] })
  })
})

describe('memo-auto 처음 만들기 · 다듬기 물음(AC-10711.1 · AC-10711.2, design.md 11-1)', () => {
  const TODAY = '2026-12-10'
  const MADE: BuildResult = { kind: 'few', memos: 18 }
  const TUNED: TuneResult = { pending: [], asks: [], eval: { at: TODAY, from: '2026-12-01', to: TODAY, visits: 10, same: 4 }, months: {}, warns: [] }
  afterEach(() => vi.useRealTimers())

  it('AC-10711.1: sendMemoAutoOn은 memoAutoOn 하나만 보내고 답을 기다리지 않는다', () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    sendMemoAutoOn(channel, true)
    sendMemoAutoOn(channel, false)
    expect(worker.posted).toEqual([
      { type: 'memoAutoOn', on: true },
      { type: 'memoAutoOn', on: false },
    ])
  })

  it('AC-10711.1: askMemoAutoBuild는 새 물음 번호로 memoAutoBuild를 보내고 같은 번호 · 같은 종류 답으로 끝난다(다른 번호 답은 버린다)', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    const state = emptyState()
    let done = false
    const answer = askMemoAutoBuild(channel, { load, phrases: null, state, since: '2026-11-20', today: TODAY }).then((value) => {
      done = true
      return value
    })
    const sent = posted(worker, 'memoAutoBuild') as Extract<PrecheckFromScreen, { type: 'memoAutoBuild' }>[]
    expect(sent).toEqual([{ type: 'memoAutoBuild', ask: expect.any(Number), load, phrases: null, state, since: '2026-11-20', today: TODAY }])
    const ask = sent[0].ask
    worker.emit({ type: 'memoAutoBuild', ask: ask + 1, load, ok: true, result: MADE })
    worker.emit({ type: 'memoAutoTune', ask, load, ok: true, result: TUNED })
    await tick()
    expect(done).toBe(false)
    worker.emit({ type: 'memoAutoBuild', ask, load, ok: true, result: MADE })
    await expect(answer).resolves.toEqual({ type: 'memoAutoBuild', ask, load, ok: true, result: MADE })
  })

  it('AC-10711.1: askMemoAutoTune도 같다(켜고 끔 · 오늘 · 문구 · 기록을 싣는다). 물음 번호는 물을 때마다 새것이다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    const first = askMemoAutoTune(channel, { load, phrases: null, state: null, on: false, today: TODAY })
    const second = askMemoAutoTune(channel, { load, phrases: null, state: null, on: true, today: TODAY })
    const sent = posted(worker, 'memoAutoTune') as Extract<PrecheckFromScreen, { type: 'memoAutoTune' }>[]
    expect(sent.map(({ on, phrases, state, today }) => ({ on, phrases, state, today }))).toEqual([
      { on: false, phrases: null, state: null, today: TODAY },
      { on: true, phrases: null, state: null, today: TODAY },
    ])
    expect(sent[1].ask).toBeGreaterThan(sent[0].ask)
    worker.emit({ type: 'memoAutoTune', ask: sent[1].ask, load, ok: false })
    worker.emit({ type: 'memoAutoTune', ask: sent[0].ask, load, ok: true, result: TUNED })
    await expect(first).resolves.toEqual({ type: 'memoAutoTune', ask: sent[0].ask, load, ok: true, result: TUNED })
    await expect(second).resolves.toEqual({ type: 'memoAutoTune', ask: sent[1].ask, load, ok: false })
  })

  it('AC-10711.2: Worker가 시작하지 못했으면(죽음) 보내지 않고 바로 ok: false다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    worker.fire('error')
    await expect(askMemoAutoBuild(channel, { load, phrases: null, state: null, since: null, today: TODAY })).resolves.toMatchObject({ type: 'memoAutoBuild', load, ok: false })
    await expect(askMemoAutoTune(channel, { load, phrases: null, state: null, on: true, today: TODAY })).resolves.toMatchObject({ type: 'memoAutoTune', load, ok: false })
    expect(posted(worker, 'memoAutoBuild')).toEqual([])
    sendMemoAutoOn(channel, true)
    expect(posted(worker, 'memoAutoOn')).toEqual([])
  })

  it('AC-10711.2: 답이 정한 시간 안에 오지 않으면 ok: false로 끝난다(점검이 기다리다 멈추지 않게). Worker 시간(60초 · 30초)보다 길다', async () => {
    vi.useFakeTimers()
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const load = channel.startLoad()
    expect(MEMO_AUTO_WAIT.build).toBeGreaterThan(60_000)
    expect(MEMO_AUTO_WAIT.tune).toBeGreaterThan(30_000)
    let built: unknown = 'waiting'
    void askMemoAutoBuild(channel, { load, phrases: null, state: null, since: null, today: TODAY }).then((value) => (built = value))
    let tuned: unknown = 'waiting'
    void askMemoAutoTune(channel, { load, phrases: null, state: null, on: true, today: TODAY }).then((value) => (tuned = value))
    await vi.advanceTimersByTimeAsync(MEMO_AUTO_WAIT.tune - 1)
    expect([built, tuned]).toEqual(['waiting', 'waiting'])
    await vi.advanceTimersByTimeAsync(1)
    expect(tuned).toMatchObject({ type: 'memoAutoTune', load, ok: false })
    expect(built).toBe('waiting')
    await vi.advanceTimersByTimeAsync(MEMO_AUTO_WAIT.build - MEMO_AUTO_WAIT.tune)
    expect(built).toMatchObject({ type: 'memoAutoBuild', load, ok: false })
  })
})

describe('AC-19112.5 · AC-19109.4 폰 이어 주기 길(specs/phone-memo design.md 4-4)', () => {
  const KEY = {} as CryptoKey
  const SEALED = { iv: 'AAAAAAAAAAAAAAAA', body: 'AAAAAAAAAAAAAAAAAAAAAA==' }
  const SELECT = { mode: 'date', from: '2026-10-12', to: '2026-10-12', typed: '', chip: '', kind: 'day', day: '2026-10-12', rangeFrom: '2026-10-12', rangeTo: '2026-10-12' } as const

  it('AC-19112.5 phoneOpen · phoneSeal은 ask 번호로 답을 기다리고 잠긴 글만 지나간다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const opened = channel.ask({ type: 'phoneOpen', ask: 7, key: KEY, link: 'l', sealed: SEALED })
    const sealedAsk = channel.ask({ type: 'phoneSeal', ask: 8, key: KEY, link: 'l', what: { k: 'list', day: '2026-10-12' } })
    worker.emit({ type: 'phoneSeal', ask: 8, ok: true, sealed: SEALED })
    worker.emit({ type: 'phoneOpen', ask: 7, ok: true, cmd: { k: 'list', day: '2026-10-12' } })
    await expect(opened).resolves.toEqual({ type: 'phoneOpen', ask: 7, ok: true, cmd: { k: 'list', day: '2026-10-12' } })
    await expect(sealedAsk).resolves.toEqual({ type: 'phoneSeal', ask: 8, ok: true, sealed: SEALED })
  })

  it('AC-19109.4 · AC-19118.4 폰 입력은 시킨 짝 id(phone)를 실어 시키고 묶음마다 inputPart를 듣는다', async () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const parts: { from: number; total: number }[] = []
    const off = channel.onPart((part) => parts.push({ from: part.from, total: part.total }))
    const { started } = channel.startInput(3, 'selection', SELECT, { phone: 'link-1' })
    expect(worker.posted.at(-1)).toEqual({ type: 'buildInputBatch', run: 3, what: 'selection', selection: SELECT, phone: 'link-1' })
    worker.emit({ type: 'inputPart', run: 3, from: 0, total: 7 })
    worker.emit({ type: 'inputStart', run: 3, ok: true, count: 7, askPc: false })
    worker.emit({ type: 'inputPart', run: 3, from: 5, total: 7 })
    await expect(started).resolves.toMatchObject({ ok: true, count: 7 })
    expect(parts).toEqual([{ from: 0, total: 7 }, { from: 5, total: 7 }])
    off()
    worker.emit({ type: 'inputPart', run: 3, from: 6, total: 7 })
    expect(parts).toHaveLength(2)
  })

  it('AC-19705.2 · AC-19705.4 묶음마다 다시 읽기(reread)와 견준 뒤 넣기(planned)를 실어 시키고, 다시 읽어 달라는 말(phoneRefresh)을 듣는다', () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    const heard: number[] = []
    const off = channel.onRefresh((run) => heard.push(run))
    void channel.startInput(3, 'selection', SELECT, { phone: 'link-1', reread: true })
    expect(worker.posted.at(-1)).toEqual({ type: 'buildInputBatch', run: 3, what: 'selection', selection: SELECT, phone: 'link-1', reread: true })
    worker.emit({ type: 'phoneRefresh', run: 3 })
    expect(heard).toEqual([3])
    channel.tell({ type: 'phoneRefreshed', run: 3, ok: true })
    expect(worker.posted.at(-1)).toEqual({ type: 'phoneRefreshed', run: 3, ok: true })
    off()
    worker.emit({ type: 'phoneRefresh', run: 3 })
    expect(heard).toEqual([3])
    channel.tell({ type: 'inputPlan', what: 'resume', selection: SELECT })
    void channel.startInput(4, 'resume', SELECT, { planned: true })
    expect(worker.posted.slice(-2)).toEqual([{ type: 'inputPlan', what: 'resume', selection: SELECT }, { type: 'buildInputBatch', run: 4, what: 'resume', selection: SELECT, planned: true }])
  })

  it('AC-19111.1 phoneStop은 답 없이 보낸다', () => {
    const worker = fakeWorker()
    const channel = claimChannel(worker)
    channel.tell({ type: 'phoneStop' })
    expect(worker.posted.at(-1)).toEqual({ type: 'phoneStop' })
  })
})
