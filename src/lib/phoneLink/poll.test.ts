import { describe, expect, it, vi } from 'vitest'
import { PhoneLinkError } from './errors'
import { AWAY_MS, awayMinutes, createPoller, isAway, phoneEvery, POLL_MS } from './poll'
import type { PollReply, PolledMsg } from './server'

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const OTHER = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const NOW = Date.parse('2026-12-23T01:00:00.000Z')
const msg = (id: number): PolledMsg => ({ id, iv: 'AAECAwQFBgcICQoL', body: 'Ym9keQ==' })
const on = (msgs: PolledMsg[] = [], otherSeen: string | null = '2026-12-23T00:59:30.000Z'): PollReply => ({ state: 'on', otherSeen, msgs })

/** 손으로 울리는 시계 */
function fakeTicks() {
  let onTick: (() => void) | null = null
  const ticks = {
    start: vi.fn((ms: number, cb: () => void) => {
      void ms
      onTick = cb
    }),
    stop: vi.fn(() => {
      onTick = null
    }),
  }
  return { ticks, ring: () => onTick?.() }
}
/** 답을 손으로 주는 poll */
function manualPoll() {
  const asked: { link: string; side: string; after: number; answer(reply: PollReply): void; fail(error: unknown): void }[] = []
  const poll = vi.fn(
    (link: string, side: 'pc' | 'phone', after: number) =>
      new Promise<PollReply>((resolve, reject) => {
        asked.push({ link, side, after, answer: resolve, fail: reject })
      }),
  )
  return { poll, asked }
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup() {
  const { ticks, ring } = fakeTicks()
  const { poll, asked } = manualPoll()
  const got: number[] = []
  const states: unknown[] = []
  const errors: string[] = []
  const onOff = vi.fn()
  const poller = createPoller({
    poll,
    ticks,
    now: () => NOW,
    onMsg: (m) => got.push(m.id),
    onState: (state) => states.push(state),
    onOff,
    onError: (code) => errors.push(code),
  })
  return { poller, ticks, ring, poll, asked, got, states, errors, onOff }
}

describe('AC-19112.2 따로 도는 시계로 phone_poll을 부른다', () => {
  it('AC-19112.2: start하면 바로 한 번 묻고, 시계가 울릴 때마다 (짝 id, 쪽, 마지막 번호)로 다시 묻는다', async () => {
    const { poller, ticks, ring, asked, got } = setup()
    poller.start(LINK, 'pc', POLL_MS.pc)
    expect(ticks.start).toHaveBeenCalledWith(4000, expect.any(Function))
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ link: LINK, side: 'pc', after: 0 })
    asked[0].answer(on([msg(3), msg(5)]))
    await flush()
    expect(got).toEqual([3, 5])
    ring()
    expect(asked[1]).toMatchObject({ link: LINK, side: 'pc', after: 5 })
    expect(poller.lastId()).toBe(5)
  })

  it('AC-19112.2: 글은 번호 차례로 한 번씩만 넘긴다(이미 받은 번호 · 차례가 뒤섞인 답)', async () => {
    const { poller, ring, asked, got } = setup()
    poller.start(LINK, 'phone', POLL_MS.phone, 4)
    expect(asked[0].after).toBe(4)
    asked[0].answer(on([msg(8), msg(4), msg(6), msg(2)]))
    await flush()
    expect(got).toEqual([6, 8])
    ring()
    asked[1].answer(on([msg(8), msg(9)]))
    await flush()
    expect(got).toEqual([6, 8, 9])
  })

  it('AC-19112.2: 묻는 중에 시계가 울리면 건너뛴다(두 번 겹쳐 묻지 않는다)', async () => {
    const { poller, ring, asked } = setup()
    poller.start(LINK, 'pc', POLL_MS.pc)
    ring()
    ring()
    expect(asked).toHaveLength(1)
    asked[0].answer(on())
    await flush()
    ring()
    expect(asked).toHaveLength(2)
  })

  it('AC-19112.2: 한 번에 50개가 꽉 차 오면 시계를 기다리지 않고 바로 이어 묻는다', async () => {
    const { poller, asked, got } = setup()
    poller.start(LINK, 'pc', POLL_MS.pc)
    asked[0].answer(on(Array.from({ length: 50 }, (_, i) => msg(i + 1))))
    await flush()
    expect(got).toHaveLength(50)
    expect(asked).toHaveLength(2)
    expect(asked[1].after).toBe(50)
    asked[1].answer(on([msg(51)]))
    await flush()
    expect(asked).toHaveLength(2)
  })

  it('AC-19119.2: 폰은 답을 기다리거나 넣는 중 화면이면 1초, 그 밖에는 5초마다 묻는다', () => {
    expect(phoneEvery({ waiting: 'list', page: { kind: 'home' } })).toBe(1000)
    expect(phoneEvery({ waiting: null, page: { kind: 'run' } })).toBe(1000)
    expect(phoneEvery({ waiting: null, page: { kind: 'list' } })).toBe(5000)
  })

  it('AC-19112.2 · AC-19119.1: 간격을 바꾼다(폰은 답을 기다릴 때 1초 · 그 밖 5초, PC 4초 · 기기가 연락하는 동안 1초). 같은 간격이면 시계를 다시 맞추지 않는다', () => {
    expect(POLL_MS).toEqual({ pc: 4000, pcNear: 1000, phoneWait: 1000, phone: 5000 })
    const { poller, ticks } = setup()
    poller.setInterval(2000) // 시작 전에는 아무것도 하지 않는다
    expect(ticks.start).not.toHaveBeenCalled()
    poller.start(LINK, 'phone', POLL_MS.phone)
    poller.setInterval(POLL_MS.phoneWait)
    poller.setInterval(POLL_MS.phoneWait)
    poller.setInterval(POLL_MS.phone)
    expect(ticks.start.mock.calls.map((call) => call[0])).toEqual([5000, 1000, 5000])
  })

  it('AC-19106.1: 묻기마다 상태 · 상대 마지막 연락 · 몇 분 전인지를 알린다', async () => {
    const { poller, asked, states } = setup()
    poller.start(LINK, 'phone', POLL_MS.phone)
    asked[0].answer(on([], '2026-12-23T00:56:59.000Z'))
    await flush()
    expect(states).toEqual([{ state: 'on', otherSeen: '2026-12-23T00:56:59.000Z', away: 3 }])
  })
})

describe('AC-19103.2 · AC-19112.4 끝난 짝', () => {
  it('AC-19103.2: 서버 상태가 off면 멈추고 onOff를 부른다(열쇠를 지울 차례). 그 뒤에는 시계가 울려도 묻지 않는다', async () => {
    const { poller, ticks, ring, asked, onOff, states } = setup()
    poller.start(LINK, 'pc', POLL_MS.pc)
    asked[0].answer({ state: 'off', otherSeen: null, msgs: [] })
    await flush()
    expect(onOff).toHaveBeenCalledTimes(1)
    expect(ticks.stop).toHaveBeenCalled()
    expect(states).toEqual([{ state: 'off', otherSeen: null, away: null }])
    ring()
    expect(asked).toHaveLength(1)
    expect(poller.running()).toBe(false)
  })

  it('AC-19101.8: off 답에 글이 함께 와도 글은 넘기지 않고 off부터 처리한다(끝난 짝의 글은 읽지 않는다)', async () => {
    const { poller, asked, got, onOff } = setup()
    const order: string[] = []
    onOff.mockImplementation(() => order.push('off'))
    poller.start(LINK, 'pc', POLL_MS.pc)
    asked[0].answer({ state: 'off', otherSeen: null, msgs: [msg(1), msg(2)] })
    await flush()
    expect(got).toEqual([])
    expect(order).toEqual(['off'])
    expect(poller.running()).toBe(false)
  })

  it('AC-19112.2: 멈춘 뒤(또는 다른 짝으로 다시 시작한 뒤) 늦게 온 답은 버린다', async () => {
    const { poller, asked, got, states, errors } = setup()
    poller.start(LINK, 'pc', POLL_MS.pc)
    poller.stop()
    asked[0].answer(on([msg(1)]))
    await flush()
    poller.start(OTHER, 'pc', POLL_MS.pc)
    expect(asked[1]).toMatchObject({ link: OTHER, after: 0 })
    asked[1].fail(new PhoneLinkError())
    asked[1].answer(on())
    await flush()
    expect(got).toEqual([])
    expect(states).toEqual([])
    expect(errors).toEqual(['E-PHONE-LINK'])
    poller.stop()
  })
})

describe('AC-19114.4 묻기 오류는 번호만', () => {
  it('AC-19114.4: 묻기가 실패하면 번호만 알리고 다음 시계에 다시 묻는다', async () => {
    const { poller, ring, asked, errors, got } = setup()
    poller.start(LINK, 'phone', POLL_MS.phone)
    asked[0].fail(new Error('network down 김○수'))
    await flush()
    expect(errors).toEqual(['E-PHONE-LINK'])
    ring()
    asked[1].fail(new PhoneLinkError('E-PHONE-BAD'))
    await flush()
    expect(errors).toEqual(['E-PHONE-LINK', 'E-PHONE-BAD'])
    ring()
    asked[2].answer(on([msg(1)]))
    await flush()
    expect(got).toEqual([1])
    expect(asked[2].after).toBe(0)
  })

  it('AC-19114.4: 글을 받는 쪽이 던지면 그 글까지만 받은 것으로 하고, 다음 묻기는 그 뒤부터 이어 받는다', async () => {
    const { ticks, ring } = fakeTicks()
    const { poll, asked } = manualPoll()
    const got: number[] = []
    const errors: string[] = []
    const poller = createPoller({
      poll,
      ticks,
      onMsg: (m) => {
        if (m.id === 2 && !got.includes(-2)) {
          got.push(-2)
          throw new Error('화면 오류')
        }
        got.push(m.id)
      },
      onError: (code) => errors.push(code),
    })
    poller.start(LINK, 'pc', POLL_MS.pc)
    asked[0].answer(on([msg(1), msg(2), msg(3)]))
    await flush()
    expect(got).toEqual([1, -2])
    expect(errors).toEqual(['E-PHONE-LINK'])
    ring()
    expect(asked[1].after).toBe(2)
  })
})

describe('AC-19106.4 PC가 답이 없는 때', () => {
  it('AC-19106.4: 상대 마지막 연락이 2분을 넘으면 away이고, 몇 분째인지 센다', () => {
    expect(AWAY_MS).toBe(120_000)
    expect(awayMinutes('2026-12-23T00:59:30.000Z', NOW)).toBe(0)
    expect(awayMinutes('2026-12-23T00:58:00.000Z', NOW)).toBe(2)
    expect(awayMinutes('2026-12-23T00:47:01.000+00:00', NOW)).toBe(12)
    expect(awayMinutes('2026-12-23T01:00:30.000Z', NOW)).toBe(0) // 시계가 조금 어긋나도 음수는 없다
    expect(awayMinutes(null, NOW)).toBeNull()
    expect(awayMinutes('어제', NOW)).toBeNull()
    expect(isAway('2026-12-23T00:58:00.000Z', NOW)).toBe(false)
    expect(isAway('2026-12-23T00:57:59.999Z', NOW)).toBe(true)
    expect(isAway(null, NOW)).toBe(false)
  })
})
