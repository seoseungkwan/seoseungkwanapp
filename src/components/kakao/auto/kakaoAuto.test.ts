import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBitLane } from '@/components/claim/bitLane'
import type { KakaoClaim } from '@/lib/storage/kakao'
import type { BridgeState } from '@/types/bridge'
import type { KakaoAsk, KakaoMsg, KakaoSettings } from '@/types/kakao'
import {
  LOCK,
  OFF_MS,
  PROBE_MS,
  PUSH_MS,
  REST_MS,
  SEND_MAX_MS,
  SETTLE_MS,
  START_MS,
  TICK_MS,
  TURN_MS,
  startKakaoAuto,
  type KakaoAutoDeps,
  type KakaoAutoLane,
  type KakaoAutoLocks,
} from './autoLoop'

// 저절로 보내기 차례(spec kakao-alimtalk REQ-11311 · REQ-11312 · AC-11326.2, design.md 3-4, TASK-15 · TASK-28).
// 가짜 시계 · 가짜 저장 층 · 가짜 도우미에 진짜 통로 차례(bitLane)를 잇는다. 이름 · 차트번호 · 꼬리표 · 병원은 모두 지어낸 것이다.
// 부품(KakaoAuto)이 진짜 것에 잇는 것은 AutoMount.test.tsx가 본다

const PC = '00112233445566aa'
const OTHER = 'ffffffffffffffff'
const NOW = new Date('2026-12-14T20:00:30+09:00')
const CLINIC = { name: '가나정형외과의원', tel: '0510000000' }
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'me',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: PC,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  liveDay: null,
  channelId: null,
  channelName: null,
}
const BODY = '{환자명}님, {병원명}입니다. {예약일시} {진료항목} {병원전화}'
const idOf = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const row = (n: number, over: Partial<KakaoMsg> = {}): KakaoClaim => ({
  body: BODY,
  solapiId: null,
  talk: null,
  msg: {
    id: idOf(n),
    person: `c:10${n}`,
    chart: `10${n}`,
    name: '김하늘',
    day: '2026-12-15',
    stage: 'pre',
    start: 600,
    kinds: '도수',
    template: 'pre',
    dueAt: '2026-12-14T11:00:00+00:00',
    state: 'going',
    why: null,
    type: null,
    code: null,
    doneAt: null,
    apptId: null,
    ...over,
  },
})
const SENT = { do: 'send', sent: true, arrived: true, type: 'SMS', code: null } as const
/** 솔라피 문구와 이은 문구의 줄(지어낸 번호) */
const talkRow = (n: number): KakaoClaim => ({ ...row(n), solapiId: 'KA01TP_fake', talk: { channelId: 'KA01PF_fake', vars: { 이름: '환자명', 전화: '병원전화' }, title: null, sub: null } })
const TALKED = { do: 'talk', sent: true, arrived: true, type: 'ATA', code: null } as const

/** 나란히 도는 탭이 같이 보는 브라우저 잠금 */
function fakeLocks(): KakaoAutoLocks {
  const held = new Set<string>()
  return {
    async request(name, _options, callback) {
      if (held.has(name)) return callback(null)
      held.add(name)
      try {
        return await callback({})
      } finally {
        held.delete(name)
      }
    },
  }
}

type Setup = {
  settings?: Partial<KakaoSettings> | null
  rows?: KakaoClaim[]
  tag?: string | null
  state?: BridgeState
  version?: string
  over?: Partial<KakaoAutoDeps>
}
/** 가짜 서버 · 도우미 하나. log에 한 일이 차례대로 쌓인다 */
function fake({ settings = {}, rows = [], tag = PC, state = 'ready', version = '0.21.0', over = {} }: Setup = {}) {
  const server = { settings: settings === null ? null : { ...SETTINGS, ...settings }, rows: [...rows] }
  const helper = { tag, state, version }
  const log: string[] = []
  const send = vi.fn(async (ask: Extract<KakaoAsk, { do: 'send' | 'talk' }>): Promise<unknown> => ({ ok: true, reply: ask.do === 'talk' ? TALKED : SENT }))
  const lane: KakaoAutoLane = {
    hello: vi.fn(async () => ({ state: helper.state, helperVersion: helper.version, helperUpdateAvailable: false })),
    ask: vi.fn(async (ask: KakaoAsk) => {
      const out = ask.do === 'send' || ask.do === 'talk'
      log.push(out ? `${ask.do} ${ask.id.at(-1)}` : ask.do)
      if (out) return send(ask)
      return { ok: true, reply: { do: 'status', linked: helper.tag !== null, pcTag: helper.tag, sender: '051-***-0000', test: '010-****-0000', sentToday: 0 } }
    }) as unknown as KakaoAutoLane['ask'],
    close: vi.fn(() => void log.push('close')),
  }
  const bit = createBitLane()
  const base = {
    viewing: vi.fn(() => false),
    canConnect: vi.fn(() => true),
    tick: vi.fn(async (pc: string | null) => (void log.push(`tick ${pc === null ? '-' : 'pc'}`), server.settings)),
    hasDue: vi.fn(async () => server.rows.length > 0),
    hasTalk: vi.fn(async () => server.rows.some(({ talk }) => talk !== null)),
    clinic: vi.fn(async () => CLINIC),
    claim: vi.fn(async () => {
      const taken = server.rows.shift() ?? null
      log.push(taken === null ? 'claim -' : `claim ${taken.msg.id.at(-1)}`)
      return taken
    }),
    report: vi.fn(async (id: string) => (void log.push(`report ${id.at(-1)}`), true)),
    open: vi.fn(() => (void log.push('open'), lane)),
    lane: bit,
    locks: fakeLocks() as KakaoAutoLocks | null,
    now: () => Date.now(),
  }
  const deps = { ...base, ...over } as typeof base
  return { deps, server, helper, log, lane, bit, send }
}

const stops: (() => void)[] = []
const start = (deps: KakaoAutoDeps) => {
  const stop = startKakaoAuto(deps)
  stops.push(stop)
  return stop
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** 손으로 끝내는 약속 */
function hand<T>() {
  let finish: (value: T) => void = () => {}
  const promise = new Promise<T>((resolve) => (finish = resolve))
  return { promise, finish: (value: T) => finish(value) }
}

beforeEach(() => void vi.useFakeTimers({ now: NOW }))
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
})

describe('AC-11311.1 기록만 · 안 켠 의원', () => {
  it('AC-11311.1: 20초 뒤 처음, 그 뒤 5분마다 kakao_tick만 부르고 통로 · 보낼 줄 · 병원 정보는 건드리지 않는다', async () => {
    const { deps } = fake({ settings: { mode: 'rec' }, rows: [row(1)] })
    const enter = vi.spyOn(deps.lane, 'enterBackground')
    const want = vi.spyOn(deps.lane, 'wantBackground')
    start(deps)
    await pass(START_MS - 1)
    expect(deps.tick).not.toHaveBeenCalled()
    await pass(1)
    expect(deps.tick.mock.calls).toEqual([[null]])
    await pass(TICK_MS - TURN_MS)
    expect(deps.tick).toHaveBeenCalledTimes(1)
    await pass(TURN_MS)
    expect(deps.tick).toHaveBeenCalledTimes(2)
    await pass(60 * 60_000)
    expect(deps.tick).toHaveBeenCalledTimes(14)
    for (const none of [deps.open, deps.hasDue, deps.clinic, deps.claim, deps.report, enter, want]) expect(none).not.toHaveBeenCalled()
  })

  it.each([
    ['설정 줄이 없는 의원', null],
    ['꺼 둔 의원', { enabled: false }],
  ])('AC-11311.1: %s은 30분에 한 번 설정만 읽고 다른 일을 하지 않는다', async (_, settings) => {
    const { deps } = fake({ settings, rows: [row(1)] })
    start(deps)
    await pass(START_MS + OFF_MS - TURN_MS)
    expect(deps.tick).toHaveBeenCalledTimes(1)
    await pass(TURN_MS)
    expect(deps.tick).toHaveBeenCalledTimes(2)
    await pass(OFF_MS * 2)
    expect(deps.tick).toHaveBeenCalledTimes(4)
    for (const none of [deps.canConnect, deps.open, deps.hasDue, deps.clinic, deps.claim]) expect(none).not.toHaveBeenCalled()
  })

  it('AC-11311.1: 비트 PC가 아니어도(도우미에 못 닿음) 시각이 된 줄 처리는 부른다 — 보내기만 안 한다', async () => {
    const { deps } = fake({ rows: [row(1)], over: { canConnect: () => false } })
    start(deps)
    await pass(START_MS + TICK_MS)
    expect(deps.tick.mock.calls).toEqual([[null], [null]])
    expect(deps.open).not.toHaveBeenCalled()
    expect(deps.hasDue).not.toHaveBeenCalled()
  })
})

describe('AC-11311.3 늦은 줄 · 하루 10건', () => {
  it('AC-11311.3: 차지가 아무 줄도 주지 않으면(늦음 · 10건 다 씀은 DB가 정함) 아무것도 보내지 않고 5분 쉰다', async () => {
    const { deps, log } = fake({ over: { hasDue: async () => true } })
    start(deps)
    await pass(START_MS)
    expect(log).toEqual(['tick -', 'open', 'status', 'claim -', 'close', 'tick pc'])
    await pass(TICK_MS - TURN_MS)
    expect(deps.claim).toHaveBeenCalledTimes(1)
    await pass(TURN_MS)
    expect(deps.claim).toHaveBeenCalledTimes(2)
  })

  it('AC-11311.3: 하루 한도로 멈춘 날에는 통로를 열지 않고, 이어서 보내기를 누르면 다시 보낸다', async () => {
    const { deps, server, send } = fake({ settings: { pausedDay: '2026-12-14' }, rows: [row(1)] })
    start(deps)
    await pass(START_MS + TICK_MS)
    expect(deps.open).not.toHaveBeenCalled()
    server.settings = { ...SETTINGS, resumedDay: '2026-12-14' }
    await pass(TICK_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11312.1 보내는 PC만', () => {
  it('AC-11312.1: 이 PC 꼬리표가 서버와 다르면 차지하지 않고 10분 동안 다시 묻지 않는다', async () => {
    const { deps, log } = fake({ rows: [row(1)], tag: OTHER })
    start(deps)
    await pass(START_MS)
    expect(log).toEqual(['tick -', 'open', 'status', 'close'])
    await pass(PROBE_MS - TURN_MS)
    expect(deps.open).toHaveBeenCalledTimes(1)
    await pass(TURN_MS)
    expect(deps.open).toHaveBeenCalledTimes(2)
    expect(deps.claim).not.toHaveBeenCalled()
    expect(deps.tick.mock.calls.every(([pc]) => pc === null)).toBe(true)
  })

  it('AC-11312.1: 서버의 보내는 PC가 이 PC로 바뀌면 10분을 기다리지 않고 다시 물어 보낸다', async () => {
    const { deps, server, send } = fake({ settings: { pcTag: OTHER }, rows: [row(1)] })
    start(deps)
    await pass(START_MS)
    expect(deps.open).toHaveBeenCalledTimes(1)
    server.settings = { ...SETTINGS }
    await pass(TICK_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['보내는 PC가 아직 없음', { pcTag: null }],
    ['기록만', { mode: 'rec' }],
  ] as const)('AC-11312.1: %s이면 도우미에 묻지도 않는다', async (_, settings) => {
    const { deps } = fake({ settings, rows: [row(1)] })
    start(deps)
    await pass(START_MS + TICK_MS)
    expect(deps.open).not.toHaveBeenCalled()
  })

  it.each([
    ['0.21.0보다 낮은 도우미', { version: '0.20.1' }],
    ['도우미 없음', { state: 'no-helper' }],
  ] as const)('AC-11312.1: %s면 kakao를 묻지 않는다(옛 도우미가 모르는 명령을 받지 않게)', async (_, setup) => {
    const { deps, lane } = fake({ rows: [row(1)], ...setup })
    start(deps)
    await pass(START_MS)
    expect(lane.hello).toHaveBeenCalledTimes(1)
    expect(lane.ask).not.toHaveBeenCalled()
    expect(lane.close).toHaveBeenCalledTimes(1)
    expect(deps.claim).not.toHaveBeenCalled()
  })

  it('AC-11312.1: 보내는 PC면 소식(kakao_tick에 꼬리표)을 바로 알리고, 보낼 줄이 없으면 10분 동안 통로를 열지 않는다', async () => {
    const { deps, log } = fake()
    start(deps)
    await pass(START_MS)
    expect(log).toEqual(['tick -', 'open', 'status', 'close', 'tick pc'])
    await pass(PROBE_MS - TURN_MS)
    expect(deps.open).toHaveBeenCalledTimes(1)
    expect(deps.tick.mock.calls.slice(1).every(([pc]) => pc === PC)).toBe(true)
    await pass(TURN_MS)
    expect(deps.open).toHaveBeenCalledTimes(2)
  })
})

describe('AC-11312.2 같은 줄은 한 번만', () => {
  it('AC-11312.2: 두 탭이 함께 돌아도 한 탭만 통로를 열고 줄마다 한 번만 보낸다', async () => {
    const locks = fakeLocks()
    const first = fake({ rows: [row(1), row(2)], over: { locks } })
    const second = fake({ over: { locks, hasDue: async () => true, claim: first.deps.claim } })
    const slow = hand<unknown>()
    first.send.mockImplementationOnce(() => slow.promise)
    start(first.deps)
    start(second.deps)
    await pass(START_MS + TURN_MS)
    expect(second.deps.open).not.toHaveBeenCalled()
    slow.finish({ ok: true, reply: SENT })
    await pass(0)
    expect(first.send.mock.calls.map(([ask]) => ask.id)).toEqual([idOf(1), idOf(2)])
    expect(second.send).not.toHaveBeenCalled()
  })

  it('AC-11312.2: 잠금 이름은 ssk-kakao고 바쁘면 기다리지 않고 건너뛴다', async () => {
    const request = vi.fn<KakaoAutoLocks['request']>(async (_name, _options, callback) => callback(null))
    const { deps } = fake({ rows: [row(1)], over: { locks: { request } } })
    start(deps)
    await pass(START_MS)
    expect(request).toHaveBeenCalledWith(LOCK, { ifAvailable: true }, expect.any(Function))
    expect(LOCK).toBe('ssk-kakao')
    expect(deps.open).not.toHaveBeenCalled()
  })

  it('AC-11312.2: 통로 오류로 답을 못 받으면 결과를 적지 않고(10분 뒤 DB가 확인 못 함) 그 줄을 다시 보내지 않으며 3분 쉰 뒤 다음 줄로 간다', async () => {
    const { deps, log, send } = fake({ rows: [row(1), row(2)] })
    send.mockResolvedValueOnce({ ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    start(deps)
    await pass(START_MS)
    expect(log).toEqual(['tick -', 'open', 'status', 'claim 1', 'send 1', 'close', 'tick pc'])
    expect(deps.report).not.toHaveBeenCalled()
    await pass(REST_MS - TURN_MS)
    expect(deps.open).toHaveBeenCalledTimes(1)
    await pass(TURN_MS)
    expect(send.mock.calls.map(([ask]) => ask.id)).toEqual([idOf(1), idOf(2)])
    expect(deps.report).toHaveBeenCalledExactlyOnceWith(idOf(2), PC, { sent: true, arrived: true, type: 'SMS', code: null })
  })

  it('AC-11312.2: 보내는 중 끊김(E-KAKAO-NET)은 도우미 답 그대로 적고 쉰다. 그 줄을 다시 보내지 않는다', async () => {
    const { deps, send } = fake({ rows: [row(1), row(2)] })
    send.mockResolvedValueOnce({ ok: true, reply: { do: 'send', sent: false, arrived: false, type: 'SMS', code: 'E-KAKAO-NET' } })
    start(deps)
    await pass(START_MS)
    expect(deps.report).toHaveBeenCalledExactlyOnceWith(idOf(1), PC, { sent: false, arrived: false, type: 'SMS', code: 'E-KAKAO-NET' })
    expect(send).toHaveBeenCalledTimes(1)
    await pass(REST_MS)
    expect(send.mock.calls.map(([ask]) => ask.id)).toEqual([idOf(1), idOf(2)])
  })

  it('AC-11312.2: 서버가 같은 줄을 또 주더라도 이 탭은 다시 보내지 않는다', async () => {
    const { deps, send } = fake({ rows: [row(1), row(1), row(1)] })
    start(deps)
    await pass(START_MS + PROBE_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('AC-11312.2: 도우미가 3분 넘게 답이 없으면 통로를 놓아 다른 화면을 막지 않고, 적거나 다시 보내지 않는다', async () => {
    const { deps, send, lane, bit } = fake({ rows: [row(1)] })
    send.mockImplementation(() => new Promise(() => {}))
    start(deps)
    await pass(START_MS + SEND_MAX_MS)
    expect(lane.close).toHaveBeenCalledTimes(1)
    expect(bit.enterScreen(() => {})).toBe(true)
    expect(deps.report).not.toHaveBeenCalled()
    await pass(PROBE_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11312.3 차지 → 보내기 → 적기', () => {
  it('AC-11312.3: 한 줄씩 차지 → 도우미 보내기 → 결과 적기를 줄이 없을 때까지 하고 통로를 놓는다', async () => {
    const { deps, log, bit } = fake({ rows: [row(1), row(2)] })
    start(deps)
    await pass(START_MS)
    expect(log).toEqual(['tick -', 'open', 'status', 'claim 1', 'send 1', 'report 1', 'claim 2', 'send 2', 'report 2', 'claim -', 'close', 'tick pc'])
    expect(deps.claim.mock.calls).toEqual([[PC], [PC], [PC]])
    expect(bit.enterScreen(() => {})).toBe(true)
  })

  it('AC-11312.3: 1분마다 새로 시각이 된 줄을 이어서 보낸다', async () => {
    const { deps, server, send } = fake()
    start(deps)
    await pass(START_MS)
    server.rows.push(row(3))
    await pass(TURN_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('AC-11312.3: 보낼 것은 {환자명}만 남긴 채운 글과 이름이고, 이름이 없는 줄은 차트번호다. 받는 번호 칸은 없다', async () => {
    const { deps, send } = fake({ rows: [row(1), row(2, { name: null, stage: 'one', start: null, kinds: null }), row(3, { name: null, chart: null })] })
    start(deps)
    await pass(START_MS)
    expect(send.mock.calls.map(([ask]) => ask)).toEqual([
      { do: 'send', id: idOf(1), text: '{환자명}님, 가나정형외과의원입니다. 12월 15일 (화) 10:00 도수 051-000-0000', name: '김하늘' },
      { do: 'send', id: idOf(2), text: '{환자명}님, 가나정형외과의원입니다. 12월 15일 (화)  051-000-0000', chart: '102' },
      { do: 'send', id: idOf(3), text: '{환자명}님, 가나정형외과의원입니다. 12월 15일 (화) 10:00 도수 051-000-0000' },
    ])
  })

  it('AC-11312.3: 도우미가 거절하면(E-KAKAO-AGAIN 등) 그 번호를 적고 다음 줄로 간다', async () => {
    const { deps, send } = fake({ rows: [row(1), row(2)] })
    send.mockResolvedValueOnce({ ok: true, reply: { do: 'send', sent: false, arrived: false, type: null, code: 'E-KAKAO-AGAIN' } })
    start(deps)
    await pass(START_MS)
    expect(deps.report.mock.calls).toEqual([
      [idOf(1), PC, { sent: false, arrived: false, type: null, code: 'E-KAKAO-AGAIN' }],
      [idOf(2), PC, { sent: true, arrived: true, type: 'SMS', code: null }],
    ])
  })

  it('AC-11312.3: 결과 적기가 실패해도(인터넷 끊김) 그 줄은 다시 보내지 않고 다음 줄로 간다', async () => {
    const { deps, send } = fake({ rows: [row(1), row(2)] })
    deps.report.mockRejectedValueOnce(new Error('x'))
    start(deps)
    await pass(START_MS)
    expect(send.mock.calls.map(([ask]) => ask.id)).toEqual([idOf(1), idOf(2)])
  })

  it('AC-11312.3: 사람이 비트 화면을 열면 보내던 한 줄만 마치고 다음 줄 전에 비켜 주고, 화면이 떠나면 나머지를 이어서 보낸다', async () => {
    const { deps, log, send, bit } = fake({ rows: [row(1), row(2)] })
    const slow = hand<unknown>()
    send.mockImplementationOnce(() => slow.promise)
    start(deps)
    await pass(START_MS)
    const screenIn = vi.fn()
    expect(bit.enterScreen(screenIn)).toBe(false)
    await pass(TURN_MS)
    expect(screenIn).not.toHaveBeenCalled()
    slow.finish({ ok: true, reply: SENT })
    await pass(0)
    expect(log.slice(3)).toEqual(['claim 1', 'send 1', 'report 1', 'close', 'tick pc'])
    expect(screenIn).toHaveBeenCalledTimes(1)
    // 남은 줄이 있어 쉬는 화면이 비켜 주기를 바란다
    expect(bit.wantsLane()).toBe(true)
    bit.leaveScreen()
    await pass(SETTLE_MS)
    expect(send).toHaveBeenCalledTimes(2)
    expect(bit.wantsLane()).toBe(false)
  })

  it('AC-11312.3: 화면이 통로를 쥐고 있으면 바람만 걸고 기다렸다가, 쉬는 화면이 비켜 주면 5초 뒤 보낸다', async () => {
    const { deps, send, bit } = fake({ rows: [row(1)] })
    bit.enterScreen(() => {})
    start(deps)
    await pass(START_MS + TURN_MS * 3)
    expect(deps.open).not.toHaveBeenCalled()
    expect(bit.wantsLane()).toBe(true)
    bit.leaveScreen()
    await pass(SETTLE_MS - 1)
    expect(deps.open).not.toHaveBeenCalled()
    await pass(1)
    expect(send).toHaveBeenCalledTimes(1)
    expect(bit.wantsLane()).toBe(false)
  })

  it('AC-11312.3: 보낼 줄이 없으면 화면을 쉬게 하지 않는다 — 보내는 PC 다시 확인은 통로가 빌 때만 하고, 40분 동안 못 했을 때만 바란다', async () => {
    const { deps, bit } = fake()
    start(deps)
    await pass(START_MS)
    bit.enterScreen(() => {})
    await pass(PUSH_MS - TURN_MS)
    expect(bit.wantsLane()).toBe(false)
    await pass(TURN_MS)
    expect(bit.wantsLane()).toBe(true)
    bit.leaveScreen()
    await pass(SETTLE_MS)
    expect(deps.open).toHaveBeenCalledTimes(2)
    expect(bit.wantsLane()).toBe(false)
  })

  it('AC-11312.3: 보내는 PC가 아닌 비트 PC에서는 줄이 밀려 있어도 화면을 쉬게 하지 않는다', async () => {
    const { deps, bit } = fake({ rows: [row(1)], tag: OTHER })
    start(deps)
    await pass(START_MS)
    bit.enterScreen(() => {})
    await pass(60 * 60_000)
    expect(bit.wantsLane()).toBe(false)
    expect(deps.open).toHaveBeenCalledTimes(1)
  })

  it('AC-11312.3: 다른 탭이 도우미를 쓰는 중(busy)이면 3분 뒤 다시 본다', async () => {
    const { deps, helper, send } = fake({ rows: [row(1)], state: 'busy' })
    start(deps)
    await pass(START_MS)
    helper.state = 'ready'
    await pass(REST_MS - TURN_MS)
    expect(send).not.toHaveBeenCalled()
    await pass(TURN_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('AC-11312.3: 보내는 도중 떠나면(로그아웃 · 화면 닫음) 보내던 한 줄의 결과까지 적은 뒤 통로를 놓고, 새 줄을 차지하지 않는다', async () => {
    const { deps, log, send, bit } = fake({ rows: [row(1), row(2)] })
    const slow = hand<unknown>()
    send.mockImplementationOnce(() => slow.promise)
    const stop = start(deps)
    await pass(START_MS)
    stop()
    await pass(TURN_MS)
    expect(log).not.toContain('close')
    slow.finish({ ok: true, reply: SENT })
    await pass(TURN_MS * 10)
    expect(log).toEqual(['tick -', 'open', 'status', 'claim 1', 'send 1', 'report 1', 'close'])
    expect(bit.enterScreen(() => {})).toBe(true)
    expect(bit.wantsLane()).toBe(false)
  })
})

describe('AC-11326.2 이은 문구는 카톡으로', () => {
  it('AC-11326.2: 이은 문구의 줄은 talk(문구 번호 + 빈칸 값), 아니면 문자(send)로 보내고 답 그대로 적는다', async () => {
    const { deps, log, send } = fake({ rows: [talkRow(1), row(2)], version: '0.23.0' })
    start(deps)
    await pass(START_MS)
    expect(log).toEqual(['tick -', 'open', 'status', 'claim 1', 'talk 1', 'report 1', 'claim 2', 'send 2', 'report 2', 'claim -', 'close', 'tick pc'])
    expect(send.mock.calls[0]![0]).toEqual({
      do: 'talk',
      id: idOf(1),
      channel: 'KA01PF_fake',
      template: 'KA01TP_fake',
      vars: [
        ['이름', '{환자명}'],
        ['전화', '051-000-0000'],
      ],
      name: '김하늘',
    })
    expect(deps.report.mock.calls).toEqual([
      [idOf(1), PC, { sent: true, arrived: true, type: 'ATA', code: null }],
      [idOf(2), PC, { sent: true, arrived: true, type: 'SMS', code: null }],
    ])
    // 도우미가 카톡을 알면 문구를 따로 읽어 보지 않는다
    expect(deps.hasTalk).not.toHaveBeenCalled()
  })

  it('AC-11326.2: 도우미가 0.23.0보다 낮은데 이은 문구가 하나라도 있으면 아무 줄도 차지하지 않고 10분 쉰다. 보내는 PC 소식은 그대로 알린다', async () => {
    const { deps, log, helper, send } = fake({ rows: [row(1), talkRow(2)], version: '0.22.0' })
    start(deps)
    await pass(START_MS)
    expect(log).toEqual(['tick -', 'open', 'status', 'close', 'tick pc'])
    await pass(PROBE_MS - TURN_MS)
    expect(deps.open).toHaveBeenCalledTimes(1)
    expect(deps.claim).not.toHaveBeenCalled()
    expect(deps.tick.mock.calls.slice(1).every(([pc]) => pc === PC)).toBe(true)
    // 도우미가 스스로 새 판으로 바뀌면 다음 차례에 이어서 보낸다
    helper.version = '0.23.0'
    await pass(TURN_MS)
    expect(send.mock.calls.map(([ask]) => [ask.do, ask.id])).toEqual([
      ['send', idOf(1)],
      ['talk', idOf(2)],
    ])
  })

  it('AC-11326.2: 낮은 도우미로 쉬는 동안에는 쉬는 화면에 비켜 달라고 하지 않는다', async () => {
    const { deps, bit } = fake({ rows: [talkRow(1)], version: '0.22.0' })
    start(deps)
    await pass(START_MS)
    bit.enterScreen(() => {})
    await pass(PROBE_MS - TURN_MS)
    expect(bit.wantsLane()).toBe(false)
  })

  it('AC-11326.2: 낮은 도우미에서 문구를 못 읽으면 이었는지 몰라 차지하지 않는다', async () => {
    const { deps, lane } = fake({ rows: [row(1)], version: '0.22.0', over: { hasTalk: async () => Promise.reject(new Error('x')) } })
    start(deps)
    await pass(START_MS + TICK_MS)
    expect(deps.claim).not.toHaveBeenCalled()
    expect(lane.close).toHaveBeenCalled()
  })

  it('AC-11326.2: 카톡만 보내는 열쇠라 도우미가 안 이은 문구를 거절하면(E-KAKAO-TEMPLATE) 그 번호를 적고 다음 줄로 간다', async () => {
    const { deps, send } = fake({ rows: [row(1), talkRow(2)], version: '0.23.0' })
    send.mockResolvedValueOnce({ ok: true, reply: { do: 'send', sent: false, arrived: false, type: null, code: 'E-KAKAO-TEMPLATE' } })
    start(deps)
    await pass(START_MS)
    expect(deps.report.mock.calls).toEqual([
      [idOf(1), PC, { sent: false, arrived: false, type: null, code: 'E-KAKAO-TEMPLATE' }],
      [idOf(2), PC, { sent: true, arrived: true, type: 'ATA', code: null }],
    ])
  })
})

describe('AC-11312.5 보는 중 · 실패', () => {
  it('AC-11312.5: 보는 중에는 서버도 도우미도 부르지 않고, 끝나면 다시 돈다', async () => {
    let viewing = true
    const { deps, send } = fake({ rows: [row(1)], over: { viewing: () => viewing } })
    start(deps)
    await pass(START_MS + TICK_MS * 3)
    for (const none of [deps.tick, deps.hasDue, deps.open, deps.claim]) expect(none).not.toHaveBeenCalled()
    viewing = false
    await pass(TURN_MS)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('AC-11312.5: 기다리던 중 떠나면 바람과 기다림을 거둬 다른 화면에 남는 것이 없다', async () => {
    const { deps, bit } = fake({ rows: [row(1)] })
    bit.enterScreen(() => {})
    const stop = start(deps)
    await pass(START_MS)
    expect(bit.wantsLane()).toBe(true)
    stop()
    expect(bit.wantsLane()).toBe(false)
    bit.leaveScreen()
    await pass(TICK_MS)
    expect(deps.open).not.toHaveBeenCalled()
  })

  const boom = () => {
    throw new Error('지어낸 오류')
  }
  const broken: Record<string, Partial<KakaoAutoDeps>> = {
    viewing: { viewing: boom },
    canConnect: { canConnect: boom },
    tick: { tick: async () => boom() },
    hasDue: { hasDue: async () => boom() },
    clinic: { clinic: async () => boom() },
    claim: { claim: async () => boom() },
    report: { report: async () => boom() },
    open: { open: boom },
    locks: { locks: { request: async () => boom() } },
    hello: { open: () => ({ hello: async () => boom(), ask: async () => boom(), close: boom }) },
  }
  it.each(Object.keys(broken))('AC-11312.5: %s이(가) 실패해도 던지지 않고 통로를 놓으며 다음 차례에 다시 해 본다', async (name) => {
    const lost = vi.fn()
    process.on('unhandledRejection', lost)
    try {
      const { deps, bit } = fake({ rows: [row(1)], over: broken[name] })
      start(deps)
      await pass(START_MS + TICK_MS * 2)
      vi.useRealTimers()
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(lost).not.toHaveBeenCalled()
      expect(bit.enterScreen(() => {})).toBe(true)
    } finally {
      process.off('unhandledRejection', lost)
    }
  })

  it('AC-11312.5: 병원 이름을 못 읽으면 줄을 차지하지 않는다(이름 없는 글이 나가지 않게)', async () => {
    const { deps, send } = fake({ rows: [row(1)], over: { clinic: async () => boom() } })
    start(deps)
    await pass(START_MS + TICK_MS)
    expect(deps.claim).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
})
