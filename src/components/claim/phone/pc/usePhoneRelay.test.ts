import { describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import { makeEcdh, makeSigner, publicOf } from '@/lib/phoneMemo/crypto'
import { PhoneLinkError } from '@/lib/phoneLink/errors'
import { createPhoneKeys, type KeyBox } from '@/lib/phoneLink/keys'
import type { LinkRow, PollReply } from '@/lib/phoneLink/server'
import type { Progress } from '@/types/bridge'
import type { TickSource } from '@/workers/tickClient'
import type { ErpRun } from '@/types/phoneMemo'
import type { PhoneCmd, PhoneSealWhat, PrecheckToScreen } from '@/types/precheck'
import { createPhoneRelay, type RelayDeps, type RelayView } from './usePhoneRelay'

// PC 청구 탭의 폰 이어 주기(specs/phone-memo design.md 4-4 · 4-5). 화면(UI)은 잠긴 글과 CryptoKey 손잡이만 다룬다(AC-19112.5).
// 서버 · 도우미 · Worker는 모두 가짜이고 값은 지어낸 것이다

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const OLD = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
/** 함께 이은 태블릿의 짝 */
const TAB = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
const SEALED = { iv: 'AAAAAAAAAAAAAAAA', body: 'c2VhbGVk' }
const NOW = Date.parse('2026-12-23T01:00:00Z')

function memoryBox(): KeyBox {
  const map = new Map<string, unknown>()
  return {
    all: async () => [...map.values()].map((row) => structuredClone(row)),
    get: async (role) => (map.has(role) ? structuredClone(map.get(role)) : undefined),
    put: async (record) => void map.set(record.role, structuredClone(record)),
    del: async (role) => void map.delete(role),
  }
}
/** 손으로 돌리는 시계 */
function manualTicks() {
  const made: { ms: number; fn: (() => void) | null }[] = []
  const make = (): TickSource => {
    const me = { ms: 0, fn: null as (() => void) | null }
    made.push(me)
    return {
      start: (ms, fn) => Object.assign(me, { ms, fn }),
      stop: () => Object.assign(me, { fn: null }),
    }
  }
  const fire = async () => {
    for (const t of made) t.fn?.()
    await flush()
  }
  return { make, made, fire }
}
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (let i = 0; i < 30; i++) await Promise.resolve()
}

async function phoneKeys() {
  const [ecdh, sign] = await Promise.all([makeEcdh(), makeSigner()])
  return { phoneKey: await publicOf(ecdh.publicKey), signKey: await publicOf(sign.publicKey) }
}

type Harness = Awaited<ReturnType<typeof setup>>
async function setup(options: { paired?: boolean; /** 태블릿도 이어져 있다 */ tablet?: boolean; helperLinks?: string[]; row?: Partial<LinkRow> | null; links?: 'fail'; over?: Partial<RelayDeps> } = {}) {
  const keys = createPhoneKeys(memoryBox(), () => NOW)
  const phone = await phoneKeys()
  if (options.paired) {
    const wait = await keys.waitPc(await keys.makePc(), LINK)
    await keys.finishPc(wait, { ...phone, label: 'Android 폰', pairedAt: '2026-12-23T00:30:00.000Z' })
  }
  if (options.tablet) {
    const wait = await keys.waitPc(await keys.makePc(), TAB)
    await keys.finishPc(wait, { ...(await phoneKeys()), label: 'Android 태블릿', pairedAt: '2026-12-23T00:40:00.000Z' })
  }
  let row: LinkRow | null = options.row === null ? null : { state: options.paired ? 'on' : 'wait', pcKey: null, pcNonce: null, phoneKey: null, signKey: null, label: null, pairedAt: options.paired ? '2026-12-23T00:30:00.000Z' : null, pcSeen: null, phoneSeen: '2026-12-23T00:59:30.000Z', ...options.row }
  let polled: PollReply = { state: 'on', otherSeen: '2026-12-23T00:59:30.000Z', msgs: [] }
  /** 다른 짝 id의 서버 줄(다른 브라우저 짝). 없으면 이 짝 줄과 같다 */
  const others = new Map<string, LinkRow | null>()
  if (options.tablet) others.set(TAB, { ...row!, state: 'on', pairedAt: '2026-12-23T00:40:00.000Z', phoneSeen: null })
  /** 다른 짝의 묻기 답 */
  const otherPolls = new Map<string, PollReply>()
  /** 잠근 글마다 무엇이었나: 서버로 나간 차례(wire)를 본다 */
  const kinds = new WeakMap<object, string>()
  const wire: string[] = []
  /** 어느 짝에 무엇이 나갔나 */
  const sentTo: [string, string][] = []
  const server = {
    open: vi.fn(async () => LINK),
    findWaiting: vi.fn(async () => null),
    join: vi.fn(async () => true),
    readLink: vi.fn(async (link: string) => (others.has(link) ? others.get(link)! : row)),
    /** 드러내기: 참이면 서버 줄에 PC 열쇠 · 한 번 값이 들어간다 */
    reveal: vi.fn(async (_link: string, pcKey: string, pcNonce: string) => {
      if (row) row = { ...row, pcKey, pcNonce }
      return true
    }),
    on: vi.fn(async () => true),
    off: vi.fn<(link: string) => Promise<boolean>>(async () => true),
    send: vi.fn(async (link: string, _side: string, sealed: object) => {
      sentTo.push([link, kinds.get(sealed) ?? '?'])
      wire.push(kinds.get(sealed) ?? '?')
      return 1
    }),
    poll: vi.fn<(link: string, side: string, after: number) => Promise<PollReply>>(async (link) => {
      if (link !== LINK) {
        const reply = otherPolls.get(link) ?? { state: 'on' as const, otherSeen: null, msgs: [] }
        otherPolls.set(link, { ...reply, msgs: [] })
        return reply
      }
      const reply = polled
      polled = { ...polled, msgs: [] }
      return reply
    }),
  }
  const helper = { links: (options.helperLinks ?? [...(options.paired ? [LINK] : []), ...(options.tablet ? [TAB] : [])]).map((link) => ({ link, label: 'Android 폰', pairedAt: '2026-12-23T00:30:00.000Z' })), paired: true, registered: true, period: { from: '2026-12-01', to: '2026-12-23', idle: 600 } as { from: string | null; to: string | null; idle: number | null } }
  /** ERP 마감(specs/phone-erp): 도우미가 새 판인가 · 도우미가 채우는 중인 것 */
  const erp = { ready: false, run: null as ErpRun | null }
  /** 비트를 저절로 여는 도우미인가(specs/bit-open AC-19603.2) */
  const bit = { opens: false }
  let pairDone: ((value: { paired: boolean }) => void) | null = null
  let pairFail: ((error: unknown) => void) | null = null
  const call = vi.fn(async (cmd: string): Promise<unknown> => {
    if (cmd === 'phone.links') {
      if (options.links === 'fail') throw new Error('E-EXT-UNKNOWN')
      return { links: helper.links }
    }
    if (cmd === 'phone.pair')
      return new Promise((resolve, reject) => {
        pairDone = resolve
        pairFail = reject
      })
    if (cmd === 'phone.off') return { ok: true }
    if (cmd === 'bit.listPeriod') return helper.period
    if (cmd === 'bit.check') return { registered: helper.registered, steps: [{ ok: true }], institutionCode: '12345678' }
    if (cmd === 'erp.fillState') return erp.run ? { v: 1, state: 'run', run: erp.run } : { v: 1, state: 'none' }
    throw new Error(`모르는 명령 ${cmd}`)
  })
  // 가짜 Worker: phoneOpen은 정해 둔 cmd, phoneSeal은 늘 같은 잠긴 글
  const opened: PhoneCmd[] = []
  /** phoneOpen을 이 번호로 거절한다(차례로 하나씩) */
  const openRefuse: string[] = []
  const sealedWhat: PhoneSealWhat[] = []
  const sealRefuse = new Map<string, string>()
  /** 이 종류의 잠그기를 붙잡아 둔다(풀 때까지 답하지 않는다) */
  const holds = new Map<string, Promise<void>>()
  let inputBusy = false
  const parts = new Set<(part: Extract<PrecheckToScreen, { type: 'inputPart' }>) => void>()
  const refreshAsks = new Set<(run: number) => void>()
  const told: unknown[] = []
  let inputs: { run: number; started: (m: Extract<PrecheckToScreen, { type: 'inputStart' }>) => void; finished: (m: Extract<PrecheckToScreen, { type: 'inputDone' }>) => void; selection: unknown; options: unknown }[] = []
  let ask = 0
  let run = 0
  const channel = {
    nextAsk: () => ++ask,
    nextRun: () => ++run,
    ask: vi.fn(async (message: { type: string; ask: number; link?: string; key?: CryptoKey; what?: PhoneSealWhat }) => {
      if (message.type === 'phoneOpen') {
        const refusedOpen = openRefuse.shift()
        if (refusedOpen) {
          opened.shift()
          return { type: 'phoneOpen', ask: message.ask, ok: false, code: refusedOpen }
        }
        const cmd = opened.shift()
        return cmd ? { type: 'phoneOpen', ask: message.ask, ok: true, cmd } : { type: 'phoneOpen', ask: message.ask, ok: false, code: 'E-PHONE-BAD' }
      }
      sealedWhat.push(message.what!)
      await holds.get(message.what!.k)
      const refused = sealRefuse.get(message.what!.k)
      if (refused) return { type: 'phoneSeal', ask: message.ask, ok: false, code: refused }
      const sealed = { ...SEALED }
      kinds.set(sealed, message.what!.k)
      return { type: 'phoneSeal', ask: message.ask, ok: true, sealed }
    }),
    startInput: vi.fn((number: number, _what: string, selection: unknown, opts?: unknown) => {
      let started!: (m: Extract<PrecheckToScreen, { type: 'inputStart' }>) => void
      let finished!: (m: Extract<PrecheckToScreen, { type: 'inputDone' }>) => void
      const out = { started: new Promise<Extract<PrecheckToScreen, { type: 'inputStart' }>>((r) => (started = r)), finished: new Promise<Extract<PrecheckToScreen, { type: 'inputDone' }>>((r) => (finished = r)) }
      inputs.push({ run: number, started, finished, selection, options: opts })
      return out
    }),
    onPart: (fn: (part: Extract<PrecheckToScreen, { type: 'inputPart' }>) => void) => {
      parts.add(fn)
      return () => void parts.delete(fn)
    },
    onRefresh: vi.fn((fn: (run: number) => void) => {
      refreshAsks.add(fn)
      return () => void refreshAsks.delete(fn)
    }),
    tell: vi.fn((message: unknown) => void told.push(message)),
    keptMemo: () => null,
    keepMemo: vi.fn(),
    inputBusy: () => inputBusy,
    setInputBusy: vi.fn((next: boolean) => void (inputBusy = next)),
  }
  const progress = new Set<(p: Progress) => void>()
  const ticks = manualTicks()
  const clock = { now: NOW }
  let msgId = 100
  const state = { busy: false, fresh: true, loads: true, has: true }
  const load = vi.fn<(day: string, to?: string) => Promise<boolean>>(async () => state.loads)
  /** 불러온 기간에 있는지 물은 날 */
  const has = vi.fn<(day: string, to?: string) => boolean>(() => state.has)
  const deps: RelayDeps = {
    keys,
    server: server as unknown as RelayDeps['server'],
    makeTicks: ticks.make,
    call: call as unknown as RelayDeps['call'],
    channel: channel as unknown as RelayDeps['channel'],
    onProgress: (fn) => {
      progress.add(fn)
      return () => void progress.delete(fn)
    },
    busy: () => state.busy,
    reading: () => false,
    has,
    load,
    fresh: vi.fn(async () => state.fresh),
    prepare: vi.fn(),
    erpReady: () => erp.ready,
    opensBit: () => bit.opens,
    readErp: async () => ({ hospital: '가상의원', settings: null }),
    wait: vi.fn(async () => undefined),
    now: () => clock.now,
    ...options.over,
  }
  const relay = createPhoneRelay(deps)
  const views: RelayView[] = []
  relay.subscribe((view) => views.push(view))
  return {
    relay,
    clock,
    keys,
    server,
    call,
    channel,
    ticks,
    state,
    load,
    has,
    views,
    opened,
    sealedWhat,
    sealRefuse,
    openRefuse,
    wire,
    others,
    sentTo,
    told,
    deps,
    setInputBusy: (next: boolean) => (inputBusy = next),
    hold(k: string) {
      let release!: () => void
      holds.set(k, new Promise<void>((resolve) => (release = resolve)))
      return () => {
        holds.delete(k)
        release()
      }
    },
    phone,
    helper,
    erp,
    bit,
    get inputs() {
      return inputs
    },
    set inputs(next) {
      inputs = next
    },
    setRow: (next: Partial<LinkRow> | null) => (row = next === null ? null : { ...row!, ...next }),
    resolvePair: (paired: boolean) => pairDone?.({ paired }),
    rejectPair: (error: unknown) => pairFail?.(error),
    phoneSays: async (...cmds: PhoneCmd[]) => {
      opened.push(...cmds)
      polled = { ...polled, msgs: cmds.map(() => ({ id: ++msgId, iv: SEALED.iv, body: SEALED.body })) }
      await ticks.fire()
      await flush()
    },
    /** 태블릿이 보낸 글 */
    tabSays: async (...cmds: PhoneCmd[]) => {
      opened.push(...cmds)
      otherPolls.set(TAB, { state: 'on', otherSeen: null, msgs: cmds.map(() => ({ id: ++msgId, iv: SEALED.iv, body: SEALED.body })) })
      await ticks.fire()
      await flush()
    },
    setTabPolled: (next: PollReply) => void otherPolls.set(TAB, next),
    setPolled: (next: Partial<PollReply>) => (polled = { ...polled, ...next }),
    /** Worker가 다음 묶음 앞에 저장된 작업을 다시 읽어 달라고 한다 */
    askRefresh: (run: number) => refreshAsks.forEach((fn) => fn(run)),
    refreshAsks,
    part: (from: number, total: number) => parts.forEach((fn) => fn({ type: 'inputPart', run: inputs.at(-1)!.run, from, total })),
    progress: (done: number, total: number) => progress.forEach((fn) => fn({ id: 'run-1', done, total })),
  }
}
const last = (h: Harness) => h.relay.view()

describe('AC-19104 · AC-19115.2 PC 짝짓기', () => {
  it('AC-19104.2 짝이 없으면 [폰 연결하기] 카드(off)다', async () => {
    const h = await setup()
    await h.relay.start()
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19115.2 도우미가 phone.links를 모르면(옛 판 · 확장 길) 카드가 없다', async () => {
    const h = await setup({ links: 'fail' })
    await h.relay.start()
    expect(last(h)).toEqual({ k: 'none' })
  })

  it('AC-19115.2 phone.links 답 모양이 틀리면(목록 없음) 카드가 없고 던지지 않는다', async () => {
    const h = await setup()
    h.call.mockImplementationOnce(async () => ({ days: [] }))
    await h.relay.start()
    expect(last(h)).toEqual({ k: 'none' })
  })

  it('AC-19104.3 [폰 연결하기]는 새 짝을 열고 기다리는 카드(wait)가 된다', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    expect(h.server.open).toHaveBeenCalledTimes(1)
    expect((await h.keys.load('pc', LINK))?.stage).toBe('wait')
    expect(last(h)).toEqual({ k: 'wait' })
  })

  it('AC-19104.5 · AC-19104.6 폰이 열쇠를 넣으면 먼저 PC 열쇠 · 한 번 값을 드러내고(phone_link_reveal) 도우미 phone.pair를 부르고, [연결]이면 phone_link_on · 열쇠 저장 · 연결됨', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    expect(h.server.reveal).not.toHaveBeenCalled()
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    await h.ticks.fire()
    const pc = await h.keys.load('pc', LINK)
    if (pc?.stage !== 'wait') throw new Error('wait')
    expect(h.server.reveal).toHaveBeenCalledTimes(1)
    expect(h.server.reveal).toHaveBeenCalledWith(LINK, pc.pcKey, pc.pcNonce)
    expect(h.call).toHaveBeenCalledWith('phone.pair', { link: LINK, pcKey: pc.pcKey, pcNonce: pc.pcNonce, phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    // 드러내기가 도우미 창보다 먼저다
    expect(h.server.reveal.mock.invocationCallOrder[0]).toBeLessThan(h.call.mock.invocationCallOrder[h.call.mock.calls.findIndex(([cmd]) => cmd === 'phone.pair')])
    // 도우미 창을 기다리는 동안 시계가 또 돌아도 다시 드러내지 않는다
    await h.ticks.fire()
    expect(h.server.reveal).toHaveBeenCalledTimes(1)
    h.setRow({ state: 'on', pairedAt: '2026-12-23T01:00:00.000Z' })
    h.resolvePair(true)
    // 잠금 열쇠 만들기(진짜 WebCrypto)는 작은 기다림보다 오래 걸릴 수 있다
    await vi.waitFor(async () => expect((await h.keys.load('pc', LINK))?.stage).toBe('on'))
    expect(h.server.on).toHaveBeenCalledWith(LINK)
    expect(last(h)).toMatchObject({ k: 'on', devices: [{ link: LINK, label: 'Android 폰' }], adding: false })
  })

  it('AC-19104.5 드러내기가 거절되면(그새 짝이 바뀜 · 이미 드러냄 · 잠금 값이 다름) 도우미 창을 띄우지 않고 짝을 off로 하고 열쇠를 지우고 처음으로', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    h.server.reveal.mockResolvedValueOnce(false)
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    await h.ticks.fire()
    expect(h.server.reveal).toHaveBeenCalledTimes(1)
    expect(h.call).not.toHaveBeenCalledWith('phone.pair', expect.anything())
    expect(h.server.off).toHaveBeenCalledWith(LINK)
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })
    await h.ticks.fire()
    expect(h.server.reveal).toHaveBeenCalledTimes(1)
  })

  it('AC-19104.5 드러내기를 서버에 못 보내면(E-PHONE-LINK) 도우미 창을 띄우지 않고 끊고 그 번호를 PC ①에 보인다', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    h.server.reveal.mockRejectedValueOnce(new PhoneLinkError('E-PHONE-LINK'))
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    await h.ticks.fire()
    expect(h.call).not.toHaveBeenCalledWith('phone.pair', expect.anything())
    expect(h.server.off).toHaveBeenCalledWith(LINK)
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: 'E-PHONE-LINK' })
  })

  it('AC-19105.1 도우미가 phone.pair를 오류로 거절하면(등록 없음 E-PHONE-NOT-PAIRED 등) 짝을 off로 하고 열쇠를 지우고 그 번호를 PC ①에 보인다', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    await h.ticks.fire()
    h.rejectPair(new BridgeError('E-PHONE-NOT-PAIRED'))
    await flush()
    expect(h.server.off).toHaveBeenCalledWith(LINK)
    expect(h.server.on).not.toHaveBeenCalled()
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: 'E-PHONE-NOT-PAIRED' })

    // 번호 없는 실패는 번호 없이 처음으로
    const odd = await setup()
    await odd.relay.start()
    await odd.relay.connect()
    odd.setRow({ state: 'meet', phoneKey: odd.phone.phoneKey, signKey: odd.phone.signKey, label: 'Android 폰' })
    await odd.ticks.fire()
    odd.rejectPair(new Error('boom'))
    await flush()
    expect(odd.server.off).toHaveBeenCalledWith(LINK)
    expect(await odd.keys.load('pc', LINK)).toBeNull()
    expect(odd.relay.view()).toEqual({ k: 'off', code: null })
  })

  it('AC-19104.7 도우미 창 [취소]면 짝을 off로 하고 열쇠를 지우고 처음으로', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    await h.ticks.fire()
    h.resolvePair(false)
    await flush()
    expect(h.server.off).toHaveBeenCalledWith(LINK)
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19104.7 도우미 창을 기다리는 사이 PC [취소]가 먼저면, 뒤늦게 [연결]이 와도 도우미 짝을 phone.off로 지우고 처음 그대로다', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    await h.ticks.fire()
    await h.relay.cancel()
    h.resolvePair(true)
    await flush()
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: LINK })
    expect(h.server.on).not.toHaveBeenCalled()
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19104.7 PC [취소] · 10분 지남 · 폰이 끊음(off)이면 처음으로', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    await h.relay.cancel()
    expect(h.server.off).toHaveBeenCalledWith(LINK)
    expect(last(h)).toEqual({ k: 'off', code: null })

    const late = await setup()
    await late.relay.start()
    await late.relay.connect()
    late.clock.now += 10 * 60_000 + 1
    await late.ticks.fire()
    expect(late.relay.view()).toEqual({ k: 'off', code: null })
    expect(await late.keys.load('pc', LINK)).toBeNull()

    const gone = await setup()
    await gone.relay.start()
    await gone.relay.connect()
    gone.setRow({ state: 'off' })
    await gone.ticks.fire()
    expect(gone.relay.view()).toEqual({ k: 'off', code: null })
    expect(await gone.keys.load('pc', LINK)).toBeNull()
  })
})

describe('AC-19112 연결된 PC', () => {
  it('AC-19112.1 · AC-19112.2 짝이 있으면 연결됨 카드이고 4초 시계로 phone_poll을 부른다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    expect(last(h)).toEqual({ k: 'on', devices: [{ link: LINK, label: 'Android 폰', pairedAt: '2026-12-23T00:30:00.000Z', seen: '2026-12-23T00:59:30.000Z' }], adding: false, run: null, code: null })
    expect(h.ticks.made.some((t) => t.ms === 4000 && t.fn)).toBe(true)
    expect(h.server.poll).toHaveBeenCalledWith(LINK, 'pc', 0)
  })

  it('AC-19112.3 [연결 끊기]는 도우미 phone.off · phone_link_off · 열쇠 지우기', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.relay.disconnect(LINK)
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: LINK })
    expect(h.server.off).toHaveBeenCalledWith(LINK)
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19112.4 도우미에 이 브라우저 짝이 없으면 열쇠를 지우고 처음으로. 서버에서 살아 있는 다른 짝(다른 브라우저 · 크롬 사람)은 지우지 않는다', async () => {
    const h = await setup({ paired: true, helperLinks: [OLD] })
    await h.relay.start()
    expect(h.call).not.toHaveBeenCalledWith('phone.off', expect.anything())
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })

    const live = await setup({ paired: true, helperLinks: [LINK, OLD] })
    await live.relay.start()
    expect(live.relay.view()).toMatchObject({ k: 'on' })
    expect(live.call).not.toHaveBeenCalledWith('phone.off', expect.anything())
  })

  it('AC-19112.4 서버가 끝낸(off) 짝만 도우미에서 phone.off로 지운다: 이 브라우저 짝과 열쇠 없이 도우미에만 남은 끝난 짝', async () => {
    const h = await setup({ paired: true, helperLinks: [LINK, OLD], row: { state: 'off' } })
    const ALIVE = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
    h.helper.links.push({ link: ALIVE, label: 'iPhone', pairedAt: '2026-12-23T00:30:00.000Z' })
    h.others.set(ALIVE, { state: 'on', pcKey: null, pcNonce: null, phoneKey: null, signKey: null, label: null, pairedAt: null, pcSeen: null, phoneSeen: null })
    await h.relay.start()
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: LINK })
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: OLD })
    expect(h.call).not.toHaveBeenCalledWith('phone.off', { link: ALIVE })
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19112.2 다시 연 청구 탭은 처리한 폰 글 번호 뒤부터 받아, 지난 한 시간의 고치기 · 넣기를 다시 처리하지 않는다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'edit', day: '2026-12-22', ok: true }, { k: 'input', day: '2026-12-22', count: 7 })
    expect(h.inputs).toHaveLength(1)
    expect(await h.keys.load('pc', LINK)).toMatchObject({ read: 102 })
    h.relay.dispose()
    const opens = () => h.channel.ask.mock.calls.filter(([m]) => m.type === 'phoneOpen').length
    const before = opens()
    const again = createPhoneRelay(h.deps)
    // 서버는 한 시간 동안 같은 글을 그대로 준다
    h.setPolled({ msgs: [101, 102].map((id) => ({ id, iv: SEALED.iv, body: SEALED.body })) })
    await again.start()
    await h.ticks.fire()
    expect(h.server.poll).toHaveBeenLastCalledWith(LINK, 'pc', 102)
    expect(opens()).toBe(before)
    expect(h.inputs).toHaveLength(1)
    again.dispose()
  })

  it('AC-19112.4 서버가 off면 열쇠를 지우고 처음으로, 묻기 중에 off가 와도 같다', async () => {
    const h = await setup({ paired: true, row: { state: 'off' } })
    await h.relay.start()
    expect(await h.keys.load('pc', LINK)).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })

    const later = await setup({ paired: true })
    await later.relay.start()
    later.setPolled({ state: 'off' })
    await later.ticks.fire()
    expect(await later.keys.load('pc', LINK)).toBeNull()
    expect(later.relay.view()).toEqual({ k: 'off', code: null })
  })

  it('AC-19113.3 관리자 보는 중(짝 줄이 안 보임)이면 카드가 없다', async () => {
    const h = await setup({ paired: true, row: null })
    await h.relay.start()
    expect(last(h)).toEqual({ k: 'none' })
    expect(h.server.poll).not.toHaveBeenCalled()
  })
})

describe('AC-19112.5 · AC-19107.1 폰 글 이어 주기', () => {
  it('AC-19112.5 받은 잠긴 글을 그대로 Worker에 넘기고, Worker가 잠근 글을 그대로 보낸다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'ask' })
    expect(h.channel.ask).toHaveBeenCalledWith(expect.objectContaining({ type: 'phoneOpen', link: LINK, sealed: SEALED }))
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true })
    expect(h.server.send).toHaveBeenCalledWith(LINK, 'pc', SEALED)
  })

  it('AC-19106.1 비트 내원내역 기간을 못 읽으면 기간 없음 · 준비 안 됨', async () => {
    const h = await setup({ paired: true })
    h.helper.period = { from: null, to: null, idle: 600 }
    await h.relay.start()
    await h.phoneSays({ k: 'ask' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'state', period: null, institution: '12345678', ready: false })
  })

  it('AC-19603.2 비트를 저절로 여는 도우미면 opens를 더하고, 내원내역 기간이 없어도 등록이 끝났으면 준비됨이다', async () => {
    const h = await setup({ paired: true })
    h.bit.opens = true
    await h.relay.start()
    await h.phoneSays({ k: 'ask' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'state', period: { from: '2026-12-01', to: '2026-12-23' }, institution: '12345678', ready: true, opens: true })
    h.helper.period = { from: null, to: null, idle: 600 }
    await h.phoneSays({ k: 'ask' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'state', period: null, institution: '12345678', ready: true, opens: true })
    h.helper.registered = false
    await h.phoneSays({ k: 'ask' })
    expect(h.sealedWhat.at(-1)).toMatchObject({ ready: false, opens: true })
  })

  it('AC-19107.1 이미 불러온 날이어도 늘 비트에서 다시 읽은 뒤 목록을 잠가 보낸다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    expect(h.load).toHaveBeenCalledWith('2026-12-22', undefined)
    expect(h.load).toHaveBeenCalledTimes(1)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'list', day: '2026-12-22' })
    expect(h.server.send).toHaveBeenLastCalledWith(LINK, 'pc', SEALED)
  })

  it('AC-19107.1 불러오지 못하면 목록 대신 E-CLAIM-PARTIAL', async () => {
    const h = await setup({ paired: true })
    h.state.loads = false
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-21' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-CLAIM-PARTIAL', about: 'list' })
  })

  it('AC-19107.1 PC에서 사람이 쓰는 중이면 불러오지 않고 E-PHONE-BUSY', async () => {
    const h = await setup({ paired: true })
    h.state.busy = true
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-21' })
    expect(h.load).not.toHaveBeenCalled()
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'list' })
  })

  it('AC-19107.1 Worker가 목록을 잠그지 못하면 그 번호를 오류 글로 보낸다', async () => {
    const h = await setup({ paired: true })
    h.sealRefuse.set('list', 'E-PHONE-NEED-PC')
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-NEED-PC', about: 'list' })
  })

  it('AC-19108.2 고치기는 Worker가 이미 적용했고 PC는 새 목록을 보낸다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'edit', day: '2026-12-22', ok: true })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'list', day: '2026-12-22' })
  })

  it('AC-19108.2 Worker가 고치기를 하지 못했다고(ok:false) 답하면 새 목록 대신 그 번호의 오류(about edit)를 보낸다. 모르는 번호면 E-PHONE-CHANGED', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'edit', day: '2026-12-22', ok: false, code: 'E-PHONE-BUSY' } as PhoneCmd)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'edit' })
    await h.phoneSays({ k: 'edit', day: '2026-12-22', ok: false, code: 'E-NOT-A-CODE' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-CHANGED', about: 'edit' })
    expect(h.sealedWhat).not.toContainEqual({ k: 'list', day: '2026-12-22' })
  })

  it('AC-19108.2 Worker가 글을 풀며 E-PHONE-BAD 말고 다른 번호(바쁨 · 저장 실패)로 거절하면 그 번호를 오류(about edit)로 보낸다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    h.openRefuse.push('E-STORE-FAILED')
    await h.phoneSays({ k: 'edit', day: '2026-12-22', ok: true })
    expect(h.sealedWhat).toEqual([{ k: 'error', code: 'E-STORE-FAILED', about: 'edit' }])
  })

  it('AC-19109.3 폰 글을 Worker에 풀어 달라기 전마다 PC 메모 칸과 같은 특정내역 · 상병 설정을 먼저 알린다(prepare)', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    const prepare = h.deps.prepare as unknown as ReturnType<typeof vi.fn>
    expect(prepare).toHaveBeenCalled()
    const firstOpen = h.channel.ask.mock.calls.findIndex(([m]) => m.type === 'phoneOpen')
    expect(prepare.mock.invocationCallOrder[0]).toBeLessThan(h.channel.ask.mock.invocationCallOrder[firstOpen])
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'list', day: '2026-12-22' })
  })

  it('AC-19116.6 폰이 저절로 부른 목록(auto)은 그 PC를 2분 넘게 쓰지 않았을 때만 불러온다. 쓰는 중이거나 모르면 E-PHONE-BUSY, 사람이 부른 목록은 지금처럼', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    for (const idle of [0, 119, null]) {
      h.helper.period = { from: '2026-12-01', to: '2026-12-23', idle }
      await h.phoneSays({ k: 'list', day: '2026-12-23', auto: true })
      expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'list' })
    }
    expect(h.load).not.toHaveBeenCalled()
    h.helper.period = { from: '2026-12-01', to: '2026-12-23', idle: 120 }
    await h.phoneSays({ k: 'list', day: '2026-12-23', auto: true })
    expect(h.load).toHaveBeenCalledTimes(1)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'list', day: '2026-12-23' })
    h.helper.period = { from: '2026-12-01', to: '2026-12-23', idle: 0 }
    await h.phoneSays({ k: 'list', day: '2026-12-23' })
    expect(h.load).toHaveBeenCalledTimes(2)
  })

  it('AC-19116.6 기간 읽기가 실패하면(내원내역 창 없음 등) 저절로 부른 목록은 불러오지 않는다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    h.call.mockRejectedValue(new BridgeError('E-BIT-LIST-WINDOW'))
    await h.phoneSays({ k: 'list', day: '2026-12-23', auto: true })
    expect(h.load).not.toHaveBeenCalled()
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'list' })
  })

  it('AC-19107.1 목록 · 오류 · 상태 보내기가 실패하면 세 번까지 해 보고, 그래도 안 되면 PC 카드에 그 번호를 보인다. 다음에 보내지면 거둔다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    h.server.send.mockRejectedValueOnce(new PhoneLinkError()).mockRejectedValueOnce(new PhoneLinkError())
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    expect(h.server.send).toHaveBeenCalledTimes(3)
    expect(last(h)).toMatchObject({ k: 'on', code: null })
    h.server.send.mockRejectedValue(new PhoneLinkError())
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    expect(h.server.send).toHaveBeenCalledTimes(6)
    expect(last(h)).toMatchObject({ k: 'on', code: 'E-PHONE-LINK' })
    h.server.send.mockReset()
    h.server.send.mockResolvedValue(1)
    await h.phoneSays({ k: 'ask' })
    expect(h.server.send).toHaveBeenCalledTimes(1)
    expect(last(h)).toMatchObject({ k: 'on', code: null })
  })

  it('AC-19107.1 잠근 글이 서버 한도보다 크면(E-PHONE-TOO-BIG) 다시 보내지 않고 그 번호를 오류 글로 보낸다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    h.server.send.mockRejectedValueOnce(new PhoneLinkError('E-PHONE-TOO-BIG'))
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    expect(h.server.send).toHaveBeenCalledTimes(2)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-TOO-BIG', about: 'list' })
  })

  it('AC-19107.1 PC 청구 탭이 입력 중(inputBusy)이면 폰 목록 · 넣기에 E-PHONE-BUSY', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    h.setInputBusy(true)
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'list' })
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 7 })
    expect(h.inputs).toHaveLength(0)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'input' })
  })

  it('AC-19112.5 풀지 못한 글은 오류 번호만 남기고 묻기를 멈추지 않는다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays() // 빈 cmd → 가짜 Worker가 E-PHONE-BAD
    h.opened.length = 0
    h.setPolled({ msgs: [{ id: 9999, iv: SEALED.iv, body: SEALED.body }] })
    await h.ticks.fire()
    expect(last(h)).toMatchObject({ k: 'on' })
    expect(h.server.send).not.toHaveBeenCalledWith(LINK, 'pc', expect.objectContaining({ body: expect.stringContaining('E-PHONE') }))
  })
})

describe('AC-19109.5 · AC-19111.1 폰이 시킨 입력', () => {
  async function running() {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 7 })
    return h
  }

  it('AC-19109.5 폰 [넣기]면 그날 고르기로 phone 입력을 시키고, 카드가 넣는 중이 되고 진행을 잠가 보낸다', async () => {
    const h = await running()
    expect(h.inputs).toHaveLength(1)
    expect(h.inputs[0].selection).toMatchObject({ mode: 'date', kind: 'day', day: '2026-12-22' })
    expect(h.inputs[0].options).toEqual({ phone: LINK })
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    h.part(0, 7)
    await flush()
    expect(last(h)).toMatchObject({ k: 'on', run: { day: '2026-12-22', done: 0, total: 7, stopping: false } })
    h.clock.now += 2000
    h.progress(2, 5)
    await flush()
    expect(last(h)).toMatchObject({ run: { done: 2, total: 7 } })
    expect(h.sealedWhat).toContainEqual({ k: 'run', done: 2 })
    h.part(5, 7)
    h.clock.now += 2000
    h.progress(1, 2)
    await flush()
    expect(last(h)).toMatchObject({ run: { done: 6, total: 7 } })
    expect(h.sealedWhat).toContainEqual({ k: 'run', done: 6 })
  })

  it('AC-19109.5 진행 글은 2초에 한 번과 묶음이 바뀔 때만 보내고(서버 한도 1시간 300글), 미룬 마지막 수는 다음 시계에 늘 보낸다. 카드는 늘 지금 수다', async () => {
    const h = await running()
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    const runs = () => h.sealedWhat.filter((what) => what.k === 'run').map((what) => (what as { done: number }).done)
    h.part(0, 7)
    await flush()
    expect(runs()).toEqual([0])
    h.progress(1, 5)
    h.progress(2, 5)
    await flush()
    expect(runs()).toEqual([0])
    expect(last(h)).toMatchObject({ run: { done: 2 } })
    h.clock.now += 2000
    h.progress(3, 5)
    await flush()
    expect(runs()).toEqual([0, 3])
    h.part(5, 7)
    await flush()
    expect(runs()).toEqual([0, 3, 5])
    h.progress(1, 2)
    await h.ticks.fire()
    expect(runs()).toEqual([0, 3, 5])
    h.clock.now += 2000
    await h.ticks.fire()
    expect(runs()).toEqual([0, 3, 5, 6])
    h.clock.now += 2000
    await h.ticks.fire()
    expect(runs()).toEqual([0, 3, 5, 6])
  })

  it('AC-19109.6 끝 글은 앞서 보내던 진행 글보다 먼저 나가지 않고(보내기 차례 줄), 끝난 뒤에 온 진행은 보내지 않는다', async () => {
    const h = await running()
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    await flush()
    const release = h.hold('run')
    h.part(0, 7)
    h.inputs[0].finished({ type: 'inputDone', run: h.inputs[0].run, ok: true, result: { status: 'finished', entered: 7 } as never })
    await flush()
    release()
    await flush()
    h.clock.now += 5000
    h.progress(3, 5)
    await h.ticks.fire()
    expect(h.wire.filter((kind) => kind === 'run' || kind === 'done')).toEqual(['run', 'done'])
  })

  it('AC-19109.5 폰 넣기 동안 청구 입력 중(setInputBusy)으로 두어 PC [비트에 입력]을 막고, 끝나면 푼다', async () => {
    const h = await running()
    expect(h.channel.setInputBusy).toHaveBeenLastCalledWith(true)
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    h.inputs[0].finished({ type: 'inputDone', run: h.inputs[0].run, ok: true, result: { status: 'finished', entered: 7 } as never })
    await flush()
    expect(h.channel.setInputBusy).toHaveBeenLastCalledWith(false)
    expect(last(h)).toMatchObject({ run: null })
  })

  it('AC-19109.3 PC 설정이 바뀌었으면(PC [비트에 입력] 앞과 같은 확인) 폰 넣기는 넣지 않고 E-PHONE-CHANGED(about input)를 보낸다', async () => {
    const h = await setup({ paired: true })
    h.state.fresh = false
    await h.relay.start()
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 7 })
    expect(h.inputs).toHaveLength(0)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-CHANGED', about: 'input' })
    expect(last(h)).toMatchObject({ k: 'on', run: null })
  })

  it('AC-19109.6 끝나면 끝 글을 잠가 보내고 결과를 메모 칸에 남기고 넣는 중을 끝낸다', async () => {
    const h = await running()
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    const result = { status: 'finished', entered: 7 } as never
    h.inputs[0].finished({ type: 'inputDone', run: h.inputs[0].run, ok: true, result })
    await flush()
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'done' })
    expect(h.channel.keepMemo).toHaveBeenCalledWith({ result, bit: null })
    expect(last(h)).toMatchObject({ k: 'on', run: null })
  })

  it('AC-19109.7 Worker가 시작을 거절하면 그 번호를 오류 글로 보낸다', async () => {
    const h = await running()
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: false, code: 'E-PHONE-NEED-PC' })
    await flush()
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-NEED-PC', about: 'input' })
    expect(last(h)).toMatchObject({ k: 'on', run: null })
  })

  it('AC-19109.7 PC에서 사람이 쓰는 중이면 넣지 않고 E-PHONE-BUSY', async () => {
    const h = await setup({ paired: true })
    h.state.busy = true
    await h.relay.start()
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 7 })
    expect(h.inputs).toHaveLength(0)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'input' })
  })

  it('AC-19116.6 저절로 부른 목록에서 나온 넣기는 첫 묶음 앞에 PC를 쓰는 중인지 다시 보고, 쓰는 중이면 넣지 않고 E-PHONE-BUSY', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    const idle = (value: number | null) => (h.helper.period = { from: '2026-12-01', to: '2026-12-23', idle: value })
    await h.phoneSays({ k: 'list', day: '2026-12-23', auto: true })
    for (const value of [5, null]) {
      idle(value)
      await h.phoneSays({ k: 'input', day: '2026-12-23', count: 1 })
      expect(h.inputs).toHaveLength(0)
      expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'input' })
    }
    idle(600)
    await h.phoneSays({ k: 'input', day: '2026-12-23', count: 1 })
    expect(h.inputs).toHaveLength(1)
  })

  it('AC-19116.6 사람이 폰에서 부른 목록의 넣기는 지금처럼 청구 탭만 본다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-23', auto: true })
    h.helper.period = { from: '2026-12-01', to: '2026-12-23', idle: 5 }
    await h.phoneSays({ k: 'list', day: '2026-12-23' })
    await h.phoneSays({ k: 'input', day: '2026-12-23', count: 1 })
    expect(h.inputs).toHaveLength(1)
  })

  it('AC-19111.1 PC 카드 [멈추기]는 phoneStop을 보내고 멈추는 중이 된다', async () => {
    const h = await running()
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    await flush()
    h.relay.stop()
    expect(h.told).toContainEqual({ type: 'phoneStop' })
    expect(last(h)).toMatchObject({ run: { stopping: true } })
  })

  it('AC-19111.1 폰 [멈추기] 글이 오면(Worker가 이미 멈춤) 카드도 멈추는 중이 된다', async () => {
    const h = await running()
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    await flush()
    await h.phoneSays({ k: 'stop' })
    expect(last(h)).toMatchObject({ run: { stopping: true } })
  })
})

describe('REQ-19118 폰 · 태블릿 함께', () => {
  const DAY = '2026-12-22'
  const labels = (h: Harness) => {
    const view = last(h)
    return view.k === 'on' ? view.devices.map((one) => one.label) : []
  }
  const busyTo = (h: Harness, about: string) => {
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about })
    expect(h.sentTo.at(-1)).toEqual([TAB, 'error'])
  }
  /** 폰이 이어진 PC에서 [폰 · 태블릿 더 연결하기]를 누르고 태블릿이 열쇠를 넣기까지 */
  async function adding() {
    const h = await setup({ paired: true })
    await h.relay.start()
    h.server.open.mockResolvedValueOnce(TAB)
    await h.relay.connect()
    const meet = async () => {
      h.others.set(TAB, { state: 'meet', pcKey: null, pcNonce: null, ...(await phoneKeys()), label: 'Android 태블릿', pairedAt: null, pcSeen: null, phoneSeen: null })
      await h.ticks.fire()
    }
    return { h, meet }
  }
  async function both() {
    const h = await setup({ paired: true, tablet: true })
    await h.relay.start()
    await flush()
    return h
  }
  /** 폰이 시킨 넣기가 도는 중 */
  async function phoneRuns() {
    const h = await both()
    await h.phoneSays({ k: 'input', day: DAY, count: 7 })
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    await flush()
    return h
  }

  it('AC-19118.1 · AC-19118.2 이어진 폰을 둔 채 태블릿을 더 잇고, 둘 다 묻는다', async () => {
    const { h, meet } = await adding()
    expect(last(h)).toMatchObject({ k: 'on', devices: [{ link: LINK }], adding: true })
    await meet()
    expect(h.call).toHaveBeenCalledWith('phone.pair', expect.objectContaining({ link: TAB, label: 'Android 태블릿' }))
    h.resolvePair(true)
    await vi.waitFor(async () => expect((await h.keys.load('pc', TAB))?.stage).toBe('on'))
    await flush()
    expect(labels(h)).toEqual(['Android 폰', 'Android 태블릿'])
    expect(last(h)).toMatchObject({ adding: false, code: null })
    expect((await h.keys.load('pc', LINK))?.stage).toBe('on')
    expect(h.server.off).not.toHaveBeenCalled()
    h.server.poll.mockClear()
    await h.ticks.fire()
    expect(h.server.poll.mock.calls.map(([link]) => link).sort()).toEqual([LINK, TAB].sort())
  })

  it('AC-19118.2 더 잇기를 취소하거나 실패해도 이어진 폰은 그대로고, 실패한 번호만 보인다', async () => {
    const { h } = await adding()
    await h.relay.cancel()
    expect(h.server.off.mock.calls).toEqual([[TAB]])
    expect(last(h)).toMatchObject({ k: 'on', devices: [{ link: LINK }], adding: false, code: null })
    expect(await h.keys.load('pc', TAB)).toBeNull()

    const failed = await adding()
    await failed.meet()
    failed.h.rejectPair(new BridgeError('E-PHONE-NOT-PAIRED'))
    await flush()
    expect(failed.h.relay.view()).toMatchObject({ k: 'on', devices: [{ link: LINK }], adding: false, code: 'E-PHONE-NOT-PAIRED' })
    expect((await failed.h.keys.load('pc', LINK))?.stage).toBe('on')
    failed.h.server.poll.mockClear()
    await failed.h.ticks.fire()
    expect(failed.h.server.poll).toHaveBeenCalledWith(LINK, 'pc', 0)
  })

  it('AC-19118.2 더 잇기를 기다리는 동안 이어진 폰이 끊겨도 기다리던 짝짓기는 이어진다', async () => {
    const { h, meet } = await adding()
    await h.relay.disconnect(LINK)
    expect(last(h)).toEqual({ k: 'wait' })
    await meet()
    h.resolvePair(true)
    await vi.waitFor(() => expect(labels(h)).toEqual(['Android 태블릿']))
  })

  it('AC-19118.1 하나를 끊거나 서버가 하나를 끝내도 다른 기기는 남는다', async () => {
    const h = await both()
    expect(labels(h)).toEqual(['Android 폰', 'Android 태블릿'])
    await h.relay.disconnect(LINK)
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: LINK })
    expect(h.call).not.toHaveBeenCalledWith('phone.off', { link: TAB })
    expect(h.server.off.mock.calls).toEqual([[LINK]])
    expect(labels(h)).toEqual(['Android 태블릿'])
    expect((await h.keys.pcs()).map((one) => one.link)).toEqual([TAB])

    const gone = await both()
    gone.setTabPolled({ state: 'off', otherSeen: null, msgs: [] })
    await gone.ticks.fire()
    expect(labels(gone)).toEqual(['Android 폰'])
    expect(gone.call).toHaveBeenCalledWith('phone.off', { link: TAB })
    expect((await gone.keys.pcs()).map((one) => one.link)).toEqual([LINK])
  })

  it('AC-19118.1 청구 탭을 다시 열면 둘 다 이어지고 저마다 처리한 글 번호 뒤부터 받는다', async () => {
    const h = await both()
    await h.phoneSays({ k: 'ask' })
    await h.tabSays({ k: 'ask' })
    h.relay.dispose()
    h.server.poll.mockClear()
    const again = createPhoneRelay(h.deps)
    await again.start()
    await flush()
    expect(again.view()).toMatchObject({ k: 'on', devices: [{ link: LINK }, { link: TAB }] })
    expect(h.server.poll).toHaveBeenCalledWith(LINK, 'pc', 101)
    expect(h.server.poll).toHaveBeenCalledWith(TAB, 'pc', 102)
    again.dispose()
  })

  it('AC-19118.1 여는 때 서버에서 못 읽은 기기도 지우지 않고 이어 묻는다. 번호는 한 번 이어지면 거둔다', async () => {
    const h = await setup({ paired: true, tablet: true })
    h.server.readLink.mockRejectedValueOnce(new PhoneLinkError())
    h.server.poll.mockRejectedValueOnce(new PhoneLinkError()).mockRejectedValueOnce(new PhoneLinkError())
    await h.relay.start()
    await flush()
    expect(labels(h)).toEqual(['Android 폰', 'Android 태블릿'])
    expect(last(h)).toMatchObject({ code: 'E-PHONE-LINK' })
    await h.ticks.fire()
    expect(last(h)).toMatchObject({ code: null })
    expect(await h.keys.pcs()).toHaveLength(2)
  })

  it('AC-19118.3 답은 물은 기기의 열쇠로 잠가 그 기기에만 보낸다', async () => {
    const h = await both()
    await h.tabSays({ k: 'list', day: DAY })
    expect(h.sentTo).toEqual([[TAB, 'list']])
    const tab = await h.keys.load('pc', TAB)
    const phone = await h.keys.load('pc', LINK)
    if (tab?.stage !== 'on' || phone?.stage !== 'on') throw new Error('on')
    const seals = () => h.channel.ask.mock.calls.map(([m]) => m).filter((m) => m.type === 'phoneSeal')
    // CryptoKey는 견줄 값이 없어, 그 열쇠로 잠근 글이 그 짝 열쇠로 풀리는지 본다
    const opens = async (key: CryptoKey | undefined, other: CryptoKey) => {
      const iv = new Uint8Array(12)
      const text = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key!, new Uint8Array([7]))
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, other, text).then(() => true, () => false)
    }
    expect(seals().at(-1)?.link).toBe(TAB)
    expect(await opens(seals().at(-1)?.key, tab.key)).toBe(true)
    expect(await opens(seals().at(-1)?.key, phone.key)).toBe(false)
    await h.phoneSays({ k: 'ask' })
    expect(h.sentTo).toEqual([[TAB, 'list'], [LINK, 'state']])
    expect(await opens(seals().at(-1)?.key, phone.key)).toBe(true)
  })

  it('AC-19118.3 자동 목록 표시는 기기마다 따로다: 태블릿이 사람 손으로 부른 목록이 폰 자동 넣기의 PC 쓰는 중 확인을 없애지 않는다', async () => {
    const h = await both()
    await h.phoneSays({ k: 'list', day: DAY, auto: true })
    await h.tabSays({ k: 'list', day: DAY })
    h.helper.period = { from: '2026-12-01', to: '2026-12-23', idle: 5 }
    await h.phoneSays({ k: 'input', day: DAY, count: 1 })
    expect(h.inputs).toHaveLength(0)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'input' })
  })

  it('AC-19118.4 폰이 넣는 동안 태블릿의 상태 · 목록 · 넣기는 도우미를 부르지 않고 바로 E-PHONE-BUSY다. 폰이 다시 묻는 상태는 답한다', async () => {
    const h = await phoneRuns()
    expect(h.inputs[0].options).toEqual({ phone: LINK })
    h.call.mockClear()
    await h.tabSays({ k: 'ask' })
    busyTo(h, 'state')
    await h.tabSays({ k: 'list', day: DAY })
    busyTo(h, 'list')
    await h.tabSays({ k: 'input', day: DAY, count: 2 })
    busyTo(h, 'input')
    expect(h.call).not.toHaveBeenCalled()
    expect(h.load).not.toHaveBeenCalled()
    expect(h.inputs).toHaveLength(1)
    await h.phoneSays({ k: 'ask' })
    expect(h.sentTo.at(-1)).toEqual([LINK, 'state'])
  })

  it('AC-19118.4 태블릿의 [멈추기]는 폰이 시킨 넣기를 멈추지 않고, 폰의 [멈추기]는 멈춘다. 진행 · 끝은 폰에만 간다', async () => {
    const h = await phoneRuns()
    await h.tabSays({ k: 'stop' })
    expect(last(h)).toMatchObject({ run: { stopping: false } })
    await h.phoneSays({ k: 'stop' })
    expect(last(h)).toMatchObject({ run: { stopping: true } })
    h.part(0, 7)
    h.inputs[0].finished({ type: 'inputDone', run: h.inputs[0].run, ok: true, result: { status: 'stopped', entered: 5 } as never })
    await flush()
    expect(h.sentTo.filter(([, kind]) => kind === 'run' || kind === 'done').map(([link]) => link)).toEqual([LINK, LINK])
  })

  it('AC-19118.4 넣는 중 다른 기기가 끊겨도 넣는 중 카드는 그대로다', async () => {
    const h = await phoneRuns()
    h.setTabPolled({ state: 'off', otherSeen: null, msgs: [] })
    await h.ticks.fire()
    expect(labels(h)).toEqual(['Android 폰'])
    expect(last(h)).toMatchObject({ run: { day: DAY, total: 7 } })
  })

  it('AC-19118.5 다른 기기가 다른 날을 불러 간 뒤의 고치기는 그날을 다시 읽고 이어 한다', async () => {
    const h = await both()
    h.state.has = false
    const opens = () => h.channel.ask.mock.calls.filter(([m]) => m.type === 'phoneOpen').length
    // 다시 읽은 뒤에는 Worker가 그 사람을 찾아 고친다
    h.load.mockImplementationOnce(async () => {
      h.opened.push({ k: 'edit', day: DAY, ok: true })
      return true
    })
    await h.phoneSays({ k: 'edit', day: DAY, ok: false, code: 'E-PHONE-GONE' })
    expect(h.load.mock.calls).toEqual([[DAY, undefined]])
    expect(opens()).toBe(2)
    expect(h.sealedWhat).toEqual([{ k: 'list', day: DAY }])
  })

  it('AC-19118.5 그날이 불러온 기간에 있는데 사람을 못 찾으면 다시 읽지 않고, PC를 쓰는 중 · 읽기 실패면 그 번호로 답한다', async () => {
    const h = await both()
    await h.phoneSays({ k: 'edit', day: DAY, ok: false, code: 'E-PHONE-GONE' })
    expect(h.load).not.toHaveBeenCalled()
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-GONE', about: 'edit' })
    h.state.has = false
    h.state.busy = true
    await h.phoneSays({ k: 'edit', day: DAY, ok: false, code: 'E-PHONE-GONE' })
    expect(h.load).not.toHaveBeenCalled()
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'edit' })
    h.state.busy = false
    h.state.loads = false
    await h.phoneSays({ k: 'input', day: DAY, count: 2 })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-CLAIM-PARTIAL', about: 'input' })
    expect(h.inputs).toHaveLength(0)
  })

  it('AC-19118.5 넣기도 그날이 없으면 먼저 다시 읽고 넣는다. 자동 목록에서 나온 넣기는 PC를 쓰는 중이면 읽지도 않는다', async () => {
    const h = await both()
    h.state.has = false
    await h.phoneSays({ k: 'input', day: DAY, count: 2 })
    expect(h.load).toHaveBeenCalledWith(DAY, undefined)
    expect(h.inputs).toHaveLength(1)

    const auto = await both()
    await auto.phoneSays({ k: 'list', day: DAY, auto: true })
    auto.load.mockClear()
    auto.state.has = false
    auto.helper.period = { from: '2026-12-01', to: '2026-12-23', idle: 5 }
    await auto.phoneSays({ k: 'input', day: DAY, count: 2 })
    expect(auto.load).not.toHaveBeenCalled()
    expect(auto.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'input' })
  })

  it('AC-19118.6 넣는 중에 새 기기가 열쇠를 넣으면 PC 열쇠는 바로 한 번 드러내고(폰은 60초만 기다린다) 도우미 창은 넣기가 끝난 뒤에 띄운다', async () => {
    const { h, meet } = await adding()
    h.setInputBusy(true)
    await meet()
    await h.ticks.fire()
    expect(h.server.reveal.mock.calls.map(([link]) => link)).toEqual([TAB])
    expect(h.call).not.toHaveBeenCalledWith('phone.pair', expect.anything())
    h.setInputBusy(false)
    await h.ticks.fire()
    expect(h.server.reveal).toHaveBeenCalledTimes(1)
    expect(h.call).toHaveBeenCalledWith('phone.pair', expect.objectContaining({ link: TAB, label: 'Android 태블릿' }))
    h.resolvePair(true)
    await vi.waitFor(() => expect(labels(h)).toEqual(['Android 폰', 'Android 태블릿']))
  })

  it('AC-19118.6 넣기가 길어 새 기기가 짝을 끊으면 창을 띄우지 않고 이어진 기기는 그대로다', async () => {
    const { h, meet } = await adding()
    h.setInputBusy(true)
    await meet()
    h.others.set(TAB, { ...h.others.get(TAB)!, state: 'off' })
    await h.ticks.fire()
    h.setInputBusy(false)
    await h.ticks.fire()
    expect(h.call).not.toHaveBeenCalledWith('phone.pair', expect.anything())
    expect(last(h)).toMatchObject({ k: 'on', devices: [{ link: LINK }], adding: false })
  })

  it('AC-19118.6 도우미 짝 창이 떠 있는 동안 이어진 기기의 상태 · 목록 · 넣기는 E-PHONE-BUSY고, 창이 닫히면 다시 된다', async () => {
    const { h, meet } = await adding()
    await meet()
    h.call.mockClear()
    for (const cmd of [{ k: 'ask' }, { k: 'list', day: DAY }, { k: 'input', day: DAY, count: 1 }] as PhoneCmd[]) {
      await h.phoneSays(cmd)
      expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: cmd.k === 'ask' ? 'state' : cmd.k })
    }
    expect(h.call).not.toHaveBeenCalled()
    expect(h.inputs).toHaveLength(0)
    h.resolvePair(false)
    await flush()
    await h.phoneSays({ k: 'list', day: DAY })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'list', day: DAY })
  })

  it('AC-19118.3 두 기기의 글을 합쳐 하나씩 처리한다: 폰 목록을 읽는 동안 태블릿 목록은 기다린다', async () => {
    const h = await both()
    let release!: (ok: boolean) => void
    h.load.mockImplementationOnce(() => new Promise<boolean>((resolve) => (release = resolve)))
    await h.phoneSays({ k: 'list', day: DAY })
    await h.tabSays({ k: 'list', day: '2026-12-21' })
    expect(h.load.mock.calls).toEqual([[DAY, undefined]])
    expect(h.sentTo).toEqual([])
    release(true)
    await flush()
    expect(h.load.mock.calls).toEqual([[DAY, undefined], ['2026-12-21', undefined]])
    expect(h.sealedWhat).toEqual([{ k: 'list', day: DAY }, { k: 'list', day: '2026-12-21' }])
    expect(h.sentTo).toEqual([[LINK, 'list'], [TAB, 'list']])
  })

  it('AC-19118.4 폰 넣기를 시작하는 중(설정 확인)에도 태블릿의 상태 · 목록 · 넣기는 E-PHONE-BUSY고, 시킨 폰의 상태는 답한다', async () => {
    const h = await both()
    let release!: (ok: boolean) => void
    vi.mocked(h.deps.fresh!).mockImplementationOnce(() => new Promise<boolean>((resolve) => (release = resolve)))
    await h.phoneSays({ k: 'input', day: DAY, count: 7 })
    expect(h.inputs).toHaveLength(0)
    await h.tabSays({ k: 'ask' })
    busyTo(h, 'state')
    await h.tabSays({ k: 'list', day: DAY })
    busyTo(h, 'list')
    await h.tabSays({ k: 'input', day: DAY, count: 2 })
    busyTo(h, 'input')
    expect(h.load).not.toHaveBeenCalled()
    await h.phoneSays({ k: 'ask' })
    expect(h.sentTo.at(-1)).toEqual([LINK, 'state'])
    release(true)
    await flush()
    expect(h.inputs).toHaveLength(1)
    expect(h.inputs[0].options).toEqual({ phone: LINK })
  })

  it('AC-19118.4 태블릿에 보낼 거절 글이 서버에서 막혀 있어도 폰의 [멈추기]는 바로 듣는다', async () => {
    const h = await phoneRuns()
    h.server.send.mockImplementationOnce(() => new Promise<never>(() => undefined))
    await h.tabSays({ k: 'ask' })
    expect(last(h)).toMatchObject({ run: { stopping: false } })
    await h.phoneSays({ k: 'stop' })
    expect(last(h)).toMatchObject({ run: { stopping: true } })
  })

  it('AC-19118.1 [연결 끊기]는 도우미가 바빠 답이 늦어도 카드에서 바로 사라지고 서버도 바로 끊는다', async () => {
    const h = await both()
    h.call.mockImplementation(async (cmd: string) => (cmd === 'phone.off' ? new Promise(() => undefined) : { ok: true }))
    void h.relay.disconnect(LINK)
    expect(labels(h)).toEqual(['Android 태블릿'])
    await flush()
    expect(h.server.off.mock.calls).toEqual([[LINK]])
    expect((await h.keys.pcs()).map((one) => one.link)).toEqual([TAB])
  })

  it('AC-19112.1 청구 탭을 떠나면 아직 처리하지 않은 글은 옛 화면이 하지 않고, 다시 연 화면이 한 번만 한다', async () => {
    const h = await both()
    let release!: (ok: boolean) => void
    h.load.mockImplementationOnce(() => new Promise<boolean>((resolve) => (release = resolve)))
    await h.phoneSays({ k: 'list', day: DAY }, { k: 'input', day: DAY, count: 7 })
    h.relay.dispose()
    release(true)
    await flush()
    expect(h.inputs).toHaveLength(0)
    expect(await h.keys.load('pc', LINK)).toMatchObject({ read: 101 })
  })
})

describe('폰으로 ERP 마감일지 채우기와 함께(specs/phone-erp)', () => {
  const RUN: ErpRun = { id: 'job-1', from: '2026-12-22', to: '2026-12-22', days: 1, i: 1, of: 1, day: '2026-12-22', step: 'fill' }

  it('AC-19405.2 · AC-19405.7 청구 탭을 다시 열면 돌고 있는 ERP 채우기를 이어 보고 카드에 날짜가 있다. 끝나면 거둔다', async () => {
    const h = await setup({ paired: true })
    h.erp.ready = true
    h.erp.run = RUN
    await h.relay.start()
    await flush()
    expect(last(h)).toMatchObject({ k: 'on', run: null, erp: { from: '2026-12-22', to: '2026-12-22' } })
    h.erp.run = null
    await h.ticks.fire()
    expect(last(h)).toMatchObject({ k: 'on', run: null })
    expect(last(h)).not.toHaveProperty('erp')
  })

  it('AC-19405.2 ERP 글의 답은 물은 기기에만 잠가 보낸다', async () => {
    const h = await setup({ paired: true, tablet: true })
    h.erp.ready = true
    await h.relay.start()
    await h.tabSays({ k: 'erp' })
    expect(h.sentTo).toEqual([[TAB, 'erpState']])
    expect(h.sealedWhat.at(-1)).toMatchObject({ k: 'erpState', institution: '12345678', hospital: '가상의원', code: 'E-PHONE-ERP-SETUP' })
  })

  it('AC-19403.6 ERP를 채우는 동안 온 폰 청구메모 [넣기]는 비트를 다시 읽지도 넣지도 않고 E-PHONE-BUSY다', async () => {
    const h = await setup({ paired: true })
    h.erp.ready = true
    h.erp.run = RUN
    h.state.has = false
    await h.relay.start()
    await flush()
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 3 })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'input' })
    expect(h.load).not.toHaveBeenCalled()
    expect(h.inputs).toEqual([])
  })

  it('AC-19403.6 다른 브라우저가 시킨 ERP 채우기도, 청구메모를 넣기 앞에 도우미에 물어 안다', async () => {
    const h = await setup({ paired: true })
    h.erp.ready = true
    await h.relay.start()
    await flush()
    h.erp.run = RUN
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 3 })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'input' })
    expect(h.inputs).toEqual([])
  })

  it('AC-19403.6 설정을 확인하는 사이 ERP 채우기가 시작돼도 청구메모를 넣지 않는다', async () => {
    const h = await setup({ paired: true })
    h.erp.ready = true
    await h.relay.start()
    let same!: (value: boolean) => void
    vi.mocked(h.deps.fresh!).mockReturnValueOnce(new Promise((resolve) => (same = resolve)))
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 3 })
    // 넣기를 시작하는 중이라 ERP 상태도 바쁨이다: 도우미는 일을 하나씩 한다
    await h.phoneSays({ k: 'erp' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'erp' })
    same(true)
    await flush()
    expect(h.inputs).toHaveLength(1)
  })

  it('AC-19403.6 비트에 넣는 중(폰이든 PC든)이면 ERP 숫자 · 채우기는 E-PHONE-BUSY이고 도우미를 부르지 않는다', async () => {
    const h = await setup({ paired: true })
    h.erp.ready = true
    await h.relay.start()
    await flush()
    h.setInputBusy(true)
    h.call.mockClear()
    await h.phoneSays({ k: 'erpNums', from: '2026-12-22', to: '2026-12-22' }, { k: 'erpFill', h: 'a'.repeat(64), at: '1', nonce: 'n', sig: 's' })
    expect(h.sealedWhat).toEqual(['erpNums', 'erpFill'].map((about) => ({ k: 'error', code: 'E-PHONE-BUSY', about })))
    expect(h.call).not.toHaveBeenCalled()
  })

  it('AC-19406.1 도우미가 앞 판이면 새 명령을 부르지 않고 E-PHONE-ERP-HELPER이고, 폰 청구메모는 그대로 된다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'erp' })
    expect(h.sealedWhat.at(-1)).toMatchObject({ k: 'erpState', code: 'E-PHONE-ERP-HELPER' })
    expect(h.call.mock.calls.filter(([cmd]) => cmd.startsWith('erp.') || cmd.startsWith('closing.'))).toEqual([])
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 3 })
    expect(h.inputs).toHaveLength(1)
  })
})

describe('REQ-19119 기다림 줄이기', () => {
  const seenAt = (ms: number) => new Date(NOW + ms).toISOString()
  /** 켜진 시계의 간격(기기 차례) */
  const every = (h: Harness) => h.ticks.made.filter((t) => t.fn).map((t) => t.ms)

  it('AC-19119.1 그 기기의 마지막 연락 때가 바뀌면 1초마다 묻고, 15초 넘게 그대로면 4초로 돌아간다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    expect(every(h)).toEqual([4000])
    // PC 시계와 하루가 달라도 바뀐 것만 본다
    h.setPolled({ otherSeen: seenAt(86_400_000) })
    await h.ticks.fire()
    expect(every(h)).toEqual([1000])
    h.clock.now += 14_999
    await h.ticks.fire()
    expect(every(h)).toEqual([1000])
    h.clock.now += 1
    await h.ticks.fire()
    expect(every(h)).toEqual([4000])
  })

  it('AC-19119.1 기기마다 따로다: 태블릿만 연락하면 태블릿에게만 자주 묻는다', async () => {
    const h = await setup({ paired: true, tablet: true })
    await h.relay.start()
    await flush()
    h.setTabPolled({ state: 'on', otherSeen: seenAt(1000), msgs: [] })
    await h.ticks.fire()
    expect(every(h)).toEqual([4000, 1000])
  })

  it('AC-19119.1 서버를 못 읽는 동안에도 15초가 지나면 4초로 돌아간다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    h.setPolled({ otherSeen: seenAt(1000) })
    await h.ticks.fire()
    expect(every(h)).toEqual([1000])
    h.server.poll.mockRejectedValue(new Error('E-PHONE-LINK'))
    h.clock.now += 15_000
    await h.ticks.fire()
    expect(every(h)).toEqual([4000])
  })

  it('AC-19119.2 짝짓기를 기다리는 PC도 1초마다 본다', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    expect(every(h)).toEqual([1000])
  })

  it('AC-19119.3 마지막 연락 때만 30초 안쪽으로 바뀌면 화면을 다시 그리지 않고, 30초가 넘으면 그린다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    const drawn = vi.fn()
    h.relay.subscribe(drawn)
    for (const ms of [0, 10_000, 29_999]) {
      h.setPolled({ otherSeen: new Date(Date.parse('2026-12-23T00:59:30.000Z') + ms).toISOString() })
      await h.ticks.fire()
    }
    expect(drawn).not.toHaveBeenCalled()
    h.setPolled({ otherSeen: new Date(Date.parse('2026-12-23T00:59:30.000Z') + 30_000).toISOString() })
    await h.ticks.fire()
    expect(drawn).toHaveBeenCalledTimes(1)
    expect(last(h)).toMatchObject({ devices: [{ seen: '2026-12-23T01:00:00.000Z' }] })
  })

  it('AC-19119.1 PC 시계가 뒤로 당겨지면 연락이 멈춘 기기를 계속 1초마다 묻지 않는다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    h.setPolled({ otherSeen: seenAt(1000) })
    await h.ticks.fire()
    expect(every(h)).toEqual([1000])
    h.clock.now -= 600_000
    await h.ticks.fire()
    expect(every(h)).toEqual([4000])
  })

  it('AC-19119.2 1초마다 보다가 읽기가 늦게 끝나 겹쳐도, 짝이 지어진 뒤 도우미 창을 다시 띄우지 않는다', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    // 첫 시계의 읽기가 늦는 동안 다음 시계가 짝을 다 짓는다
    const meet = await h.server.readLink(LINK)
    let late!: () => void
    h.server.readLink.mockImplementationOnce(() => new Promise((resolve) => (late = () => resolve(meet))))
    await h.ticks.fire()
    await h.ticks.fire()
    h.resolvePair(true)
    await vi.waitFor(() => expect(last(h)).toMatchObject({ k: 'on' }))
    late()
    await flush()
    expect(h.call.mock.calls.filter(([cmd]) => cmd === 'phone.pair')).toHaveLength(1)
  })

  it('AC-19119.3 연락이 멈추면 그리지 않고 둔 마지막 연락 때를 한 번 그린다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    const lastMet = '2026-12-23T00:59:55.000Z'
    h.setPolled({ otherSeen: lastMet })
    await h.ticks.fire()
    const drawn = vi.fn()
    h.relay.subscribe(drawn)
    h.clock.now += 15_000
    await h.ticks.fire()
    await h.ticks.fire()
    expect(drawn).toHaveBeenCalledTimes(1)
    expect(last(h)).toMatchObject({ devices: [{ seen: lastMet }] })
  })

  it('AC-19119.3 다른 기기 때문에 그렸으면 그때 그린 연락 때부터 30초를 센다', async () => {
    const h = await setup({ paired: true, tablet: true })
    await h.relay.start()
    await flush()
    const from = Date.parse('2026-12-23T00:59:30.000Z')
    h.setPolled({ otherSeen: new Date(from + 29_000).toISOString() })
    await h.ticks.fire()
    h.setTabPolled({ state: 'on', otherSeen: seenAt(1000), msgs: [] }) // 태블릿의 첫 연락: 두 기기를 다시 그린다
    await h.ticks.fire()
    const drawn = vi.fn()
    h.relay.subscribe(drawn)
    h.setPolled({ otherSeen: new Date(from + 31_000).toISOString() })
    await h.ticks.fire()
    expect(drawn).not.toHaveBeenCalled()
  })
})

describe('REQ-19120 기간 목록', () => {
  const SPAN = { day: '2026-12-14', to: '2026-12-19' }
  async function paired() {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    return h
  }

  it('AC-19120.3 기간을 부르면 그 기간을 비트에서 다시 읽고 그 기간의 목록을 잠가 보낸다', async () => {
    const h = await paired()
    await h.phoneSays({ k: 'list', ...SPAN })
    expect(h.load.mock.calls).toEqual([[SPAN.day, SPAN.to]])
    expect(h.sealedWhat).toEqual([{ k: 'list', ...SPAN }])
  })

  it('AC-19120.5 기간 목록에서 고치면 새 목록도 같은 기간이다. 그 기간이 불러온 기간에 없으면 다시 읽고 같은 글을 한 번 더 연다', async () => {
    const h = await paired()
    await h.phoneSays({ k: 'edit', ...SPAN, ok: true })
    expect(h.load).not.toHaveBeenCalled()
    expect(h.sealedWhat).toEqual([{ k: 'list', ...SPAN }])
    h.state.has = false
    h.load.mockImplementationOnce(async () => {
      h.opened.push({ k: 'edit', ...SPAN, ok: true })
      return true
    })
    await h.phoneSays({ k: 'edit', ...SPAN, ok: false, code: 'E-PHONE-GONE' })
    expect(h.has).toHaveBeenLastCalledWith(SPAN.day, SPAN.to)
    expect(h.load.mock.calls).toEqual([[SPAN.day, SPAN.to]])
    expect(h.sealedWhat).toEqual([{ k: 'list', ...SPAN }, { k: 'list', ...SPAN }])
  })

  it('AC-19120.5 기간 넣기는 그 기간 고르기로 시키고, PC 카드에 그 기간이 있다', async () => {
    const h = await paired()
    await h.phoneSays({ k: 'input', ...SPAN, count: 12 })
    expect(h.has).toHaveBeenLastCalledWith(SPAN.day, SPAN.to)
    expect(h.inputs[0].selection).toEqual({ mode: 'date', kind: 'range', day: SPAN.day, from: SPAN.day, to: SPAN.to, rangeFrom: SPAN.day, rangeTo: SPAN.to, typed: '', chip: '' })
    expect(last(h)).toMatchObject({ run: { ...SPAN, done: 0, total: 12 } })
  })
})

// 이어 주는 쪽(specs/phone-always): 같은 이어 주기를 도우미가 연 화면 없는 쪽이 돌린다
describe('AC-19702 · AC-19705.2 늘 연결로 도는 이어 주기', () => {
  const DAY = '2026-12-23'
  async function always(refresh = vi.fn(async () => true)) {
    const h = await setup({ paired: true })
    const heard = vi.fn()
    Object.assign(h.deps, { always: true, refresh, heard } satisfies Partial<RelayDeps>)
    await h.relay.start()
    return { ...h, refresh, heard, phoneSays: h.phoneSays, get inputs() { return h.inputs } }
  }

  it('AC-19702.1: 폰에 알리는 상태에 always를 싣는다. 청구 탭이 도는 이어 주기에는 없다', async () => {
    const h = await always()
    await h.phoneSays({ k: 'ask' })
    expect(h.sealedWhat.at(-1)).toMatchObject({ k: 'state', ready: true, always: true })
    const tab = await setup({ paired: true })
    await tab.relay.start()
    await tab.phoneSays({ k: 'ask' })
    expect(tab.sealedWhat.at(-1)).not.toHaveProperty('always')
  })

  it('AC-19705.2: 넣기를 누르면 저장된 작업을 다시 읽은 뒤에 넣는다. 날짜 부르기는 비트에서 다시 읽으며 저장된 작업도 읽는다', async () => {
    let open!: (ok: boolean) => void
    const h = await always(vi.fn(() => new Promise<boolean>((resolve) => (open = resolve))))
    await h.phoneSays({ k: 'input', day: DAY, count: 5 })
    expect(h.refresh).toHaveBeenCalledTimes(1)
    expect(h.inputs).toHaveLength(0)
    open(true)
    await flush()
    expect(h.inputs).toHaveLength(1)
    const list = await always()
    await list.phoneSays({ k: 'list', day: DAY })
    expect(list.load).toHaveBeenCalledTimes(1)
  })

  it('AC-19705.2: 저장된 작업을 다시 읽지 못하면 넣지 않고 그 번호를 보낸다', async () => {
    const h = await always(vi.fn(async () => false))
    await h.phoneSays({ k: 'input', day: DAY, count: 5 })
    expect(h.inputs).toHaveLength(0)
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'error', code: 'E-CLAIM-PARTIAL', about: 'input' })
  })

  it('AC-19705.2: 넣는 중에 Worker가 묶음 사이마다 부르면 저장된 작업을 다시 읽고 됐는지 답한다. 읽지 못하면 아니라고 답한다', async () => {
    const h = await always()
    await h.phoneSays({ k: 'input', day: DAY, count: 7 })
    const { run, options } = h.inputs[0]
    expect(options).toEqual({ phone: LINK, reread: true })
    h.inputs[0].started({ type: 'inputStart', run, ok: true, count: 7, askPc: false })
    await flush()
    expect(h.refresh).toHaveBeenCalledTimes(1)
    h.askRefresh(run + 1) // 다른 입력
    await flush()
    expect(h.refresh).toHaveBeenCalledTimes(1)
    h.askRefresh(run)
    await flush()
    expect(h.refresh).toHaveBeenCalledTimes(2)
    h.refresh.mockResolvedValueOnce(false)
    h.askRefresh(run)
    await flush()
    h.refresh.mockRejectedValueOnce(new Error('끊김'))
    h.askRefresh(run)
    await flush()
    expect(h.told).toEqual([true, false, false].map((ok) => ({ type: 'phoneRefreshed', run, ok })))
    h.inputs[0].finished({ type: 'inputDone', run, ok: false, code: 'E-CLAIM-PARTIAL' })
    await flush()
    expect(h.refreshAsks.size).toBe(0)
  })

  it('AC-19705.2: 청구 탭이 도는 이어 주기는 묶음 사이에 다시 읽지 않는다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'input', day: DAY, count: 7 })
    expect(h.inputs[0].options).toEqual({ phone: LINK })
    expect(h.channel.onRefresh).not.toHaveBeenCalled()
  })

  it('AC-19705.2: 그날을 방금 비트에서 다시 읽었으면 저장된 작업을 또 읽지 않는다', async () => {
    const h = await always()
    h.state.has = false
    await h.phoneSays({ k: 'input', day: DAY, count: 5 })
    expect(h.load).toHaveBeenCalledTimes(1)
    expect(h.refresh).not.toHaveBeenCalled()
    expect(h.inputs).toHaveLength(1)
  })

  it('AC-19702.6: 폰 글을 받을 때마다 알린다(30분 셈). 물어보기만 한 것은 아니다', async () => {
    const h = await always()
    await h.ticks.fire()
    expect(h.heard).not.toHaveBeenCalled()
    await h.phoneSays({ k: 'ask' })
    expect(h.heard).toHaveBeenCalledTimes(1)
  })

  it('AC-19702.5: 하던 일이 없는지 안다: 글을 처리하는 중 · 보내는 중 · 넣는 중 · 연결을 기다리는 중이면 아니다', async () => {
    const h = await always()
    expect(h.relay.idle()).toBe(true)
    let loaded!: (ok: boolean) => void
    h.load.mockImplementationOnce(() => new Promise((resolve) => (loaded = resolve)))
    await h.phoneSays({ k: 'list', day: DAY })
    expect(h.relay.idle()).toBe(false)
    let sent!: (count: number) => void
    h.server.send.mockImplementationOnce(() => new Promise((resolve) => (sent = resolve)))
    loaded(true)
    await flush()
    expect(h.relay.idle()).toBe(false)
    sent(1)
    await flush()
    expect(h.relay.idle()).toBe(true)
    await h.phoneSays({ k: 'input', day: DAY, count: 5 })
    expect(h.relay.idle()).toBe(false)
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 5, askPc: false })
    h.inputs[0].finished({ type: 'inputDone', run: h.inputs[0].run, ok: false, code: 'E-CLAIM-PARTIAL' })
    await flush()
    expect(h.relay.idle()).toBe(true)
    await h.relay.connect()
    expect(h.relay.idle()).toBe(false)
    await h.relay.cancel()
    expect(h.relay.idle()).toBe(true)
  })
})

describe('AC-19704.5 늘 연결을 처음 켤 때 청구 탭의 짝 모두 끊기(leaveAll)', () => {
  it('AC-19704.5 · AC-19706.2: 기기마다 마지막 글(bye)을 보낸 뒤 도우미 짝을 지우고, 끊은 수를 준다. 카드에서 사라진다', async () => {
    const h = await setup({ paired: true, tablet: true })
    await h.relay.start()
    await expect(h.relay.leaveAll()).resolves.toBe(2)
    expect(h.sealedWhat).toEqual([{ k: 'bye', always: true }, { k: 'bye', always: true }])
    expect(h.sentTo).toEqual([[LINK, 'bye'], [TAB, 'bye']])
    expect(h.call.mock.calls.filter(([cmd]) => cmd === 'phone.off').map((args) => (args as unknown[])[1])).toEqual([{ link: LINK }, { link: TAB }])
    expect(last(h)).toEqual({ k: 'off', code: null })
    // 서버 줄은 폰이 글을 읽을 수 있게 둔다(endOldPairs가 정리한다)
    expect(h.server.off).not.toHaveBeenCalled()
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 5 })
    expect(h.inputs).toHaveLength(0)
  })

  it('AC-19704.5: 글을 보내지 못해도 도우미 짝은 지운다. 기다리던 짝짓기는 거둔다', async () => {
    const h = await setup({ paired: true })
    h.sealRefuse.set('bye', 'E-PHONE-BAD')
    await h.relay.start()
    await h.relay.connect()
    await expect(h.relay.leaveAll()).resolves.toBe(1)
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: LINK })
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19704.5: 같은 PC의 다른 브라우저가 이은 짝(열쇠가 없어 글을 못 보냄)은 도우미와 서버에서 바로 끊는다', async () => {
    const h = await setup({ paired: true, helperLinks: [LINK, TAB] })
    await h.relay.start()
    await expect(h.relay.leaveAll()).resolves.toBe(2)
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: TAB })
    expect(h.server.off.mock.calls).toEqual([[TAB]])
  })

  it('AC-19704.5: 폰이 시킨 넣기가 도는 중이면 아무것도 끊지 않고 null이다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'input', day: '2026-12-22', count: 5 })
    await expect(h.relay.leaveAll()).resolves.toBeNull()
    expect(h.sealedWhat.some((what) => what.k === 'bye')).toBe(false)
    expect(h.call).not.toHaveBeenCalledWith('phone.off', { link: LINK })
  })
})

describe('의사랑 이어 주는 쪽(specs/phone-erp-uis design.md 5절): 청구메모 없이, ERP 이어 주기를 바꿔 끼움', () => {
  /** 바꿔 끼운 ERP 이어 주기: 받은 글을 적고, 준 say로 아무 글이나 보낸다 */
  function fakeErp() {
    const got: unknown[] = []
    const erp = { handle: vi.fn((link: string, cmd: unknown) => void got.push([link, cmd])), resume: vi.fn(), busy: vi.fn(() => false), holds: vi.fn(() => false), filling: vi.fn(async () => false), forget: vi.fn(), dispose: vi.fn() }
    let say!: Parameters<NonNullable<RelayDeps['erp']>>[0]['say']
    const make: RelayDeps['erp'] = (deps) => {
      say = deps.say
      return erp
    }
    return { got, erp, make, say: (...args: Parameters<typeof say>) => say(...args) }
  }
  const PULL = { id: 'c'.repeat(32), from: '2026-12-22', to: '2026-12-22', i: 1, of: 1, day: '2026-12-22', step: 'wait' } as const

  it.each<[PhoneCmd, string]>([
    [{ k: 'ask' }, 'state'],
    [{ k: 'list', day: '2026-12-22' }, 'list'],
    [{ k: 'edit', day: '2026-12-22', ok: false, code: 'E-PHONE-GONE' }, 'edit'],
    [{ k: 'input', day: '2026-12-22', count: 3 }, 'input'],
    [{ k: 'stop' }, 'input'],
  ])('AC-20002.5: 청구메모 글 %j은 비트를 부르지 않고 E-PHONE-UIS로 답한다', async (cmd, about) => {
    const h = await setup({ paired: true, over: { memo: false, erp: fakeErp().make } })
    h.state.has = false
    await h.relay.start()
    const before = h.call.mock.calls.length
    await h.phoneSays(cmd)
    expect(h.sealedWhat).toEqual([{ k: 'error', code: 'E-PHONE-UIS', about }])
    expect(h.call.mock.calls.length).toBe(before)
    expect(h.load).not.toHaveBeenCalled()
    expect(h.inputs).toEqual([])
  })

  it('AC-20002.5: ERP 글은 바꿔 끼운 이어 주기로 간다(받아 둔 숫자 치우기 포함)', async () => {
    const mine = fakeErp()
    const h = await setup({ paired: true, over: { memo: false, erp: mine.make } })
    await h.relay.start()
    expect(mine.erp.resume).toHaveBeenCalled()
    const drop: PhoneCmd = { k: 'erpDrop', id: PULL.id }
    await h.phoneSays({ k: 'erp' }, { k: 'erpNums', from: '2026-12-22', to: '2026-12-22', kept: true }, drop)
    expect(mine.got).toEqual([[LINK, { k: 'erp' }], [LINK, { k: 'erpNums', from: '2026-12-22', to: '2026-12-22', kept: true }], [LINK, drop]])
    expect(h.sealedWhat).toEqual([])
    mine.erp.busy.mockReturnValue(true)
    expect(h.relay.idle()).toBe(false)
  })

  it('AC-20004.4: 받는 중 · 채우는 중에 새 기기가 열쇠를 넣으면 도우미 창은 끝난 뒤에 띄운다(그동안 도우미가 멈추기를 못 듣지 않게)', async () => {
    const mine = fakeErp()
    const h = await setup({ paired: true, over: { memo: false, erp: mine.make } })
    await h.relay.start()
    h.server.open.mockResolvedValueOnce(TAB)
    await h.relay.connect()
    mine.erp.holds.mockReturnValue(true)
    h.others.set(TAB, { state: 'meet', pcKey: null, pcNonce: null, ...(await phoneKeys()), label: 'Android 태블릿', pairedAt: null, pcSeen: null, phoneSeen: null })
    await h.ticks.fire()
    await h.ticks.fire()
    expect(h.server.reveal).toHaveBeenCalledTimes(1)
    expect(h.call).not.toHaveBeenCalledWith('phone.pair', expect.anything())
    mine.erp.holds.mockReturnValue(false)
    await h.ticks.fire()
    expect(h.call).toHaveBeenCalledWith('phone.pair', expect.objectContaining({ link: TAB }))
  })

  it('AC-20007.3: 받는 걸음은 다음 걸음이 대신하므로 한 번만 보내 보고, 못 보내도 카드에 번호를 남기지 않는다', async () => {
    const mine = fakeErp()
    const h = await setup({ paired: true, over: { memo: false, erp: mine.make } })
    await h.relay.start()
    h.server.send.mockRejectedValue(new PhoneLinkError('E-PHONE-LINK'))
    await mine.say(LINK, { k: 'erpPull', pull: PULL }, 'erpNums')
    expect(h.sealedWhat).toEqual([{ k: 'erpPull', pull: PULL }])
    expect(h.server.send).toHaveBeenCalledTimes(1)
    expect(last(h)).toMatchObject({ k: 'on', code: null })
  })

  it('AC-20007.2: 비트 병원에서는 받아 둔 숫자 치우기 글을 조용히 버린다', async () => {
    const h = await setup({ paired: true })
    h.erp.ready = true
    await h.relay.start()
    await h.phoneSays({ k: 'erpDrop', id: PULL.id })
    expect(h.sealedWhat).toEqual([])
    await h.phoneSays({ k: 'erp' })
    expect(h.sealedWhat.at(-1)).toMatchObject({ k: 'erpState' })
  })
})
