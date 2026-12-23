import { describe, expect, it, vi } from 'vitest'
import { makeEcdh, makeSigner, publicOf } from '@/lib/phoneMemo/crypto'
import { createPhoneKeys, type KeyBox, type KeyRole } from '@/lib/phoneLink/keys'
import type { LinkRow, PollReply } from '@/lib/phoneLink/server'
import type { Progress } from '@/types/bridge'
import type { TickSource } from '@/workers/tickClient'
import type { PhoneCmd, PhoneSealWhat, PrecheckToScreen } from '@/types/precheck'
import { createPhoneRelay, type RelayDeps, type RelayView } from './usePhoneRelay'

// PC 청구 탭의 폰 이어 주기(specs/phone-memo design.md 4-4 · 4-5). 화면(UI)은 잠긴 글과 CryptoKey 손잡이만 다룬다(AC-19112.5).
// 서버 · 도우미 · Worker는 모두 가짜이고 값은 지어낸 것이다

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const OLD = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const SEALED = { iv: 'AAAAAAAAAAAAAAAA', body: 'c2VhbGVk' }
const NOW = Date.parse('2026-12-23T01:00:00Z')

function memoryBox(): KeyBox {
  const map = new Map<KeyRole, unknown>()
  return {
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
async function setup(options: { paired?: boolean; helperLinks?: string[]; row?: Partial<LinkRow> | null; links?: 'fail' } = {}) {
  const keys = createPhoneKeys(memoryBox(), () => NOW)
  const phone = await phoneKeys()
  if (options.paired) {
    const wait = await keys.waitPc(await keys.makePc(), LINK)
    await keys.finishPc(wait, { ...phone, label: 'Android 폰', pairedAt: '2026-12-23T00:30:00.000Z' })
  }
  let row: LinkRow | null = options.row === null ? null : { state: options.paired ? 'on' : 'wait', phoneKey: null, signKey: null, label: null, pairedAt: options.paired ? '2026-12-23T00:30:00.000Z' : null, pcSeen: null, phoneSeen: '2026-12-23T00:59:30.000Z', ...options.row }
  let polled: PollReply = { state: 'on', otherSeen: '2026-12-23T00:59:30.000Z', msgs: [] }
  const server = {
    open: vi.fn(async () => LINK),
    findWaiting: vi.fn(async () => null),
    join: vi.fn(async () => true),
    readLink: vi.fn(async () => row),
    on: vi.fn(async () => true),
    off: vi.fn(async () => true),
    send: vi.fn(async () => 1),
    poll: vi.fn(async () => {
      const reply = polled
      polled = { ...polled, msgs: [] }
      return reply
    }),
  }
  const helper = { links: (options.helperLinks ?? (options.paired ? [LINK] : [])).map((link) => ({ link, label: 'Android 폰', pairedAt: '2026-12-23T00:30:00.000Z' })), paired: true, period: { from: '2026-12-01', to: '2026-12-23' } as { from: string | null; to: string | null } }
  let pairDone: ((value: { paired: boolean }) => void) | null = null
  const call = vi.fn(async (cmd: string): Promise<unknown> => {
    if (cmd === 'phone.links') {
      if (options.links === 'fail') throw new Error('E-EXT-UNKNOWN')
      return { links: helper.links }
    }
    if (cmd === 'phone.pair') return new Promise((resolve) => (pairDone = resolve))
    if (cmd === 'phone.off') return { ok: true }
    if (cmd === 'bit.listPeriod') return helper.period
    if (cmd === 'bit.check') return { registered: true, steps: [{ ok: true }], institutionCode: '12345678' }
    throw new Error(`모르는 명령 ${cmd}`)
  })
  // 가짜 Worker: phoneOpen은 정해 둔 cmd, phoneSeal은 늘 같은 잠긴 글
  const opened: PhoneCmd[] = []
  const sealedWhat: PhoneSealWhat[] = []
  const sealRefuse = new Map<string, string>()
  const parts = new Set<(part: Extract<PrecheckToScreen, { type: 'inputPart' }>) => void>()
  const told: unknown[] = []
  let inputs: { run: number; started: (m: Extract<PrecheckToScreen, { type: 'inputStart' }>) => void; finished: (m: Extract<PrecheckToScreen, { type: 'inputDone' }>) => void; selection: unknown; options: unknown }[] = []
  let ask = 0
  let run = 0
  const channel = {
    nextAsk: () => ++ask,
    nextRun: () => ++run,
    ask: vi.fn(async (message: { type: string; ask: number; what?: PhoneSealWhat }) => {
      if (message.type === 'phoneOpen') {
        const cmd = opened.shift()
        return cmd ? { type: 'phoneOpen', ask: message.ask, ok: true, cmd } : { type: 'phoneOpen', ask: message.ask, ok: false, code: 'E-PHONE-BAD' }
      }
      sealedWhat.push(message.what!)
      const refused = sealRefuse.get(message.what!.k)
      return refused ? { type: 'phoneSeal', ask: message.ask, ok: false, code: refused } : { type: 'phoneSeal', ask: message.ask, ok: true, sealed: SEALED }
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
    tell: vi.fn((message: unknown) => void told.push(message)),
    keptMemo: () => null,
    keepMemo: vi.fn(),
  }
  const progress = new Set<(p: Progress) => void>()
  const ticks = manualTicks()
  const clock = { now: NOW }
  let msgId = 100
  const state = { busy: false, loaded: new Set<string>(['2026-12-22']) }
  const load = vi.fn(async (day: string) => {
    state.loaded.add(day)
    return true
  })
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
    loaded: (day) => state.loaded.has(day),
    load,
    now: () => clock.now,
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
    views,
    opened,
    sealedWhat,
    sealRefuse,
    told,
    phone,
    helper,
    get inputs() {
      return inputs
    },
    set inputs(next) {
      inputs = next
    },
    setRow: (next: Partial<LinkRow> | null) => (row = next === null ? null : { ...row!, ...next }),
    resolvePair: (paired: boolean) => pairDone?.({ paired }),
    phoneSays: async (...cmds: PhoneCmd[]) => {
      opened.push(...cmds)
      polled = { ...polled, msgs: cmds.map(() => ({ id: ++msgId, iv: SEALED.iv, body: SEALED.body })) }
      await ticks.fire()
      await flush()
    },
    setPolled: (next: Partial<PollReply>) => (polled = { ...polled, ...next }),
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
    expect((await h.keys.load('pc'))?.stage).toBe('wait')
    expect(last(h)).toEqual({ k: 'wait' })
  })

  it('AC-19104.5 · AC-19104.6 폰이 열쇠를 넣으면 도우미 phone.pair를 부르고, [연결]이면 phone_link_on · 열쇠 저장 · 연결됨', async () => {
    const h = await setup()
    await h.relay.start()
    await h.relay.connect()
    h.setRow({ state: 'meet', phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    await h.ticks.fire()
    const pc = await h.keys.load('pc')
    expect(h.call).toHaveBeenCalledWith('phone.pair', { link: LINK, pcKey: pc!.pcKey, phoneKey: h.phone.phoneKey, signKey: h.phone.signKey, label: 'Android 폰' })
    h.setRow({ state: 'on', pairedAt: '2026-12-23T01:00:00.000Z' })
    h.resolvePair(true)
    // 잠금 열쇠 만들기(진짜 WebCrypto)는 작은 기다림보다 오래 걸릴 수 있다
    await vi.waitFor(async () => expect((await h.keys.load('pc'))?.stage).toBe('on'))
    expect(h.server.on).toHaveBeenCalledWith(LINK)
    expect(last(h)).toMatchObject({ k: 'on', label: 'Android 폰' })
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
    expect(await h.keys.load('pc')).toBeNull()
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
    expect(await late.keys.load('pc')).toBeNull()

    const gone = await setup()
    await gone.relay.start()
    await gone.relay.connect()
    gone.setRow({ state: 'off' })
    await gone.ticks.fire()
    expect(gone.relay.view()).toEqual({ k: 'off', code: null })
    expect(await gone.keys.load('pc')).toBeNull()
  })
})

describe('AC-19112 연결된 PC', () => {
  it('AC-19112.1 · AC-19112.2 짝이 있으면 연결됨 카드이고 4초 시계로 phone_poll을 부른다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await flush()
    expect(last(h)).toMatchObject({ k: 'on', label: 'Android 폰', pairedAt: '2026-12-23T00:30:00.000Z', seen: '2026-12-23T00:59:30.000Z', run: null })
    expect(h.ticks.made.some((t) => t.ms === 4000 && t.fn)).toBe(true)
    expect(h.server.poll).toHaveBeenCalledWith(LINK, 'pc', 0)
  })

  it('AC-19112.3 [연결 끊기]는 도우미 phone.off · phone_link_off · 열쇠 지우기', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.relay.disconnect()
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: LINK })
    expect(h.server.off).toHaveBeenCalledWith(LINK)
    expect(await h.keys.load('pc')).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19112.4 도우미에 짝이 없으면 열쇠를 지우고, 도우미에만 남은 짝은 phone.off로 지운다', async () => {
    const h = await setup({ paired: true, helperLinks: [OLD] })
    await h.relay.start()
    expect(h.call).toHaveBeenCalledWith('phone.off', { link: OLD })
    expect(await h.keys.load('pc')).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })
  })

  it('AC-19112.4 서버가 off면 열쇠를 지우고 처음으로, 묻기 중에 off가 와도 같다', async () => {
    const h = await setup({ paired: true, row: { state: 'off' } })
    await h.relay.start()
    expect(await h.keys.load('pc')).toBeNull()
    expect(last(h)).toEqual({ k: 'off', code: null })

    const later = await setup({ paired: true })
    await later.relay.start()
    later.setPolled({ state: 'off' })
    await later.ticks.fire()
    expect(await later.keys.load('pc')).toBeNull()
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
    h.helper.period = { from: null, to: null }
    await h.relay.start()
    await h.phoneSays({ k: 'ask' })
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'state', period: null, institution: '12345678', ready: false })
  })

  it('AC-19107.1 불러온 날이면 바로 목록을 잠가 보낸다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-22' })
    expect(h.load).not.toHaveBeenCalled()
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'list', day: '2026-12-22' })
    expect(h.server.send).toHaveBeenLastCalledWith(LINK, 'pc', SEALED)
  })

  it('AC-19107.1 불러온 기간에 없는 날이면 그날만 불러온 뒤 목록을 보낸다', async () => {
    const h = await setup({ paired: true })
    await h.relay.start()
    await h.phoneSays({ k: 'list', day: '2026-12-21' })
    expect(h.load).toHaveBeenCalledWith('2026-12-21')
    expect(h.sealedWhat.at(-1)).toEqual({ k: 'list', day: '2026-12-21' })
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
    expect(h.inputs[0].options).toEqual({ phone: true })
    h.inputs[0].started({ type: 'inputStart', run: h.inputs[0].run, ok: true, count: 7, askPc: false })
    h.part(0, 7)
    await flush()
    expect(last(h)).toMatchObject({ k: 'on', run: { day: '2026-12-22', done: 0, total: 7, stopping: false } })
    h.progress(2, 5)
    await flush()
    expect(last(h)).toMatchObject({ run: { done: 2, total: 7 } })
    expect(h.sealedWhat).toContainEqual({ k: 'run', done: 2 })
    h.part(5, 7)
    h.progress(1, 2)
    await flush()
    expect(last(h)).toMatchObject({ run: { done: 6, total: 7 } })
    expect(h.sealedWhat).toContainEqual({ k: 'run', done: 6 })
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
