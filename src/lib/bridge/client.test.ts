import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { ArgsOf, BridgeState, ChromeRuntimeLike, ChunkSink, PortLike, ResultOf, SendResult, SheetCommand } from '@/types/bridge'
import { BUSY_RETRY_MS } from './busyRetry'
import { connectBridge } from './client'
import { EXTENSION_ID } from './extensionId'
import { BridgeError } from './protocol'
import { LATEST_HELPER } from './versions'

// 가짜 Port: 웹이 보낸 것을 모으고, 시험이 확장의 답·끊김을 흉내 낸다
class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  disconnected = false
  private messageFns: ((m: unknown) => void)[] = []
  private disconnectFns: (() => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: (fn: () => void) => void this.disconnectFns.push(fn) }

  postMessage(m: unknown) {
    if (this.disconnected) throw new Error('Attempting to use a disconnected port object')
    this.sent.push(m as Record<string, unknown>)
  }
  disconnect() {
    this.disconnected = true
  }
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
  last() {
    return this.sent[this.sent.length - 1]
  }
  /** 다른 쪽(확장·크롬)이 끊었다 */
  fireDisconnect() {
    this.disconnected = true
    for (const fn of this.disconnectFns) fn()
  }
}

function fakeRuntime(opts: { throws?: boolean } = {}) {
  const ports: FakePort[] = []
  const ids: string[] = []
  const runtime: ChromeRuntimeLike = {
    lastError: undefined,
    connect(id: string) {
      ids.push(id)
      if (opts.throws) throw new Error('Invalid extension id')
      const port = new FakePort()
      ports.push(port)
      return port
    },
  }
  // 크롬은 onDisconnect를 부르는 동안에만 lastError를 채운다
  const drop = (port: FakePort, lastError?: string) => {
    runtime.lastError = lastError === undefined ? undefined : { message: lastError }
    port.fireDisconnect()
    runtime.lastError = undefined
  }
  return { runtime, ports, ids, drop }
}

function fakeSink() {
  const calls: unknown[][] = []
  const sink: ChunkSink = {
    chunk: (id, seq, data) => void calls.push(['chunk', id, seq, data]),
    end: (id, count, bytes, sha256) => void calls.push(['end', id, count, bytes, sha256]),
    abort: (id, code) => void calls.push(['abort', id, code]),
  }
  return { sink, calls }
}

const SHA = 'a'.repeat(64)
// 도우미는 웹이 아는 최신(LATEST_HELPER)과 같은 판: "새 도우미가 있어요"가 뜨지 않는다
const HELLO_DATA = { helperVersion: LATEST_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const PATIENT_JSON_PART1 = '{"visits":[{"chart":"000123","name":"가상'
const PATIENT_JSON_PART2 = '환자01","memo":"가짜 메모"}]}'

function setup() {
  const fake = fakeRuntime()
  const { sink, calls } = fakeSink()
  let n = 0
  const bridge = connectBridge({ runtime: fake.runtime, sink, newId: () => `req-${++n}` })
  const states: BridgeState[] = []
  bridge.onState((s) => states.push(s))
  const port = fake.ports[0]
  return { ...fake, bridge, sink, calls, states, port }
}

async function ready() {
  const t = setup()
  const hello = t.bridge.hello()
  t.port.reply({ v: 1, id: t.port.last().id, type: 'result', data: HELLO_DATA })
  await hello
  return t
}

async function rejectCode(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(BridgeError)
    return (e as BridgeError).code
  }
  throw new Error('거절되지 않았다')
}

afterEach(() => {
  // 다시 붙기 시험(AC-16101.3)이 중간에 실패해도 가짜 시계가 다음 시험으로 새지 않게
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('AC-004.3 연결과 상태', () => {
  it('AC-004.3 chrome.runtime이 없으면 no-extension이 되고 던지지 않는다', async () => {
    const { sink } = fakeSink()
    const bridge = connectBridge({ runtime: undefined, sink })
    expect(bridge.state()).toBe('no-extension')
    await expect(bridge.hello()).resolves.toEqual({ state: 'no-extension', helperUpdateAvailable: false })
    expect(await rejectCode(bridge.call('bit.check', {}))).toBe('E-EXT-MISSING')
    expect(() => bridge.close()).not.toThrow()
  })

  it('AC-004.3 connect가 던져도 no-extension이 되고 던지지 않는다', () => {
    const fake = fakeRuntime({ throws: true })
    const bridge = connectBridge({ runtime: fake.runtime, sink: fakeSink().sink })
    expect(bridge.state()).toBe('no-extension')
  })

  it('AC-004.3 확장에는 EXTENSION_ID로 한 번 연결하고, 처음 상태는 connecting', () => {
    const t = setup()
    expect(t.ids).toEqual([EXTENSION_ID])
    expect(t.bridge.state()).toBe('connecting')
  })

  it('AC-004.3 연결이 곧바로 끊기면(lastError) no-extension, 기다리던 hello도 no-extension으로 끝난다', async () => {
    const t = setup()
    const hello = t.bridge.hello()
    t.drop(t.port, 'Could not establish connection. Receiving end does not exist.')
    await expect(hello).resolves.toEqual({ state: 'no-extension', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('no-extension')
    expect(t.states).toEqual(['no-extension'])
  })

  it('AC-004.3 hello가 E-HELPER-MISSING이면 no-helper', async () => {
    const t = setup()
    const hello = t.bridge.hello()
    t.port.reply({ v: 1, id: t.port.last().id, type: 'error', code: 'E-HELPER-MISSING' })
    await expect(hello).resolves.toEqual({ state: 'no-helper', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('no-helper')
  })

  it('AC-004.3·AC-16101.3 확장이 다시 붙기 차례를 다 쓰도록 E-BRIDGE-BUSY(id 빈 글자)를 주고 끊으면 busy이고, 끊긴 뒤에도 busy다', async () => {
    vi.useFakeTimers()
    const t = setup()
    const hello = t.bridge.hello()
    for (let i = 0; i <= BUSY_RETRY_MS.length; i++) {
      const port = t.ports[t.ports.length - 1]
      port.reply({ v: 1, id: '', type: 'error', code: 'E-BRIDGE-BUSY' })
      t.drop(port)
      if (i < BUSY_RETRY_MS.length) await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS[i])
    }
    vi.useRealTimers()
    expect(t.ports).toHaveLength(BUSY_RETRY_MS.length + 1)
    await expect(hello).resolves.toEqual({ state: 'busy', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('busy')
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-BRIDGE-BUSY')
  })

  it('AC-005.16·AC-004.3·AC-012.1·AC-3402.2·AC-4101.5·AC-4405.3·AC-4902.6·AC-5401.3·AC-5903.5·AC-6106.1·AC-6611.1·AC-6912.6 hello가 맞으면 ready이고 버전을 돌려준다(도우미가 새 판 LATEST_HELPER이면 새 도우미 알림 없음)', async () => {
    const t = setup()
    const hello = t.bridge.hello()
    expect(t.port.last()).toEqual({ v: 1, id: 'req-1', cmd: 'hello', args: {} })
    t.port.reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
    await expect(hello).resolves.toEqual({
      state: 'ready',
      helperVersion: LATEST_HELPER,
      extensionVersion: '0.1.0',
      helperUpdateAvailable: false,
    })
    expect(t.bridge.state()).toBe('ready')
    expect(t.states).toEqual(['ready'])
  })

  it('AC-4405.3·AC-6912.6 예전 판 0.6.0 도우미는 막지 않고 ready이지만 새 도우미 알림이 뜬다(MIN 0.3.0 그대로, LATEST는 LATEST_HELPER)', async () => {
    const t = setup()
    const hello = t.bridge.hello()
    t.port.reply({ v: 1, id: 'req-1', type: 'result', data: { ...HELLO_DATA, helperVersion: '0.6.0' } })
    await expect(hello).resolves.toEqual({
      state: 'ready',
      helperVersion: '0.6.0',
      extensionVersion: '0.1.0',
      helperUpdateAvailable: true,
    })
    expect(t.bridge.state()).toBe('ready')
  })

  it('AC-004.3·AC-004.4 도우미가 낮으면 update-helper, 그 상태에서 명령은 보내지 않고 E-HELPER-OLD', async () => {
    const t = setup()
    const hello = t.bridge.hello()
    t.port.reply({ v: 1, id: 'req-1', type: 'result', data: { ...HELLO_DATA, helperVersion: '0.0.9' } })
    expect((await hello).state).toBe('update-helper')
    expect(t.bridge.state()).toBe('update-helper')
    const before = t.port.sent.length
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-HELPER-OLD')
    expect(t.port.sent.length).toBe(before)
  })

  it('AC-004.3·AC-004.4 확장 protocol이 다르면 update-extension, 명령은 E-EXT-OLD', async () => {
    const t = setup()
    const hello = t.bridge.hello()
    t.port.reply({ v: 1, id: 'req-1', type: 'result', data: { ...HELLO_DATA, extensionProtocol: 2 } })
    expect((await hello).state).toBe('update-extension')
    expect(await rejectCode(t.bridge.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' }))).toBe('E-EXT-OLD')
  })

  it('AC-004.3 hello 전(connecting)에는 명령을 보내지 않는다', async () => {
    const t = setup()
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-BRIDGE-REJECTED')
    expect(t.port.sent).toEqual([])
  })

  it.each([
    { ...HELLO_DATA, extra: 1 },
    { helperVersion: '0.1.0', protocol: 1 },
    { ...HELLO_DATA, helperVersion: 1 },
    { ...HELLO_DATA, protocol: '1' },
    { ...HELLO_DATA, extensionVersion: '가상환자01' },
    null,
  ])('AC-004.3·AC-004.6 hello 답 모양이 틀리면(%j) E-BRIDGE-BAD-REPLY', async (data) => {
    const t = setup()
    const hello = t.bridge.hello()
    t.port.reply({ v: 1, id: 'req-1', type: 'result', data })
    expect(await rejectCode(hello)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.bridge.state()).not.toBe('ready')
  })

  it('AC-004.3 onState는 바뀔 때만 알리고, 끊은 뒤에는 알리지 않는다', async () => {
    const t = setup()
    const seen: BridgeState[] = []
    const off = t.bridge.onState((s) => seen.push(s))
    const hello = t.bridge.hello()
    t.port.reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
    await hello
    off()
    t.drop(t.port)
    expect(seen).toEqual(['ready'])
    expect(t.states).toEqual(['ready', 'disconnected'])
  })

  it('AC-004.3 진짜 chrome.runtime 모양이 ChromeRuntimeLike에 맞는다(타입)', () => {
    expectTypeOf<typeof chrome.runtime>().toExtend<ChromeRuntimeLike>()
  })
})

describe('AC-004.5 환자 자료 명령: 조각은 풀지 않고 sink로', () => {
  it('AC-004.5 chunk·end를 JSON.parse 없이 sink로 넘기고 부른 쪽에는 {id, count}만 준다', async () => {
    const t = await ready()
    const parse = vi.spyOn(JSON, 'parse')
    const p = t.bridge.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    expect(t.port.last()).toEqual({ v: 1, id: 'req-2', cmd: 'claim.month', args: { from: '2026-10-01', to: '2026-10-31' } })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: PATIENT_JSON_PART1 })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 1, data: PATIENT_JSON_PART2 })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 2, bytes: 120, sha256: SHA })
    const result = await p
    expect(result).toEqual({ id: 'req-2', count: 2 })
    expect(Object.keys(result).sort()).toEqual(['count', 'id'])
    expect(JSON.stringify(result)).not.toContain('가상환자01')
    expect(t.calls).toEqual([
      ['chunk', 'req-2', 0, PATIENT_JSON_PART1],
      ['chunk', 'req-2', 1, PATIENT_JSON_PART2],
      ['end', 'req-2', 2, 120, SHA],
    ])
    expect(parse).not.toHaveBeenCalled()
  })

  it('AC-004.5 작은 답도 chunk 하나 + end로 온다', async () => {
    const t = await ready()
    const p = t.bridge.stream('sam.latest', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: '[]' })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: 2, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 1 })
  })

  it('AC-004.5 stream은 환자 자료 명령만, call은 숫자·상태 명령만 보낸다(다르면 E-BRIDGE-REJECTED)', async () => {
    const t = await ready()
    const before = t.port.sent.length
    // 타입이 막는 것을 실행 중에도 막는다
    const bridge = t.bridge as unknown as {
      stream(c: string, a: unknown): Promise<unknown>
      call(c: string, a: unknown): Promise<unknown>
    }
    expect(await rejectCode(bridge.stream('claim.dates', { from: '2026-10-01', to: '2026-10-02' }))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.stream('store.save', {}))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.call('claim.month', { from: '2026-10-01', to: '2026-10-02' }))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.call('hello', {}))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.call('nope', {}))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.call('bit.check', null))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.call('bit.check', []))).toBe('E-BRIDGE-REJECTED')
    expect(t.port.sent.length).toBe(before)
  })

  it.each([
    { why: '순서가 0부터가 아니다', reply: { v: 1, id: 'req-2', type: 'chunk', seq: 1, data: 'x' } },
    { why: 'data가 글자가 아니다', reply: { v: 1, id: 'req-2', type: 'chunk', seq: 0, data: 5 } },
    { why: '모르는 칸', reply: { v: 1, id: 'req-2', type: 'chunk', seq: 0, data: 'x', extra: 1 } },
    { why: 'v가 다르다', reply: { v: 2, id: 'req-2', type: 'chunk', seq: 0, data: 'x' } },
    { why: '받은 조각 수와 count가 다르다', reply: { v: 1, id: 'req-2', type: 'end', count: 1, bytes: 1, sha256: SHA } },
    { why: 'sha256 모양', reply: { v: 1, id: 'req-2', type: 'end', count: 0, bytes: 0, sha256: 'A'.repeat(64) } },
    { why: '모르는 type', reply: { v: 1, id: 'req-2', type: 'nope' } },
  ])('AC-004.5·AC-004.6 틀린 답($why)은 E-BRIDGE-BAD-REPLY, 조각을 버리게 sink.abort', async ({ reply }) => {
    const t = await ready()
    const p = t.bridge.stream('claim.memos', { from: '2026-10-01', to: '2026-10-31' })
    t.port.reply(reply)
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })

  it('AC-004.5 도우미가 오류를 주면 sink.abort 뒤 그 번호로 거절한다', async () => {
    const t = await ready()
    const p = t.bridge.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: PATIENT_JSON_PART1 })
    t.port.reply({ v: 1, id: 'req-2', type: 'error', code: 'E-BIT-READ-FAILED' })
    expect(await rejectCode(p)).toBe('E-BIT-READ-FAILED')
    expect(t.calls).toEqual([
      ['chunk', 'req-2', 0, PATIENT_JSON_PART1],
      ['abort', 'req-2', 'E-BIT-READ-FAILED'],
    ])
  })

  it('AC-004.5 끝난 요청·모르는 id의 답은 버린다', async () => {
    const t = await ready()
    const p = t.bridge.stream('sam.latest', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: '[]' })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: 2, sha256: SHA })
    await p
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 1, data: 'late' })
    t.port.reply({ v: 1, id: 'other', type: 'chunk', seq: 0, data: 'x' })
    t.port.reply('not an object')
    expect(t.calls).toHaveLength(2)
  })
})

describe('AC-004.6 숫자·상태 명령의 답 모양 검사', () => {
  async function callWith(cmd: 'bit.check' | 'bit.register' | 'claim.dates', data: unknown) {
    const t = await ready()
    const args = cmd === 'claim.dates' ? { from: '2026-10-01', to: '2026-10-31' } : {}
    const p = t.bridge.call(cmd as 'claim.dates', args as { from: string; to: string })
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data })
    return { t, p }
  }

  const DATES = { days: [{ date: '2026-10-01', visits: 52, memoInBit: 3 }, { date: '2026-10-02', visits: 1, memoInBit: 0 }] }
  const CHECK = {
    steps: [
      { name: 'find', ok: true },
      { name: 'db', ok: true },
      { name: 'registration', ok: true },
    ],
    registered: true,
    institutionCode: '12345678',
  }
  const CHECK_FAILED = {
    steps: [
      { name: 'find', ok: true },
      { name: 'db', ok: false, code: 'E-BIT-DB-FAILED' },
      { name: 'registration', ok: false, code: 'E-BIT-DB-FAILED' },
    ],
    registered: false,
  }

  it.each([
    ['claim.dates', DATES],
    ['claim.dates', { days: [] }],
    ['bit.check', CHECK],
    ['bit.check', CHECK_FAILED],
    ['bit.register', { registered: true }],
    ['bit.register', { registered: false }],
  ] as const)('AC-004.6 %s의 맞는 답 %j는 그대로 돌려준다', async (cmd, data) => {
    const { p } = await callWith(cmd, data)
    await expect(p).resolves.toEqual(data)
  })

  it('AC-004.6 call은 봉투 {v: 1, id, cmd, args}로 보낸다', async () => {
    const { t } = await callWith('claim.dates', DATES)
    expect(t.port.sent[1]).toEqual({ v: 1, id: 'req-2', cmd: 'claim.dates', args: { from: '2026-10-01', to: '2026-10-31' } })
  })

  it.each([
    ['claim.dates', null],
    ['claim.dates', { days: {} }],
    ['claim.dates', { days: [], extra: 1 }],
    ['claim.dates', { days: [{ date: '2026-13-01', visits: 1, memoInBit: 0 }] }],
    ['claim.dates', { days: [{ date: '2026-02-30', visits: 1, memoInBit: 0 }] }],
    ['claim.dates', { days: [{ date: '20261001', visits: 1, memoInBit: 0 }] }],
    ['claim.dates', { days: [{ date: '2026-10-01', visits: -1, memoInBit: 0 }] }],
    ['claim.dates', { days: [{ date: '2026-10-01', visits: 1.5, memoInBit: 0 }] }],
    ['claim.dates', { days: [{ date: '2026-10-01', visits: '3', memoInBit: 0 }] }],
    ['claim.dates', { days: [{ date: '2026-10-01', visits: 1 }] }],
    ['claim.dates', { days: [{ date: '2026-10-01', visits: 1, memoInBit: 0, name: '가상환자01' }] }],
    ['claim.dates', { days: Array.from({ length: 401 }, () => ({ date: '2026-10-01', visits: 1, memoInBit: 0 })) }],
    ['bit.check', { ...CHECK, registered: 'yes' }],
    ['bit.check', { ...CHECK, institutionCode: '1234567' }],
    ['bit.check', { ...CHECK, institutionCode: 12345678 }],
    ['bit.check', { ...CHECK, steps: [{ name: 'other', ok: true }] }],
    ['bit.check', { ...CHECK, steps: CHECK.steps.slice(0, 2) }],
    ['bit.check', { ...CHECK, steps: [CHECK.steps[1], CHECK.steps[0], CHECK.steps[2]] }],
    ['bit.check', { ...CHECK, steps: [{ name: 'find', ok: 1 }, CHECK.steps[1], CHECK.steps[2]] }],
    ['bit.check', { ...CHECK, steps: [{ name: 'find', ok: false, code: '가상환자01' }, CHECK.steps[1], CHECK.steps[2]] }],
    ['bit.check', { ...CHECK, steps: [{ name: 'find', ok: true, note: 'x' }, CHECK.steps[1], CHECK.steps[2]] }],
    ['bit.check', { ...CHECK, patient: '가상환자01' }],
    ['bit.register', { registered: 1 }],
    ['bit.register', {}],
    ['bit.register', { registered: true, hospitalName: '가짜' }],
  ] as const)('AC-004.6 %s의 틀린 답 %j는 E-BRIDGE-BAD-REPLY', async (cmd, data) => {
    const { p, t } = await callWith(cmd, data)
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    // 숫자 명령은 sink를 쓰지 않는다
    expect(t.calls).toEqual([])
  })

  it.each([
    ['가짜정형외과의원'],
    [''],
    ['x'.repeat(101)],
    [null],
    [12345678],
  ] as const)('AC-005.10 bit.check 답에 hospitalName(%j)이 있으면 값과 상관없이 E-BRIDGE-BAD-REPLY', async (hospitalName) => {
    const { p, t } = await callWith('bit.check', { ...CHECK, hospitalName })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([])
  })

  it('AC-005.10 등록 안 된 bit.check 답에 hospitalName이 있어도 E-BRIDGE-BAD-REPLY', async () => {
    const { p } = await callWith('bit.check', { ...CHECK_FAILED, hospitalName: '가짜정형외과의원' })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-005.10 ResultOf<bit.check> 타입은 {steps, registered, institutionCode?, uploadKey?}이고 hospitalName이 없다', () => {
    // 타입 검사(tsc·next build)에서 확인한다
    expectTypeOf<keyof ResultOf<'bit.check'>>().toEqualTypeOf<'steps' | 'registered' | 'institutionCode' | 'uploadKey'>()
    expectTypeOf<ResultOf<'bit.check'>['institutionCode']>().toEqualTypeOf<string | undefined>()
  })

  // ── 수납 명령 여덟(sheet.*, spec google-link TASK-23 (라)): 명령마다 정해 둔 열쇠로 검사한다 ─────────────
  // sheet.status·link·months·fill = lib/gsheet/reply.ts 읽기 함수, sheet.code·import·ping·catalog = lib/gsheet/settingsReply.ts 읽기 함수.
  // 맞는 답은 받은 그대로 돌려주고(부르는 쪽이 같은 함수로 다시 읽는다), 모르는 열쇠·틀린 꼴은 E-BRIDGE-BAD-REPLY. 값은 모두 지어낸 것
  async function callSheet(cmd: SheetCommand, data: unknown) {
    const t = await ready()
    const p = t.bridge.call(cmd, {} as never)
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data })
    return { t, p }
  }
  const TAG = '0123456789abcdef'
  const STATUS = { v: 1, secretTag: TAG, bitsheet: false, codeVersion: '8', url: 'https://script.google.com/macros/s/AKfycbFAKE0123456789/exec', shareWith: ['desk@fake.test'], verified: true }
  const MONTHS = { v: 1, version: '8', months: [{ ym: '2026-11', fileId: 'FAKEfileFAKEfile0001xyz', gids: { '1': 0, '26': 1234 } }, { ym: '2026-10', fileId: null, gids: {} }] }
  const FILL = {
    v: 1,
    ...Object.fromEntries(
      ['rows', 'patients', 'added', 'filled', 'overwritten', 'skipped', 'cancelCleared', 'cancelKept', 'freeFixed', 'inserted', 'cleaned', 'shareFailed', 'ratioFixed', 'ratioSkippedCount', 'split', 'free', 'paidOnly', 'notes'].map((k, i) => [k, i]),
    ),
    full: true,
    created: false,
    ratioFailed: false,
    oldCode: false,
    ratioSkipped: ['26!J9'],
    notPut: { noName: 0, unlinked: 1, negative: 0, noChart: 2 },
    fileId: 'FAKEfileFAKEfile0001xyz',
    sheetGid: 1234,
    version: '8',
  }
  const CATALOG = {
    v: 1,
    hospitals: [{ code: 'H01', name: '가짜정형외과의원', recent: 12 }],
    depts: [{ code: 'D1', name: '정형외과', n90: 30, today: true }],
    rx: [{ code: 'MM001', name: '가짜 처방', cls: 'block', n90: 4 }],
    hospitalName: '가짜정형외과의원',
  }

  it.each([
    ['sheet.status', STATUS],
    ['sheet.status', { ...STATUS, secretTag: null, url: null, shareWith: [] }],
    ['sheet.link', { v: 1, ok: true }],
    ['sheet.link', { v: 1, ok: true, same: true }],
    ['sheet.months', MONTHS],
    ['sheet.fill', FILL],
    ['sheet.fill', { v: 1, unchanged: true, rows: 5 }],
    ['sheet.code', { v: 1, secretTag: TAG, codeVersion: '8' }],
    ['sheet.import', { v: 1, secretTag: TAG, settings: { firstRow: 5, cols: { name: 'C' } } }],
    ['sheet.ping', { v: 1, ok: true, templateTitle: '가짜 원본', version: '8' }],
    ['sheet.ping', { v: 1, ok: false, code: 'E-GSHEET-KEY' }],
    ['sheet.catalog', CATALOG],
    ['sheet.catalog', { v: 1, hospitals: [], depts: [], rx: [], hospitalName: '' }],
  ] as const)('AC-004.6 %s의 맞는 답 %j는 그대로 돌려준다', async (cmd, data) => {
    const { p, t } = await callSheet(cmd, data)
    await expect(p).resolves.toEqual(data)
    expect(t.calls).toEqual([])
  })

  it.each([
    ['sheet.status', { ...STATUS, secret: 'fake-secret' }],
    ['sheet.status', { ...STATUS, name: '가상환자01' }],
    ['sheet.status', { ...STATUS, v: 2 }],
    ['sheet.status', { ...STATUS, secretTag: 'NOT-A-TAG' }],
    ['sheet.status', (({ verified: _, ...rest }) => rest)(STATUS)],
    ['sheet.link', { v: 1, ok: false }],
    ['sheet.link', { v: 1, ok: true, url: 'https://script.google.com/macros/s/AKfycbFAKE0123456789/exec' }],
    ['sheet.months', { ...MONTHS, months: [{ ym: '2026-13', fileId: null, gids: {} }] }],
    ['sheet.months', { ...MONTHS, months: [{ ym: '2026-11', fileId: null, gids: { '32': 1 } }] }],
    ['sheet.months', { ...MONTHS, extra: 1 }],
    ['sheet.fill', { ...FILL, name: '가상환자01' }],
    ['sheet.fill', { ...FILL, rows: -1 }],
    ['sheet.fill', { ...FILL, ratioSkipped: ['홍길동'] }],
    ['sheet.fill', { v: 1, unchanged: true, rows: 5, chart: '1234' }],
    ['sheet.code', { v: 1, secretTag: TAG, codeVersion: '8', secret: 'fake-secret' }],
    ['sheet.code', { v: 1, secretTag: TAG }],
    ['sheet.import', { v: 1, secretTag: TAG, settings: { scriptUrl: 'https://script.google.com/macros/s/AKfycbFAKE0123456789/exec' } }],
    ['sheet.import', { v: 1, secretTag: TAG, settings: { nested: { shareWith: ['a@fake.test'] } } }],
    ['sheet.ping', { v: 1, templateTitle: '가짜 원본' }],
    ['sheet.ping', { v: 1, ok: true, message: '구글이 준 글' }],
    ['sheet.catalog', (({ hospitalName: _, ...rest }) => rest)(CATALOG)],
    ['sheet.catalog', { ...CATALOG, rx: [{ code: 'MM001', name: '가짜 처방', cls: 'block', n90: 4, patient: '가상환자01' }] }],
    ['sheet.catalog', null],
  ] as const)('AC-004.6 %s의 틀린 답 %j는 E-BRIDGE-BAD-REPLY', async (cmd, data) => {
    const { p, t } = await callSheet(cmd, data)
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([])
  })

  it.each([
    ['claim.dates', { days: [], extra: 1 }],
    ['bit.check', { ...CHECK, patient: '가상환자01' }],
    ['bit.register', {}],
  ] as const)('AC-004.6 수납 명령 검사를 더한 뒤에도 지금 숫자 명령 %s의 틀린 답은 그대로 거절한다', async (cmd, data) => {
    const { p } = await callWith(cmd, data)
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
  })

  // spec revisit-sync AC-9715.1: 숫자·상태 명령에 revisit.status·link·ping 셋이 더해진다(revisit.push는 call로 부를 수 없다)
  // spec erp-tab AC-11402.1: ERP 마감 명령 셋과 erp.open이 더해진다
  // spec phone-memo AC-19115.1: 폰 짝 명령 셋과 bit.listPeriod가 더해진다
  // spec phone-erp AC-19406.2: 폰에서 시킨 채우기 명령 셋(erp.fill · fillState · fillStop)이 더해진다
  it('AC-004.6·AC-9715.1·AC-11402.1·AC-19115.1·AC-19406.2 sheet.*·revisit.status·link·ping·closing.*·erp.open·phone.*·bit.listPeriod 부르기 타입은 SheetCommand와 리비짓 셋·마감 셋·erp.open·erp.fill 셋·폰 셋·bit.listPeriod를 받는다(타입 검사 — tsc)', () => {
    expectTypeOf<Parameters<ReturnType<typeof connectBridge>['call']>[0]>().toEqualTypeOf<
      | 'bit.check'
      | 'bit.register'
      | 'claim.dates'
      | 'revenue.days'
      | 'revisit.status'
      | 'revisit.link'
      | 'revisit.ping'
      | 'closing.codes'
      | 'closing.day'
      | 'closing.findCodes'
      | 'erp.open'
      | 'erp.fill'
      | 'erp.fillState'
      | 'erp.fillStop'
      | 'phone.pair'
      | 'phone.off'
      | 'phone.links'
      | 'phone.host'
      | 'phone.hostSay'
      | 'bit.listPeriod'
      | SheetCommand
    >()
  })

  it('AC-004.6 result 봉투에 모르는 칸이 있으면 E-BRIDGE-BAD-REPLY', async () => {
    const t = await ready()
    const p = t.bridge.call('bit.register', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { registered: true }, extra: '가상환자01' })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-004.6 숫자 명령에 chunk·end·progress가 오면 E-BRIDGE-BAD-REPLY이고 sink에 넘기지 않는다', async () => {
    for (const reply of [
      { type: 'chunk', seq: 0, data: '{"name":"가상환자01"}' },
      { type: 'end', count: 0, bytes: 0, sha256: SHA },
      { type: 'progress', done: 0, total: 1 },
    ]) {
      const t = await ready()
      const p = t.bridge.call('claim.dates', { from: '2026-10-01', to: '2026-10-31' })
      t.port.reply({ v: 1, id: 'req-2', ...reply })
      expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
      expect(t.calls).toEqual([])
    }
  })

  it('AC-004.6 환자 자료 명령에 result가 오면 E-BRIDGE-BAD-REPLY이고 sink.abort', async () => {
    const t = await ready()
    const p = t.bridge.stream('stats.rows', { from: '2026-10-01', to: '2026-10-31' })
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { rows: [{ name: '가상환자01' }] } })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })

  it('AC-004.6 예외: store.save는 보내는 쪽만 환자 자료이고 답은 result {saved: true}다', async () => {
    const t = await ready()
    const p = t.bridge.send('store.save', '{"month":"2026-10"}')
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { saved: true } })
    await expect(p).resolves.toEqual({ saved: true })
  })

  it.each([{ saved: false }, { saved: true, extra: 1 }, {}, null])(
    'AC-004.6·AC-004.9 store.save 답이 %j이면 E-BRIDGE-BAD-REPLY',
    async (data) => {
      const t = await ready()
      const p = t.bridge.send('store.save', '{}')
      t.port.reply({ v: 1, id: 'req-2', type: 'result', data })
      expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    },
  )

  it('AC-004.6 store.save에 chunk가 오면 E-BRIDGE-BAD-REPLY이고 sink에 넘기지 않는다', async () => {
    const t = await ready()
    const p = t.bridge.send('store.save', '{}')
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: '가상환자01' })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(JSON.stringify(t.calls)).not.toContain('가상환자01')
  })

  it('AC-004.6 도우미 오류 번호는 그대로, 번호 모양이 아니면 E-BRIDGE-BAD-REPLY', async () => {
    const t = await ready()
    const p1 = t.bridge.call('bit.check', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'error', code: 'E-BIT-NOT-FOUND' })
    expect(await rejectCode(p1)).toBe('E-BIT-NOT-FOUND')
    const p2 = t.bridge.call('bit.check', {})
    t.port.reply({ v: 1, id: 'req-3', type: 'error', code: 'System.Exception: 가상환자01' })
    expect(await rejectCode(p2)).toBe('E-BRIDGE-BAD-REPLY')
    const p3 = t.bridge.call('bit.check', {})
    t.port.reply({ v: 1, id: 'req-4', type: 'error', code: 'E-BIT-NOT-FOUND', message: '가상환자01' })
    expect(await rejectCode(p3)).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-004.3·AC-004.6 쓰는 중 도우미가 사라지면(E-HELPER-MISSING) 그 번호로 끝나고 no-helper', async () => {
    const t = await ready()
    const p = t.bridge.call('bit.check', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'error', code: 'E-HELPER-MISSING' })
    expect(await rejectCode(p)).toBe('E-HELPER-MISSING')
    expect(t.bridge.state()).toBe('no-helper')
  })
})

describe('AC-004.7 끊김', () => {
  it('AC-004.7 끊기면 기다리던 요청은 E-BRIDGE-DISCONNECTED, 환자 자료 요청만 sink.abort', async () => {
    const t = await ready()
    const small = t.bridge.call('bit.check', {})
    const big = t.bridge.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    const save = t.bridge.send('store.save', '{}')
    const input = t.bridge.send('bit.input', '{"items":[]}')
    t.port.reply({ v: 1, id: 'req-3', type: 'chunk', seq: 0, data: PATIENT_JSON_PART1 })
    t.drop(t.port)
    expect(await rejectCode(small)).toBe('E-BRIDGE-DISCONNECTED')
    expect(await rejectCode(big)).toBe('E-BRIDGE-DISCONNECTED')
    expect(await rejectCode(save)).toBe('E-BRIDGE-DISCONNECTED')
    expect(await rejectCode(input)).toBe('E-BRIDGE-DISCONNECTED')
    expect(t.calls).toEqual([
      ['chunk', 'req-3', 0, PATIENT_JSON_PART1],
      ['abort', 'req-3', 'E-BRIDGE-DISCONNECTED'],
      ['abort', 'req-5', 'E-BRIDGE-DISCONNECTED'],
    ])
    expect(t.bridge.state()).toBe('disconnected')
  })

  it('AC-004.7 끊긴 뒤의 요청은 보내지 않고 E-BRIDGE-DISCONNECTED', async () => {
    const t = await ready()
    t.drop(t.port)
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-BRIDGE-DISCONNECTED')
    expect(await rejectCode(t.bridge.hello())).toBe('E-BRIDGE-DISCONNECTED')
    expect(await rejectCode(t.bridge.send('store.save', '{}'))).toBe('E-BRIDGE-DISCONNECTED')
  })

  it('AC-004.7 ready 뒤에 lastError로 끊겨도 no-extension이 아니라 disconnected', async () => {
    const t = await ready()
    t.drop(t.port, 'Extension context invalidated.')
    expect(t.bridge.state()).toBe('disconnected')
  })

  it('AC-004.7 close()는 Port를 끊고 기다리던 요청을 같은 방법으로 끝낸다', async () => {
    const t = await ready()
    const big = t.bridge.stream('claim.memos', { from: '2026-10-01', to: '2026-10-31' })
    t.bridge.close()
    expect(t.port.disconnected).toBe(true)
    expect(await rejectCode(big)).toBe('E-BRIDGE-DISCONNECTED')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-DISCONNECTED']])
    expect(t.bridge.state()).toBe('disconnected')
  })

  it('AC-004.7 Port에 보내다 던지면(이미 끊김) 그 요청은 E-BRIDGE-DISCONNECTED', async () => {
    const t = await ready()
    t.port.disconnected = true
    expect(await rejectCode(t.bridge.stream('sam.latest', {}))).toBe('E-BRIDGE-DISCONNECTED')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-DISCONNECTED']])
    expect(t.bridge.state()).toBe('disconnected')
  })
})

describe('AC-004.9 send: Worker가 만든 글자를 그대로 봉투에', () => {
  const PAYLOAD = '{"items":[{"visitKey":"v1","chart":"000123","name":"가상환자01","date":"2026-10-01","memo":"가짜"}]}'

  it('AC-004.9 payload를 풀거나 고치지 않고 {v: 1, id, cmd, args: {payload}}에 글자 그대로 넣는다', async () => {
    const t = await ready()
    const parse = vi.spyOn(JSON, 'parse')
    const stringify = vi.spyOn(JSON, 'stringify')
    void t.bridge.send('bit.input', PAYLOAD)
    const parsed = parse.mock.calls.length
    const stringified = stringify.mock.calls.length
    vi.restoreAllMocks()
    expect(parsed).toBe(0)
    expect(stringified).toBe(0)
    const sent = t.port.last()
    expect(sent).toEqual({ v: 1, id: 'req-2', cmd: 'bit.input', args: { payload: PAYLOAD } })
    expect(Object.keys(sent).sort()).toEqual(['args', 'cmd', 'id', 'v'])
    expect((sent.args as { payload: string }).payload).toBe(PAYLOAD)
  })

  it('AC-004.9 JSON이 아닌 글자도 풀지 않으니 그대로 넘긴다(검사는 도우미가 한다)', async () => {
    const t = await ready()
    void t.bridge.send('store.save', '{"month":')
    expect(t.port.last().args).toEqual({ payload: '{"month":' })
  })

  it.each([
    ['claim.month', '{}'],
    ['hello', '{}'],
    ['bit.check', '{}'],
    ['nope', '{}'],
    ['store.save', { month: '2026-10' }],
    ['bit.input', undefined],
    ['bit.input', 5],
  ])('AC-004.9 send(%s, %j)는 보내지 않고 E-BRIDGE-REJECTED', async (cmd, payload) => {
    const t = await ready()
    const before = t.port.sent.length
    const bridge = t.bridge as unknown as { send(c: string, p: unknown): Promise<unknown> }
    expect(await rejectCode(bridge.send(cmd, payload))).toBe('E-BRIDGE-REJECTED')
    expect(t.port.sent.length).toBe(before)
  })

  it('AC-004.9 bit.input은 결과 조각을 sink로 넘기고 {id, count}로 끝난다', async () => {
    const t = await ready()
    const p = t.bridge.send('bit.input', PAYLOAD)
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 0, total: 1 })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: '[{"visitKey":"v1","result":"입력함"}]' })
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 1, total: 1 })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: 40, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 1 })
    expect(t.calls).toEqual([
      ['chunk', 'req-2', 0, '[{"visitKey":"v1","result":"입력함"}]'],
      ['end', 'req-2', 1, 40, SHA],
    ])
  })

  it('AC-004.9 bit.input에 result가 오면 E-BRIDGE-BAD-REPLY이고 sink.abort', async () => {
    const t = await ready()
    const p = t.bridge.send('bit.input', PAYLOAD)
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { saved: true } })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })
})

describe('AC-004.10 bit.input 진행 숫자', () => {
  it('AC-004.10 {v, id, type, done, total}이고 0 ≤ done ≤ total ≤ 500 정수면 onProgress({id, done, total})', async () => {
    const t = await ready()
    const seen: unknown[] = []
    t.bridge.onProgress((p) => seen.push(p))
    void t.bridge.send('bit.input', '{}')
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 0, total: 500 })
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 500, total: 500 })
    expect(seen).toEqual([
      { id: 'req-2', done: 0, total: 500 },
      { id: 'req-2', done: 500, total: 500 },
    ])
  })

  it('AC-004.10 onProgress가 돌려준 함수로 그만 듣는다', async () => {
    const t = await ready()
    const seen: unknown[] = []
    const off = t.bridge.onProgress((p) => seen.push(p))
    void t.bridge.send('bit.input', '{}')
    off()
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 1, total: 2 })
    expect(seen).toEqual([])
  })

  it.each([
    { done: 1, total: 2, name: '가상환자01' },
    { done: 3, total: 2 },
    { done: -1, total: 2 },
    { done: 1.5, total: 2 },
    { done: '1', total: 2 },
    { done: 1, total: 501 },
    { done: 1 },
    { done: Number.NaN, total: 2 },
  ])('AC-004.10 틀린 진행 %j은 E-BRIDGE-BAD-REPLY로 그 요청을 끝내고 sink.abort', async (fields) => {
    const t = await ready()
    const seen: unknown[] = []
    t.bridge.onProgress((p) => seen.push(p))
    const p = t.bridge.send('bit.input', '{}')
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', ...fields })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(seen).toEqual([])
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })

  it('AC-004.10 bit.input이 아닌 환자 자료 요청에 progress가 오면 E-BRIDGE-BAD-REPLY, sink.abort', async () => {
    const t = await ready()
    const seen: unknown[] = []
    t.bridge.onProgress((p) => seen.push(p))
    const p = t.bridge.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 0, total: 1 })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(seen).toEqual([])
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })

  it('AC-004.10 숫자 명령·store.save에 progress가 와도 E-BRIDGE-BAD-REPLY', async () => {
    const t = await ready()
    const seen: unknown[] = []
    t.bridge.onProgress((p) => seen.push(p))
    const p1 = t.bridge.call('bit.register', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 0, total: 1 })
    expect(await rejectCode(p1)).toBe('E-BRIDGE-BAD-REPLY')
    const p2 = t.bridge.send('store.save', '{}')
    t.port.reply({ v: 1, id: 'req-3', type: 'progress', done: 0, total: 1 })
    expect(await rejectCode(p2)).toBe('E-BRIDGE-BAD-REPLY')
    expect(seen).toEqual([])
  })
})

// spec revisit-sync TASK-8(REQ-9715): 리비짓 명령 — status·ping·link는 result 하나(lib/revisit/reply로 검사), push는 Worker 보내기(조각 답)만
describe('AC-9715.3 리비짓 명령: 답 모양과 부르는 길', () => {
  const TAG = '0123456789abcdef'
  const AT = '2026-12-01T08:47:00+09:00'
  const STATUS = { v: 1, hasKey: true, hospital: 1234, pcTag: TAG, testedAt: AT }
  const PING = { v: 1, ok: true, hospital: 1234, testedAt: AT }
  const LINKED = { v: 1, saved: true, hospital: 1234, pcTag: TAG, testedAt: AT }
  const PUSH_PAYLOAD = '{"v":1,"run":"open","from":"2026-11-30","to":"2026-11-30","dry":true,"tagNames":["F/U예정"],"tags":{"900001":[0]}}'

  async function callRevisit(cmd: 'revisit.status' | 'revisit.ping' | 'revisit.link', data: unknown) {
    const t = await ready()
    const p = t.bridge.call(cmd, {})
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data })
    return { t, p }
  }

  it.each([
    ['revisit.status', STATUS],
    ['revisit.status', { v: 1, hasKey: false, hospital: null, pcTag: null, testedAt: null }],
    ['revisit.ping', PING],
    ['revisit.link', LINKED],
    ['revisit.link', { v: 1, saved: false }],
  ] as const)('AC-9715.3 %s의 맞는 답 %j는 그대로 돌려주고 sink를 쓰지 않는다', async (cmd, data) => {
    const { p, t } = await callRevisit(cmd, data)
    await expect(p).resolves.toEqual(data)
    expect(t.port.sent[1]).toEqual({ v: 1, id: 'req-2', cmd, args: {} })
    expect(t.calls).toEqual([])
  })

  it.each([
    ['revisit.status', { ...STATUS, secret: 'fake-secret' }],
    ['revisit.status', { ...STATUS, name: '가상환자01' }],
    ['revisit.status', { ...STATUS, pcTag: 'x'.repeat(65) }],
    ['revisit.status', { ...STATUS, testedAt: 'x'.repeat(65) }],
    ['revisit.ping', { ...PING, hospital: -1 }],
    ['revisit.ping', { ...PING, chart: '900001' }],
    ['revisit.link', { ...LINKED, clientId: 'fake-client' }],
    ['revisit.link', { v: 1, saved: true }],
    ['revisit.link', null],
  ] as const)('AC-9715.3 %s의 틀린 답 %j는 E-BRIDGE-BAD-REPLY', async (cmd, data) => {
    const { p, t } = await callRevisit(cmd, data)
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([])
  })

  it('AC-9715.3 리비짓 숫자 명령에 chunk·progress가 오면 E-BRIDGE-BAD-REPLY이고 sink에 넘기지 않는다', async () => {
    const { p, t } = await callRevisit('revisit.status', undefined)
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    const p2 = t.bridge.call('revisit.ping', {})
    t.port.reply({ v: 1, id: 'req-3', type: 'chunk', seq: 0, data: '{"name":"가상환자01"}' })
    expect(await rejectCode(p2)).toBe('E-BRIDGE-BAD-REPLY')
    const p3 = t.bridge.call('revisit.link', {})
    t.port.reply({ v: 1, id: 'req-4', type: 'progress', done: 0, total: 1 })
    expect(await rejectCode(p3)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([])
  })

  it('AC-9715.3 revisit.push는 call·stream으로 부를 수 없다(보내지 않고 E-BRIDGE-REJECTED), 리비짓 셋은 stream·send로 부를 수 없다', async () => {
    const t = await ready()
    const before = t.port.sent.length
    const bridge = t.bridge as unknown as {
      call(c: string, a: unknown): Promise<unknown>
      stream(c: string, a: unknown): Promise<unknown>
      send(c: string, p: unknown): Promise<unknown>
    }
    expect(await rejectCode(bridge.call('revisit.push', { payload: PUSH_PAYLOAD }))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.stream('revisit.push', { payload: PUSH_PAYLOAD }))).toBe('E-BRIDGE-REJECTED')
    expect(await rejectCode(bridge.send('revisit.push', { tags: {} }))).toBe('E-BRIDGE-REJECTED')
    for (const cmd of ['revisit.status', 'revisit.link', 'revisit.ping']) {
      expect(await rejectCode(bridge.stream(cmd, {})), cmd).toBe('E-BRIDGE-REJECTED')
      expect(await rejectCode(bridge.send(cmd, '{}')), cmd).toBe('E-BRIDGE-REJECTED')
    }
    expect(t.port.sent.length).toBe(before)
  })

  it('AC-9715.3 send(revisit.push)는 Worker 글자를 풀지 않고 {payload}에 그대로 넣고, 조각 답을 sink로 넘겨 {id, count}로 끝난다', async () => {
    const t = await ready()
    const p = t.bridge.send('revisit.push', PUSH_PAYLOAD)
    expect(t.port.last()).toEqual({ v: 1, id: 'req-2', cmd: 'revisit.push', args: { payload: PUSH_PAYLOAD } })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: '{"v":1,"dry":true,"picked":3,' })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 1, data: '"visit":2,"tagOnly":1,"batches":1}' })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 2, bytes: 63, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 2 })
    expect(t.calls).toEqual([
      ['chunk', 'req-2', 0, '{"v":1,"dry":true,"picked":3,'],
      ['chunk', 'req-2', 1, '"visit":2,"tagOnly":1,"batches":1}'],
      ['end', 'req-2', 2, 63, SHA],
    ])
  })

  it('AC-9715.3 revisit.push에 result가 오면 E-BRIDGE-BAD-REPLY이고 sink.abort(store.save 예외를 넓히지 않는다)', async () => {
    const t = await ready()
    const p = t.bridge.send('revisit.push', PUSH_PAYLOAD)
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { saved: true } })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })

  it('AC-9715.3 진행(progress) 답은 bit.input만: revisit.push에 progress가 오면 E-BRIDGE-BAD-REPLY, onProgress 없음, sink.abort', async () => {
    const t = await ready()
    const seen: unknown[] = []
    t.bridge.onProgress((x) => seen.push(x))
    const p = t.bridge.send('revisit.push', PUSH_PAYLOAD)
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 0, total: 1 })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(seen).toEqual([])
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })

  it('AC-9715.3 도우미가 리비짓 오류 번호를 주면 그 번호로 거절한다(revisit.push는 sink.abort도)', async () => {
    const t = await ready()
    const p1 = t.bridge.call('revisit.ping', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'error', code: 'E-REVISIT-KEY' })
    expect(await rejectCode(p1)).toBe('E-REVISIT-KEY')
    const p2 = t.bridge.send('revisit.push', PUSH_PAYLOAD)
    t.port.reply({ v: 1, id: 'req-3', type: 'error', code: 'E-REVISIT-NOKEY' })
    expect(await rejectCode(p2)).toBe('E-REVISIT-NOKEY')
    expect(t.calls).toEqual([['abort', 'req-3', 'E-REVISIT-NOKEY']])
  })

  it('AC-9715.3 send 타입: revisit.push는 보내기 명령이고 결과는 {id, count}다(타입 검사 — tsc)', () => {
    expectTypeOf<'revisit.push'>().toExtend<Parameters<ReturnType<typeof connectBridge>['send']>[0]>()
    expectTypeOf<SendResult<'revisit.push'>>().toEqualTypeOf<{ id: string; count: number }>()
  })
})

// ── 바로 잇기(spec helper-direct REQ-10804·REQ-10806): 확장이 없으면 도우미 창구 웹소켓 ──────────────────

// 가짜 웹소켓: 전역 WebSocket 자리에 넣는다(vi.stubGlobal). 웹이 보낸 글을 모으고, 시험이 도우미 창구의 열림·답·끊김을 흉내 낸다
class FakeSocket {
  static made: FakeSocket[] = []
  readonly url: unknown
  readonly extra: unknown[]
  sent: string[] = []
  closed = false
  private isOpen = false
  onopen: ((event: unknown) => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: unknown) => void) | null = null

  constructor(url: unknown, ...extra: unknown[]) {
    this.url = url
    this.extra = extra
    FakeSocket.made.push(this)
  }
  // 진짜 웹소켓처럼 열리기 전 send는 던진다(InvalidStateError)
  send(text: unknown) {
    if (!this.isOpen) throw new Error('InvalidStateError: Still in CONNECTING state.')
    this.sent.push(text as string)
  }
  close() {
    this.closed = true
  }
  /** 창구가 받아 주었다 */
  open() {
    this.isOpen = true
    this.onopen?.({})
  }
  /** 열리기 전 실패(도우미 없음·꺼짐·크롬 거절): 진짜 웹소켓은 error 다음 close */
  fail() {
    this.onerror?.({})
    this.onclose?.({ code: 1006 })
  }
  /** 도우미가 글 메시지 하나를 보냈다 */
  reply(m: unknown) {
    this.onmessage?.({ data: typeof m === 'string' ? m : JSON.stringify(m) })
  }
  /** 열린 뒤 끊겼다 */
  drop() {
    this.isOpen = false
    this.onclose?.({ code: 1006 })
  }
  sentJson(): Record<string, unknown>[] {
    return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>)
  }
  last() {
    const all = this.sentJson()
    return all[all.length - 1]
  }
}

const DIRECT_HELLO = { helperVersion: LATEST_HELPER, protocol: 1, link: 'direct' }

function setupDirect(opts: { direct?: 'granted' | 'prompt' | 'denied' | 'unknown'; allowPrompt?: boolean; runtime?: ChromeRuntimeLike } = {}) {
  FakeSocket.made = []
  vi.stubGlobal('WebSocket', FakeSocket)
  const { sink, calls } = fakeSink()
  let n = 0
  const bridge = connectBridge({ runtime: opts.runtime, sink, newId: () => `req-${++n}`, direct: opts.direct, allowPrompt: opts.allowPrompt })
  const states: BridgeState[] = []
  bridge.onState((s) => states.push(s))
  return { bridge, sink, calls, states, socket: () => FakeSocket.made[FakeSocket.made.length - 1] }
}

async function readyDirect(opts: { direct?: 'granted' | 'prompt' | 'unknown'; allowPrompt?: boolean } = { direct: 'granted' }) {
  const t = setupDirect(opts)
  const hello = t.bridge.hello()
  t.socket().open()
  t.socket().reply({ v: 1, id: 'req-1', type: 'result', data: DIRECT_HELLO })
  await hello
  return t
}

describe('REQ-10804 웹 통로가 두 길 중 하나를 고른다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('AC-10804.1: chrome.runtime이 있으면 지금처럼 확장 길(EXTENSION_ID)로 잇고 웹소켓은 열지 않는다(허용됨·묻기 허용이어도)', async () => {
    const fake = fakeRuntime()
    const t = setupDirect({ runtime: fake.runtime, direct: 'granted', allowPrompt: true })
    expect(fake.ids).toEqual([EXTENSION_ID])
    expect(FakeSocket.made).toEqual([])
    expect(t.bridge.state()).toBe('connecting')
    const hello = t.bridge.hello()
    fake.ports[0].reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
    await expect(hello).resolves.toEqual({ state: 'ready', helperVersion: LATEST_HELPER, extensionVersion: '0.1.0', helperUpdateAvailable: false })
    expect(FakeSocket.made).toEqual([])
  })

  it('AC-10804.1: chrome.runtime이 있는데 확장이 곧바로 끊겨도(lastError) 바로 잇기로 넘어가지 않고 no-extension이다', async () => {
    const fake = fakeRuntime()
    const t = setupDirect({ runtime: fake.runtime, direct: 'granted' })
    const hello = t.bridge.hello()
    fake.drop(fake.ports[0], 'Could not establish connection. Receiving end does not exist.')
    await expect(hello).resolves.toEqual({ state: 'no-extension', helperUpdateAvailable: false })
    expect(FakeSocket.made).toEqual([])
  })

  it('AC-10804.2: 확장이 없고 허용됨이면 HELPER_URL(ws://127.0.0.1:47613)로 웹소켓 하나만 열고(다른 인자 없음) 상태는 connecting', () => {
    const t = setupDirect({ direct: 'granted' })
    expect(FakeSocket.made).toHaveLength(1)
    expect(t.socket().url).toBe('ws://127.0.0.1:47613')
    expect(t.socket().extra).toEqual([])
    expect(t.bridge.state()).toBe('connecting')
  })

  it('AC-10804.2: 열리기 전에 부른 hello는 열린 뒤 봉투 {v, id, cmd, args} JSON 글 하나로 보낸다', async () => {
    const t = setupDirect({ direct: 'granted' })
    const hello = t.bridge.hello()
    expect(t.socket().sent).toEqual([])
    t.socket().open()
    expect(t.socket().sent).toEqual([JSON.stringify({ v: 1, id: 'req-1', cmd: 'hello', args: {} })])
    t.socket().reply({ v: 1, id: 'req-1', type: 'result', data: DIRECT_HELLO })
    await expect(hello).resolves.toEqual({ state: 'ready', helperVersion: LATEST_HELPER, link: 'direct', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('ready')
    expect(t.states).toEqual(['ready'])
  })

  it('AC-10804.2: 크롬이 허용 이름을 모르면(unknown, 옛 크롬) 연다', async () => {
    const t = await readyDirect({ direct: 'unknown' })
    expect(FakeSocket.made).toHaveLength(1)
    expect(t.bridge.state()).toBe('ready')
  })

  it('AC-10804.2: 환자 자료 조각은 확장 길과 같이 순서를 보고 sink로 넘기고 부른 쪽에는 {id, count}만 준다', async () => {
    const t = await readyDirect()
    const p = t.bridge.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    expect(t.socket().last()).toEqual({ v: 1, id: 'req-2', cmd: 'claim.month', args: { from: '2026-10-01', to: '2026-10-31' } })
    t.socket().reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: PATIENT_JSON_PART1 })
    t.socket().reply({ v: 1, id: 'req-2', type: 'chunk', seq: 1, data: PATIENT_JSON_PART2 })
    t.socket().reply({ v: 1, id: 'req-2', type: 'end', count: 2, bytes: 120, sha256: SHA })
    const result = await p
    expect(result).toEqual({ id: 'req-2', count: 2 })
    expect(JSON.stringify(result)).not.toContain('가상환자01')
    expect(t.calls).toEqual([
      ['chunk', 'req-2', 0, PATIENT_JSON_PART1],
      ['chunk', 'req-2', 1, PATIENT_JSON_PART2],
      ['end', 'req-2', 2, 120, SHA],
    ])
  })

  it('AC-10804.2: 조각 순서가 틀리면 E-BRIDGE-BAD-REPLY이고 sink.abort(확장 길과 같다)', async () => {
    const t = await readyDirect()
    const p = t.bridge.stream('sam.latest', {})
    t.socket().reply({ v: 1, id: 'req-2', type: 'chunk', seq: 1, data: PATIENT_JSON_PART1 })
    expect(await rejectCode(p)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-BAD-REPLY']])
  })

  it('AC-10804.2: 숫자 명령 답 모양 검사·도우미 오류 번호·bit.input 진행 숫자가 확장 길과 같다', async () => {
    const t = await readyDirect()
    const register = t.bridge.call('bit.register', {})
    t.socket().reply({ v: 1, id: 'req-2', type: 'result', data: { registered: true } })
    await expect(register).resolves.toEqual({ registered: true })
    const bad = t.bridge.call('bit.register', {})
    t.socket().reply({ v: 1, id: 'req-3', type: 'result', data: { registered: true, extra: 1 } })
    expect(await rejectCode(bad)).toBe('E-BRIDGE-BAD-REPLY')
    const failed = t.bridge.call('bit.check', {})
    t.socket().reply({ v: 1, id: 'req-4', type: 'error', code: 'E-BIT-NOT-FOUND' })
    expect(await rejectCode(failed)).toBe('E-BIT-NOT-FOUND')
    const seen: unknown[] = []
    t.bridge.onProgress((x) => seen.push(x))
    const input = t.bridge.send('bit.input', '{"items":[]}')
    expect(t.socket().last()).toEqual({ v: 1, id: 'req-5', cmd: 'bit.input', args: { payload: '{"items":[]}' } })
    t.socket().reply({ v: 1, id: 'req-5', type: 'progress', done: 1, total: 2 })
    t.socket().reply({ v: 1, id: 'req-5', type: 'end', count: 0, bytes: 0, sha256: SHA })
    await expect(input).resolves.toEqual({ id: 'req-5', count: 0 })
    expect(seen).toEqual([{ id: 'req-5', done: 1, total: 2 }])
  })

  it('AC-10804.2: JSON이 아닌 글·글이 아닌 메시지는 버리고 연결은 그대로다', async () => {
    const t = await readyDirect()
    const p = t.bridge.call('bit.register', {})
    t.socket().reply('{not json')
    t.socket().onmessage?.({ data: new Uint8Array([1, 2, 3]) })
    t.socket().reply({ v: 1, id: 'req-2', type: 'result', data: { registered: false } })
    await expect(p).resolves.toEqual({ registered: false })
    expect(t.bridge.state()).toBe('ready')
  })

  it('AC-10804.2·AC-10806.2: 바로 잇기에 확장 모양(네 칸) hello가 오면 E-BRIDGE-BAD-REPLY로 거절한다', async () => {
    const t = setupDirect({ direct: 'granted' })
    const hello = t.bridge.hello()
    t.socket().open()
    t.socket().reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
    expect(await rejectCode(hello)).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.bridge.state()).toBe('connecting')
  })

  it('AC-10804.3: 웹소켓이 열리지 않으면(도우미 없음·꺼짐) no-helper, 기다리던 hello도 no-helper로 끝나고 다시 열지 않는다', async () => {
    const t = setupDirect({ direct: 'granted' })
    const hello = t.bridge.hello()
    t.socket().fail()
    await expect(hello).resolves.toEqual({ state: 'no-helper', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('no-helper')
    expect(t.states).toEqual(['no-helper'])
    await expect(t.bridge.hello()).resolves.toEqual({ state: 'no-helper', helperUpdateAvailable: false })
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-HELPER-MISSING')
    expect(FakeSocket.made).toHaveLength(1)
    expect(() => t.bridge.close()).not.toThrow()
  })

  it('AC-10804.3: new WebSocket이 던져도 no-helper이고 던지지 않는다', () => {
    FakeSocket.made = []
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor() {
          throw new Error('SecurityError')
        }
      },
    )
    const bridge = connectBridge({ runtime: undefined, sink: fakeSink().sink, direct: 'granted' })
    expect(bridge.state()).toBe('no-helper')
  })

  it('AC-10804.4: 열려 있던 연결이 끊기면 기다리던 요청마다 E-HELPER-MISSING(조각 요청은 sink.abort), 상태는 disconnected', async () => {
    const t = await readyDirect()
    const small = t.bridge.call('bit.check', {})
    const big = t.bridge.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    const save = t.bridge.send('store.save', '{}')
    t.socket().reply({ v: 1, id: 'req-3', type: 'chunk', seq: 0, data: PATIENT_JSON_PART1 })
    t.socket().drop()
    expect(await rejectCode(small)).toBe('E-HELPER-MISSING')
    expect(await rejectCode(big)).toBe('E-HELPER-MISSING')
    expect(await rejectCode(save)).toBe('E-HELPER-MISSING')
    expect(t.calls).toEqual([
      ['chunk', 'req-3', 0, PATIENT_JSON_PART1],
      ['abort', 'req-3', 'E-HELPER-MISSING'],
    ])
    expect(t.bridge.state()).toBe('disconnected')
    // 끊긴 뒤의 요청은 보내지 않는다(확장 길과 같다)
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-BRIDGE-DISCONNECTED')
    expect(await rejectCode(t.bridge.hello())).toBe('E-BRIDGE-DISCONNECTED')
  })

  it('AC-10804.4: 오류(error) 다음 닫힘(close)이 와도 한 번만 끝낸다', async () => {
    const t = await readyDirect()
    const small = t.bridge.call('bit.check', {})
    t.socket().fail()
    expect(await rejectCode(small)).toBe('E-HELPER-MISSING')
    expect(t.states).toEqual(['ready', 'disconnected'])
  })

  it('AC-10804.4·AC-16101.3: 창구가 다시 붙기 차례를 다 쓰도록 E-BRIDGE-BUSY(id 빈 글자)를 주고 닫으면 busy이고 hello도 busy로 끝난다(확장 길과 같다)', async () => {
    vi.useFakeTimers()
    const t = setupDirect({ direct: 'granted' })
    const hello = t.bridge.hello()
    for (let i = 0; i <= BUSY_RETRY_MS.length; i++) {
      t.socket().open()
      t.socket().reply({ v: 1, id: '', type: 'error', code: 'E-BRIDGE-BUSY' })
      t.socket().drop()
      if (i < BUSY_RETRY_MS.length) await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS[i])
    }
    vi.useRealTimers()
    expect(FakeSocket.made).toHaveLength(BUSY_RETRY_MS.length + 1)
    await expect(hello).resolves.toEqual({ state: 'busy', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('busy')
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-BRIDGE-BUSY')
    await expect(t.bridge.hello()).resolves.toEqual({ state: 'busy', helperUpdateAvailable: false })
  })

  it('AC-10804.4: close()는 웹소켓을 닫고 기다리던 요청을 E-BRIDGE-DISCONNECTED로 끝낸다(확장 길 close와 같다)', async () => {
    const t = await readyDirect()
    const big = t.bridge.stream('claim.memos', { from: '2026-10-01', to: '2026-10-31' })
    t.bridge.close()
    expect(t.socket().closed).toBe(true)
    expect(await rejectCode(big)).toBe('E-BRIDGE-DISCONNECTED')
    expect(t.calls).toEqual([['abort', 'req-2', 'E-BRIDGE-DISCONNECTED']])
    expect(t.bridge.state()).toBe('disconnected')
    // 닫은 뒤 늦게 온 닫힘·답은 버린다
    t.socket().drop()
    expect(t.states).toEqual(['ready', 'disconnected'])
  })

  it('AC-10804.4: 열리기 전에 close()해도 던지지 않고 기다리던 hello는 E-BRIDGE-DISCONNECTED, 늦게 열려도 아무것도 보내지 않는다', async () => {
    const t = setupDirect({ direct: 'granted' })
    const hello = t.bridge.hello()
    t.bridge.close()
    expect(t.socket().closed).toBe(true)
    expect(await rejectCode(hello)).toBe('E-BRIDGE-DISCONNECTED')
    t.socket().open()
    expect(t.socket().sent).toEqual([])
    expect(t.bridge.state()).toBe('disconnected')
  })

  it('AC-10804.5: 뒤에서 도는 화면(allowPrompt 없음)은 허용 상태가 prompt면 웹소켓을 열지 않고 no-helper', async () => {
    const t = setupDirect({ direct: 'prompt' })
    expect(FakeSocket.made).toEqual([])
    expect(t.bridge.state()).toBe('no-helper')
    await expect(t.bridge.hello()).resolves.toEqual({ state: 'no-helper', helperUpdateAvailable: false })
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-HELPER-MISSING')
    expect(() => t.bridge.close()).not.toThrow()
  })

  it.each([undefined, true])('AC-10804.5·AC-10804.6: 허용 상태가 denied면 (allowPrompt %s) 웹소켓을 열지 않고 not-allowed', async (allowPrompt) => {
    const t = setupDirect({ direct: 'denied', allowPrompt })
    expect(FakeSocket.made).toEqual([])
    expect(t.bridge.state()).toBe('not-allowed')
    await expect(t.bridge.hello()).resolves.toEqual({ state: 'not-allowed', helperUpdateAvailable: false })
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-HELPER-MISSING')
  })

  it('AC-10804.5: 바로 잇기 옵션을 넘기지 않은 화면(아직 잇지 않은 곳)은 웹소켓을 열지 않는다(지금처럼 no-extension)', async () => {
    const t = setupDirect({})
    expect(FakeSocket.made).toEqual([])
    expect(t.bridge.state()).toBe('no-extension')
    await expect(t.bridge.hello()).resolves.toEqual({ state: 'no-extension', helperUpdateAvailable: false })
  })

  it('AC-10804.6: 연결 화면(allowPrompt)은 prompt여도 웹소켓을 열고, 열리기 전까지 asking → 열리면 connecting → hello 뒤 ready', async () => {
    const t = setupDirect({ direct: 'prompt', allowPrompt: true })
    expect(FakeSocket.made).toHaveLength(1)
    expect(t.socket().url).toBe('ws://127.0.0.1:47613')
    expect(t.bridge.state()).toBe('asking')
    // 묻는 동안 명령은 보내지 않는다(연결 중과 같다)
    expect(await rejectCode(t.bridge.call('bit.check', {}))).toBe('E-BRIDGE-REJECTED')
    const hello = t.bridge.hello()
    t.socket().open()
    expect(t.bridge.state()).toBe('connecting')
    t.socket().reply({ v: 1, id: 'req-1', type: 'result', data: DIRECT_HELLO })
    expect((await hello).state).toBe('ready')
    expect(t.states).toEqual(['connecting', 'ready'])
  })

  it('AC-10804.6: 묻는 중에 크롬이 막으면(열리지 않음) no-helper', async () => {
    const t = setupDirect({ direct: 'prompt', allowPrompt: true })
    const hello = t.bridge.hello()
    t.socket().fail()
    await expect(hello).resolves.toEqual({ state: 'no-helper', helperUpdateAvailable: false })
    expect(t.states).toEqual(['no-helper'])
  })
})

// spec kakao-alimtalk TASK-6(design.md 3-5): 카톡알림은 새 명령 없이 contact.targets {kind:'kakao', ask}로 오간다. 확장 길·바로 잇기 모두 같다
describe('AC-11315.1 카톡알림 ask는 두 길 모두 contact.targets 봉투 그대로 간다', () => {
  const SEND: ArgsOf<'contact.targets'> = {
    kind: 'kakao',
    from: '2026-12-12',
    to: '2026-12-12',
    ask: { do: 'send', id: '11111111-2222-4333-8444-555555555555', text: '{환자명}님, 가상의원 예약은 내일 10:00예요.', name: '가상환자01' },
  }
  const ANSWER = '{"v":1,"kind":"kakao","do":"send","sent":true,"arrived":false,"type":"SMS","code":null}'

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('AC-11315.1 확장 길: ask를 풀거나 고치지 않고 args에 그대로 넣고, 답 조각은 sink로만 간다', async () => {
    const t = await ready()
    const p = t.bridge.stream('contact.targets', SEND)
    expect(t.port.last()).toEqual({ v: 1, id: 'req-2', cmd: 'contact.targets', args: SEND })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: ANSWER })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: ANSWER.length, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 1 })
    expect(t.calls).toEqual([
      ['chunk', 'req-2', 0, ANSWER],
      ['end', 'req-2', 1, ANSWER.length, SHA],
    ])
  })

  it('AC-11315.1 바로 잇기: 같은 봉투가 JSON 글 하나로 가고 답도 같다', async () => {
    const t = await readyDirect()
    const p = t.bridge.stream('contact.targets', SEND)
    expect(t.socket().last()).toEqual({ v: 1, id: 'req-2', cmd: 'contact.targets', args: SEND })
    t.socket().reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: ANSWER })
    t.socket().reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: ANSWER.length, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 1 })
  })

  // 시험 문자는 길게 약 80초(POST 30초 + 도착 보기 20초 + 마지막 보기 30초) 걸린다. 통로에는 요청마다의 시간 한도가 없다
  it.each(['확장 길', '바로 잇기'])('AC-11315.1 %s: 답이 2분 뒤에 와도 통로가 먼저 끊지 않는다', async (way) => {
    const t = way === '확장 길' ? await ready() : await readyDirect()
    const link = 'port' in t ? t.port : t.socket()
    vi.useFakeTimers()
    let settled = false
    const p = t.bridge.stream('contact.targets', SEND).finally(() => {
      settled = true
    })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(settled).toBe(false)
    expect(t.bridge.state()).toBe('ready')
    link.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: ANSWER })
    link.reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: ANSWER.length, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 1 })
  })
})

describe('REQ-10806 바로 잇기 판 확인', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('AC-10806.1: 바로 잇기 hello는 확장 판을 보지 않고 도우미 판만 본다: 최신이면 ready + link direct, 확장 판 칸 없음', async () => {
    const t = await readyDirect()
    const again = t.bridge.hello()
    t.socket().reply({ v: 1, id: 'req-2', type: 'result', data: DIRECT_HELLO })
    const h = await again
    expect(h).toEqual({ state: 'ready', helperVersion: LATEST_HELPER, link: 'direct', helperUpdateAvailable: false })
    expect('extensionVersion' in h).toBe(false)
  })

  it('AC-10806.1: 바로 잇기 hello의 도우미가 최소보다 낮으면 update-helper, 최신보다 낮으면 ready + 새 도우미 알림', async () => {
    const low = setupDirect({ direct: 'granted' })
    const h1 = low.bridge.hello()
    low.socket().open()
    low.socket().reply({ v: 1, id: 'req-1', type: 'result', data: { ...DIRECT_HELLO, helperVersion: '0.0.9' } })
    expect(await h1).toEqual({ state: 'update-helper', helperVersion: '0.0.9', link: 'direct', helperUpdateAvailable: false })
    expect(low.bridge.state()).toBe('update-helper')

    const older = setupDirect({ direct: 'granted' })
    const h2 = older.bridge.hello()
    older.socket().open()
    older.socket().reply({ v: 1, id: 'req-1', type: 'result', data: { ...DIRECT_HELLO, helperVersion: '0.6.0' } })
    expect(await h2).toEqual({ state: 'ready', helperVersion: '0.6.0', link: 'direct', helperUpdateAvailable: true })
  })

  it('AC-10806.1: 바로 잇기 hello의 protocol이 다르면 update-helper(확장이 없으니 update-extension은 나오지 않는다)', async () => {
    const t = setupDirect({ direct: 'granted' })
    const hello = t.bridge.hello()
    t.socket().open()
    t.socket().reply({ v: 1, id: 'req-1', type: 'result', data: { ...DIRECT_HELLO, protocol: 2 } })
    expect((await hello).state).toBe('update-helper')
  })

  it('AC-10806.2: 확장 길에 바로 잇기 모양(세 칸) hello가 오면 E-BRIDGE-BAD-REPLY로 거절한다', async () => {
    const t = setup()
    const hello = t.bridge.hello()
    t.port.reply({ v: 1, id: 'req-1', type: 'result', data: DIRECT_HELLO })
    expect(await rejectCode(hello)).toBe('E-BRIDGE-BAD-REPLY')
  })
})
