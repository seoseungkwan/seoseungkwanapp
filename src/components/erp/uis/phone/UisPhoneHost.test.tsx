// @vitest-environment jsdom
// 의사랑 폰을 이어 주는 쪽(specs/phone-erp-uis REQ-20002). 창구 · Worker · Supabase는 모두 가짜이고 값은 지어낸 것이다.
// 뼈대(알리기 · 시킨 일 · 로그인 창 · 다시 열기)는 비트용과 같은 것이라 PhoneHost.test.tsx가 자세히 본다
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_SAY } from '@/components/claim/phone/host/hostSay'
import { backCookie, BACK_UIS_PHONE } from '@/lib/auth/backWay'
import { BridgeError } from '@/lib/bridge/protocol'
import type { HostOrder, HostSay } from '@/types/bridge'
import type { UisPhoneState } from '@/types/uisDoor'

const mocks = vi.hoisted(() => ({
  openUisDoor: vi.fn(),
  loopback: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  authChange: null as null | ((event: string) => void),
  poll: vi.fn(),
  send: vi.fn(),
  off: vi.fn(),
  readLink: vi.fn(),
  pcs: vi.fn(),
  place: vi.fn(),
  emr: vi.fn(),
  rpc: vi.fn(),
  ticks: [] as { fn: (() => void) | null }[],
  opened: [] as unknown[],
  sealed: [] as Record<string, unknown>[],
}))
vi.mock('@/lib/bridge/uisDoor', () => ({ openUisDoor: mocks.openUisDoor, uisPairOf: async (id: string) => `pair-${id}` }))
vi.mock('@/lib/helperLink/loopback', () => ({ queryLoopback: mocks.loopback, canAskLoopback: () => true }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    rpc: mocks.rpc,
    auth: {
      signInWithOAuth: mocks.signIn,
      signOut: mocks.signOut,
      onAuthStateChange: (fn: (event: string) => void) => {
        mocks.authChange = fn
        return { data: { subscription: { unsubscribe: () => (mocks.authChange = null) } } }
      },
    },
  }),
}))
vi.mock('@/lib/phoneLink/keys', () => ({ createPhoneKeys: () => ({ pcs: mocks.pcs, drop: vi.fn(async () => undefined), markRead: async () => true, load: async (role: string, link: string) => ({ role, stage: 'on', link }) }) }))
vi.mock('@/lib/phoneLink/server', async (original) => ({
  ...(await original<typeof import('@/lib/phoneLink/server')>()),
  createPhoneServer: () => ({ off: mocks.off, poll: mocks.poll, send: mocks.send, readLink: mocks.readLink }),
}))
vi.mock('@/workers/tickClient', () => ({
  createTicker: () => {
    const me = { fn: null as (() => void) | null }
    mocks.ticks.push(me)
    return { start: (_ms: number, fn: () => void) => void (me.fn = fn), stop: () => void (me.fn = null) }
  },
}))
vi.mock('@/workers/uisPhoneClient', () => ({
  createUisPhoneClient: () => {
    let asks = 0
    return {
      nextAsk: () => ++asks,
      close: vi.fn(),
      ask: async (job: { type: string; ask: number; what: Record<string, unknown> }) => {
        if (job.type === 'phoneOpen') return { type: job.type, ask: job.ask, ok: true, cmd: mocks.opened.shift() }
        mocks.sealed.push(job.what)
        return { type: job.type, ask: job.ask, ok: true, sealed: { iv: 'iv', body: 'body' } }
      },
    }
  },
}))
vi.mock('@/components/erp/phone/erpPc', () => ({ readErpPlace: mocks.place, readClinicEmr: mocks.emr }))

import { UisPhoneHost } from './UisPhoneHost'

const ONLY = '이 화면은 도우미가 저절로 여는 화면이에요.'
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const OK = { k: 'ok', hospitalId: 'h-1' } as const
const STATE: UisPhoneState = { v: 1, institution: 'a'.repeat(20), setup: true, pull: null, sheet: null, fail: null, fill: { v: 1, state: 'none' } }

let door: ReturnType<typeof fakeDoor>
let said: { login: string; say: HostSay }[]
let orders: HostOrder[]
let isWindow: boolean
let ports: { reload: ReturnType<typeof vi.fn<() => void>>; close: ReturnType<typeof vi.fn<() => void>>; read: ReturnType<typeof vi.fn<() => Promise<string | null>>> }

function fakeDoor(start = 'ready') {
  const fns = new Set<(state: string) => void>()
  let now = start
  return {
    state: () => now,
    version: () => '1.2.0',
    onState: (fn: (state: string) => void) => {
      fns.add(fn)
      return () => void fns.delete(fn)
    },
    go: (next: string) => {
      now = next
      for (const fn of [...fns]) fn(next)
    },
    pair: vi.fn(async (): Promise<void> => undefined),
    close: vi.fn(),
    call: vi.fn(async (cmd: string, args: unknown): Promise<unknown> => {
      if (cmd === 'phone.hostSay') {
        said.push(args as (typeof said)[number])
        const answer = { window: isWindow, do: orders }
        orders = []
        return answer
      }
      if (cmd === 'phone.links') return { links: [{ link: LINK, label: 'Android 폰', pairedAt: '2026-12-24T00:30:00.000Z' }] }
      if (cmd === 'phone.off') return { ok: true }
      if (cmd === 'uis.phone.state') return STATE
      throw new Error(`모르는 명령 ${cmd}`)
    }),
  }
}
const asked = () => door.call.mock.calls.map(([cmd]) => cmd)
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const open = async (props: Partial<Parameters<typeof UisPhoneHost>[0]> = {}) => {
  const made = render(<UisPhoneHost door={OK} ports={ports} {...props} />)
  await settle()
  await settle()
  return made
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  said = []
  orders = []
  isWindow = false
  door = fakeDoor()
  ports = { reload: vi.fn<() => void>(), close: vi.fn<() => void>(), read: vi.fn<() => Promise<string | null>>(async () => null) }
  mocks.openUisDoor.mockReset().mockImplementation(() => door)
  mocks.loopback.mockReset().mockResolvedValue('granted')
  mocks.signIn.mockReset().mockResolvedValue({ error: null })
  mocks.signOut.mockReset().mockResolvedValue({ error: null })
  mocks.off.mockReset().mockResolvedValue(true)
  mocks.poll.mockReset().mockResolvedValue({ state: 'on', otherSeen: null, msgs: [] })
  mocks.send.mockReset().mockResolvedValue(1)
  mocks.readLink.mockReset().mockResolvedValue({ state: 'on', phoneSeen: null, pairedAt: '2026-12-24T00:30:00.000Z' })
  mocks.pcs.mockReset().mockResolvedValue([{ role: 'pc', stage: 'on', link: LINK, key: {}, label: 'Android 폰', pairedAt: '2026-12-24T00:30:00.000Z', read: 0 }])
  mocks.place.mockReset().mockResolvedValue({ hospital: '샘플정형외과의원', settings: null })
  mocks.emr.mockReset().mockResolvedValue('uisarang')
  mocks.rpc.mockReset().mockResolvedValue({ data: null, error: null })
  mocks.ticks.length = mocks.opened.length = mocks.sealed.length = 0
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** 폰 글 하나가 서버에 왔다 */
const phoneSays = async (cmd: unknown) => {
  mocks.opened.push(cmd)
  mocks.poll.mockResolvedValueOnce({ state: 'on', otherSeen: null, msgs: [{ id: 1, iv: 'iv', body: 'body' }] })
  for (const { fn } of mocks.ticks) fn?.()
  await settle()
  await settle()
}

describe('AC-20002.2 도우미가 연 것이 아니면', () => {
  it.each(['E-BRIDGE-REJECTED', 'E-HELPER-UNKNOWN-COMMAND'])('AC-20002.2: 창구가 폰 자리를 주지 않으면(%s) 안내 글만 보이고, 자리를 놓고, 아무것도 읽지 않는다', async (code) => {
    door.call.mockRejectedValue(new BridgeError(code))
    const { container } = await open()
    expect(container.textContent).toBe(ONLY)
    await settle(60_000)
    expect(asked()).toEqual(['phone.hostSay'])
    expect(door.close).toHaveBeenCalled()
    expect(door.pair).not.toHaveBeenCalled()
    expect(mocks.pcs).not.toHaveBeenCalled()
    expect(mocks.place).not.toHaveBeenCalled()
    expect(mocks.poll).not.toHaveBeenCalled()
  })

  it.each(['no-helper', 'not-allowed', 'old-helper', 'disconnected'])('AC-20002.2: 창구에 붙지 못하면(%s) 안내 글만 보인다', async (state) => {
    door = fakeDoor(state)
    const { container } = await open()
    expect(container.textContent).toBe(ONLY)
    expect(door.call).not.toHaveBeenCalled()
    expect(mocks.pcs).not.toHaveBeenCalled()
  })

  it('AC-20002.2: 로그인을 모르면(서버에 닿지 못함) 창구에 붙지 않고 다시 열어 본다', async () => {
    const { container } = await open({ door: { k: 'unread' } })
    expect(container.textContent).toBe(ONLY)
    expect(mocks.openUisDoor).not.toHaveBeenCalled()
    await settle(10_000)
    expect(ports.reload).toHaveBeenCalled()
  })
})

describe('AC-20002.1 · AC-20002.3 붙기와 병원 확인', () => {
  it('AC-20002.1: 병원을 모른 채 의사랑 창구에 붙어 소식을 알리고, 로그인한 병원과 짝을 맞춘 뒤에만 폰을 잇는다. 화면에는 아무것도 없다', async () => {
    const { container } = await open()
    expect(mocks.openUisDoor).toHaveBeenCalledExactlyOnceWith({ clinic: null, direct: 'granted', allowPrompt: true })
    expect(said[0]).toEqual({ login: 'ok', say: EMPTY_SAY })
    expect(door.pair).toHaveBeenCalledExactlyOnceWith('pair-h-1')
    expect(asked().indexOf('phone.links')).toBeGreaterThan(asked().indexOf('phone.hostSay'))
    expect(said.at(-1)?.say.devices).toMatchObject([{ link: LINK, label: 'Android 폰' }])
    expect(container.textContent).toBe('')
    expect(asked()).not.toContain('bit.check')
  })

  it('AC-20002.3: 이 PC와 짝인 병원이 아니면 E-UIS-OTHER-CLINIC을 카드에 알리고 짝을 읽지 않는다. 30초마다 다시 보고 맞으면 이어 준다', async () => {
    door.pair.mockRejectedValue(new BridgeError('E-UIS-OTHER-CLINIC'))
    await open()
    expect(said.at(-1)?.say.code).toBe('E-UIS-OTHER-CLINIC')
    expect(asked()).not.toContain('phone.links')
    expect(mocks.pcs).not.toHaveBeenCalled()
    door.pair.mockResolvedValue(undefined)
    await settle(30_000)
    await settle(2000)
    expect(said.at(-1)?.say).toMatchObject({ code: null, devices: [{ link: LINK }] })
  })

  it.each([
    ['비트로 바꾼 병원', 'bit', 'E-UIS-OTHER-CLINIC'],
    ['병원 종류를 못 읽음', null, 'E-PAGE-FAILED'],
  ])('AC-20002.3: 짝이 남아 있어도 의사랑 병원이 아니면 폰을 이어 주지 않는다(%s → %s). 다시 의사랑이면 이어 준다', async (_, emr, code) => {
    mocks.emr.mockResolvedValue(emr)
    await open()
    expect(said.at(-1)?.say.code).toBe(code)
    expect(door.pair).not.toHaveBeenCalled()
    expect(mocks.pcs).not.toHaveBeenCalled()
    mocks.emr.mockResolvedValue('uisarang')
    await settle(30_000)
    await settle(2000)
    expect(said.at(-1)?.say).toMatchObject({ code: null, devices: [{ link: LINK }] })
  })

  it('AC-20002.3: 문이 막힌 계정이면 그 번호를 알리고 병원도 묻지 않는다', async () => {
    await open({ door: { k: 'blocked', code: 'E-VIEW-READONLY' } })
    expect(said[0].say.code).toBe('E-VIEW-READONLY')
    expect(door.pair).not.toHaveBeenCalled()
    expect(mocks.pcs).not.toHaveBeenCalled()
  })

  it('AC-20002.1: 끊겼다 다시 붙으면(도우미 새 판) 병원을 다시 확인하고 나서 묻는다. 이은 폰은 그대로다', async () => {
    await open()
    await act(async () => door.go('disconnected'))
    await act(async () => door.go('connecting'))
    await act(async () => door.go('ready'))
    await settle()
    expect(door.pair).toHaveBeenCalledTimes(2)
    expect(mocks.pcs).toHaveBeenCalledTimes(1)
    await phoneSays({ k: 'erp' })
    expect(mocks.sealed.at(-1)).toMatchObject({ k: 'erpState', hospital: '샘플정형외과의원', uis: { pull: null, ready: null } })
    // 그사이 다른 병원과 짝지었으면 폰의 일을 하지 않는다
    door.pair.mockRejectedValue(new BridgeError('E-UIS-OTHER-CLINIC'))
    await act(async () => door.go('disconnected'))
    await act(async () => door.go('ready'))
    await settle()
    const before = asked().filter((cmd) => cmd === 'uis.phone.state').length
    await phoneSays({ k: 'erp' })
    expect(asked().filter((cmd) => cmd === 'uis.phone.state')).toHaveLength(before)
    expect(said.at(-1)?.say.code).toBe('E-UIS-OTHER-CLINIC')
  })
})

describe('REQ-20502 이어진 도우미의 판 적기 (specs/uis-helper-status)', () => {
  const NOTE = ['note_uis_helper_seen', { p_version: '1.2.0', p_hospital_id: 'h-1' }]

  it('AC-20502.2: 로그인한 병원과 짝이 맞으면 판을 한 번 적고, 이어져 있는 동안 한 시간마다 다시 적는다', async () => {
    await open()
    expect(mocks.rpc.mock.calls).toEqual([NOTE])
    await settle(3_600_000)
    expect(mocks.rpc.mock.calls).toEqual([NOTE, NOTE])
  })

  it('AC-20502.2: 짝이 맞지 않거나 문이 막혔으면 적지 않는다. 나중에 맞으면 그때 적는다', async () => {
    door.pair.mockRejectedValue(new BridgeError('E-UIS-OTHER-CLINIC'))
    await open()
    await settle(2000)
    expect(mocks.rpc).not.toHaveBeenCalled()
    door.pair.mockResolvedValue(undefined)
    await settle(30_000)
    expect(mocks.rpc.mock.calls).toEqual([NOTE])
    cleanup()
    mocks.rpc.mockClear()
    await open({ door: { k: 'blocked', code: 'E-VIEW-READONLY' } })
    cleanup()
    await open({ door: { k: 'login' } })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('AC-20502.2: 끊기면 멈추고, 다시 붙어 병원을 확인하면 다시 적는다', async () => {
    await open()
    await act(async () => door.go('disconnected'))
    await settle(3 * 3_600_000)
    expect(mocks.rpc.mock.calls).toEqual([NOTE])
    await act(async () => door.go('ready'))
    await settle()
    expect(mocks.rpc.mock.calls).toEqual([NOTE, NOTE])
  })

  it('AC-20502.3: 적기가 실패해도 폰은 그대로 이어진다', async () => {
    mocks.rpc.mockRejectedValue(new Error('끊김'))
    await open()
    await settle(2000)
    expect(said.at(-1)?.say).toMatchObject({ code: null, devices: [{ link: LINK }] })
  })
})

describe('AC-20002.5 청구메모 글', () => {
  it.each([
    [{ k: 'ask' }, 'state'],
    [{ k: 'list', day: '2026-12-23' }, 'list'],
    [{ k: 'edit', day: '2026-12-23', ok: false, code: 'E-PHONE-UIS' }, 'edit'],
    [{ k: 'input', day: '2026-12-23', count: 3 }, 'input'],
  ])('AC-20002.5: %j는 하지 않고 E-PHONE-UIS로 답한다', async (cmd, about) => {
    await open()
    await phoneSays(cmd)
    expect(mocks.sealed.at(-1)).toEqual({ k: 'error', code: 'E-PHONE-UIS', about })
    expect(asked().filter((name) => String(name).startsWith('bit.') || String(name).startsWith('store.'))).toEqual([])
  })
})

describe('AC-20002.4 로그인 창', () => {
  it('AC-20002.4: 보이는 창이면 로그인 글이 있고, 누르면 /uis-phone으로 돌아올 낱말을 적고 구글로 간다', async () => {
    isWindow = true
    await open({ door: { k: 'login' } })
    expect(said[0].login).toBe('needed')
    const wrote: string[] = []
    const jar = vi.spyOn(document, 'cookie', 'set').mockImplementation((text) => void wrote.push(text))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Google로 로그인' })))
    jar.mockRestore()
    expect(wrote).toEqual([backCookie(BACK_UIS_PHONE)])
    expect(mocks.signIn).toHaveBeenCalledExactlyOnceWith({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth/callback` } })
    expect(door.pair).not.toHaveBeenCalled()
  })

  it('AC-20001.4: 도는 중 로그인이 풀리면 이어 주기를 거두고 알린 뒤 다시 연다', async () => {
    await open()
    await act(async () => mocks.authChange?.('SIGNED_OUT'))
    await settle()
    expect(said.at(-1)).toEqual({ login: 'needed', say: EMPTY_SAY })
    await settle(1000)
    expect(ports.reload).toHaveBeenCalledTimes(1)
  })

  it('AC-20001.4: [늘 연결 끄기]면 기기를 모두 끊고 이 자리만 로그아웃한 뒤 닫는다', async () => {
    await open()
    orders = [{ k: 'signOut' }, { k: 'close' }]
    await settle(2000)
    await settle(1000)
    expect(door.call).toHaveBeenCalledWith('phone.off', { link: LINK })
    expect(mocks.off).toHaveBeenCalledWith(LINK)
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(ports.close).toHaveBeenCalled()
  })
})
