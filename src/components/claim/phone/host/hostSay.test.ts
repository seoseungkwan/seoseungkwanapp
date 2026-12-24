import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError, isHostSay } from '@/lib/bridge/protocol'
import type { HostOrder, HostSay } from '@/types/bridge'
import type { RelayView } from '../pc/usePhoneRelay'
import { createHostTalk, EMPTY_SAY, fromHostSay, runOrders, toHostSay } from './hostSay'

// 이어 주는 쪽 ↔ 도우미가 주고받는 글(specs/phone-always design.md 3절). 값은 모두 지어낸 것이다

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const DEVICE = { link: LINK, label: 'Android 폰', pairedAt: '2026-12-24T00:30:00.123Z', seen: '2026-12-24T00:59:30.500Z' }
const on = (over: Partial<Extract<RelayView, { k: 'on' }>> = {}): RelayView => ({ k: 'on', devices: [DEVICE], adding: false, run: null, code: null, ...over })

describe('AC-19704.3 카드 글로 옮기기', () => {
  it('AC-19704.3: 기기 · 넣는 중 · ERP · 번호를 도우미가 받는 모양 그대로 옮긴다', () => {
    const say = toHostSay(on({ run: { day: '2026-12-23', to: '2026-12-24', done: 3, total: 14, stopping: false }, erp: { from: '2026-12-20', to: '2026-12-22' }, adding: true, code: 'E-PHONE-LINK' }), { working: true })
    expect(say).toEqual({ v: 1, devices: [DEVICE], wait: false, adding: true, run: { day: '2026-12-23', total: 14, stopping: false }, erp: { from: '2026-12-20', to: '2026-12-22' }, working: true, code: 'E-PHONE-LINK' })
    expect(isHostSay(say)).toBe(true)
  })

  it('AC-19704.3: 서버가 준 때(+00:00 · 마이크로초)는 도우미가 받는 모양(밀리초 · Z)으로 맞추고, 못 읽는 때는 빈다', () => {
    const say = toHostSay(on({ devices: [{ ...DEVICE, pairedAt: '2026-12-24T09:30:00.123456+09:00', seen: '2026-12-24T00:59:30+00:00' }, { ...DEVICE, seen: '모름' }] }), { working: false })
    expect(say.devices[0]).toMatchObject({ pairedAt: '2026-12-24T00:30:00.123Z', seen: '2026-12-24T00:59:30.000Z' })
    expect(say.devices[1].seen).toBeNull()
    expect(isHostSay(say)).toBe(true)
  })

  it('AC-19704.3: 이름이 길거나 제어 글자가 섞여도, 없는 상태(none) · 처음(off) · 기다림(wait)도 도우미가 받는 모양이다', () => {
    const odd = toHostSay(on({ devices: [{ ...DEVICE, label: `\n${'가'.repeat(30)}` }, { ...DEVICE, label: '\t' }] }), { working: false })
    expect(odd.devices.map(({ label }) => label)).toEqual(['가'.repeat(20), '폰'])
    for (const view of [{ k: 'none' }, { k: 'off', code: 'E-PHONE-LINK' }, { k: 'wait' }] as RelayView[]) expect(isHostSay(toHostSay(view, { working: false }))).toBe(true)
    expect(toHostSay({ k: 'none' }, { working: false })).toEqual(EMPTY_SAY)
    expect(toHostSay({ k: 'wait' }, { working: false }).wait).toBe(true)
    expect(toHostSay({ k: 'off', code: 'E-PHONE-LINK' }, { working: false }).code).toBe('E-PHONE-LINK')
  })

  it('AC-19704.3: 카드가 다시 그릴 때 같은 상태로 돌아온다(기기 없음은 처음, 기다림은 PC ②)', () => {
    const view = on({ run: { day: '2026-12-23', done: 0, total: 14, stopping: true }, adding: true })
    expect(fromHostSay(toHostSay(view, { working: true }))).toEqual(view)
    expect(fromHostSay(EMPTY_SAY)).toEqual({ k: 'off', code: null })
    expect(fromHostSay({ ...EMPTY_SAY, wait: true })).toEqual({ k: 'wait' })
    expect(fromHostSay({ ...EMPTY_SAY, devices: [DEVICE], erp: { from: '2026-12-20', to: '2026-12-22' } })).toEqual(on({ erp: { from: '2026-12-20', to: '2026-12-22' } }))
  })
})

describe('AC-19704.2 알리기와 시킨 일', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const make = () => {
    const now = { login: 'ok' as 'ok' | 'needed', say: EMPTY_SAY as HostSay }
    const send = vi.fn(async () => ({ window: false, do: [] as HostOrder[] }))
    const onReply = vi.fn()
    const onFail = vi.fn()
    const talk = createHostTalk({ send, read: () => now, onReply, onFail })
    return { now, send, onReply, onFail, talk }
  }

  it('AC-19704.2: 바로 한 번, 그 뒤 2초마다 알리고 멈추면 알리지 않는다', async () => {
    const { send, talk } = make()
    talk.start()
    expect(send).toHaveBeenCalledExactlyOnceWith({ login: 'ok', say: EMPTY_SAY })
    await vi.advanceTimersByTimeAsync(6000)
    expect(send).toHaveBeenCalledTimes(4)
    talk.stop()
    await vi.advanceTimersByTimeAsync(6000)
    expect(send).toHaveBeenCalledTimes(4)
  })

  it('AC-19704.2: 바뀌면 바로 알리고, 그대로면 알리지 않는다', async () => {
    const { now, send, talk } = make()
    talk.start()
    await vi.advanceTimersByTimeAsync(0)
    talk.changed()
    expect(send).toHaveBeenCalledTimes(1)
    now.say = { ...EMPTY_SAY, working: true }
    talk.changed()
    expect(send).toHaveBeenLastCalledWith({ login: 'ok', say: { ...EMPTY_SAY, working: true } })
    now.login = 'needed'
    await vi.advanceTimersByTimeAsync(0)
    talk.changed()
    expect(send).toHaveBeenLastCalledWith({ login: 'needed', say: { ...EMPTY_SAY, working: true } })
    talk.stop()
  })

  it('AC-19704.2: 도우미가 앞 명령을 하는 동안은 겹쳐 알리지 않고, 그사이 바뀐 것은 답이 온 바로 뒤에 알린다', async () => {
    const { now, send, talk } = make()
    let answer!: (reply: { window: boolean; do: HostOrder[] }) => void
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    talk.start()
    await vi.advanceTimersByTimeAsync(20_000)
    now.say = { ...EMPTY_SAY, working: true }
    talk.changed()
    expect(send).toHaveBeenCalledTimes(1)
    answer({ window: false, do: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenLastCalledWith({ login: 'ok', say: { ...EMPTY_SAY, working: true } })
    talk.stop()
  })

  it('AC-19704.2: 답을 넘기고, 실패하면 번호만 넘기고 다음 때 다시 알린다. 멈춘 뒤 온 답은 버린다', async () => {
    const { send, onReply, onFail, talk } = make()
    send.mockRejectedValueOnce(new BridgeError('E-BRIDGE-REJECTED'))
    talk.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(onFail).toHaveBeenCalledExactlyOnceWith('E-BRIDGE-REJECTED')
    send.mockResolvedValueOnce({ window: true, do: [{ k: 'pair' }] })
    await vi.advanceTimersByTimeAsync(2000)
    expect(onReply).toHaveBeenCalledExactlyOnceWith({ window: true, do: [{ k: 'pair' }] })
    let answer!: (reply: { window: boolean; do: HostOrder[] }) => void
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await vi.advanceTimersByTimeAsync(2000)
    talk.stop()
    answer({ window: false, do: [{ k: 'close' }] })
    await vi.advanceTimersByTimeAsync(0)
    expect(onReply).toHaveBeenCalledTimes(1)
  })

  it('AC-19704.2: 시킨 일을 온 차례대로 한다. 로그아웃이 끝난 뒤에 닫고, 하나가 실패해도 나머지를 한다', async () => {
    const did: string[] = []
    const hands = {
      pair: vi.fn(async () => {
        did.push('pair')
        throw new Error('boom')
      }),
      cancelPair: async () => void did.push('cancelPair'),
      unpair: async (link: string) => void did.push(`unpair ${link}`),
      stop: () => void did.push('stop'),
      signOut: async () => {
        await new Promise((resolve) => setTimeout(resolve, 100))
        did.push('signOut')
      },
      close: () => void did.push('close'),
    }
    const done = runOrders([{ k: 'pair' }, { k: 'cancelPair' }, { k: 'unpair', link: LINK }, { k: 'stop' }, { k: 'signOut' }, { k: 'close' }], hands)
    await vi.advanceTimersByTimeAsync(100)
    await done
    expect(did).toEqual(['pair', 'cancelPair', `unpair ${LINK}`, 'stop', 'signOut', 'close'])
  })
})
