// @vitest-environment jsdom
// 폰을 이어 주는 쪽(specs/phone-always REQ-19702). 통로 · Worker · 청구 화면 · Supabase는 모두 가짜이고 값은 지어낸 것이다
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import type { HostOrder, HostSay } from '@/types/bridge'
import type { RelayView } from '../pc/usePhoneRelay'

const mocks = vi.hoisted(() => ({
  useBridge: vi.fn(),
  openClaimChannel: vi.fn(),
  channel: { worker: {}, tell: vi.fn() },
  screens: [] as Record<string, unknown>[],
  signIn: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  authChange: null as null | ((event: string) => void),
  off: vi.fn(),
  drop: vi.fn(),
  pcs: vi.fn(),
}))
vi.mock('../../useBridge', () => ({ useBridge: mocks.useBridge }))
vi.mock('../../claimLoad', () => ({ openClaimChannel: mocks.openClaimChannel }))
vi.mock('../../ClaimScreen', () => ({
  ClaimScreen: (props: Record<string, unknown>) => {
    mocks.screens.push(props)
    return <p>청구 화면</p>
  },
}))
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
vi.mock('@/lib/phoneLink/keys', () => ({ createPhoneKeys: () => ({ pcs: mocks.pcs, drop: mocks.drop, load: async (role: string, link: string) => ({ role, stage: 'on', link }) }) }))
vi.mock('@/lib/phoneLink/server', async (original) => ({ ...(await original<typeof import('@/lib/phoneLink/server')>()), createPhoneServer: () => ({ off: mocks.off }) }))
vi.mock('@/workers/tickClient', () => ({ createTicker: () => ({ start: vi.fn(), stop: vi.fn() }) }))

import { EMPTY_SAY } from './hostSay'
import { backCookie } from '@/lib/auth/backWay'
import { PhoneHost } from './PhoneHost'

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const MARK = '4a5b'.repeat(16)
const ONLY = '이 화면은 도우미가 저절로 여는 화면이에요.'
const PAGE = (name: string) => `<html><script src="/_next/static/chunks/${name}.js"></script></html>`
const DEVICE = { link: LINK, label: 'Android 폰', pairedAt: '2026-12-24T00:30:00.000Z', seen: null }
const ON: RelayView = { k: 'on', devices: [DEVICE], adding: false, run: null, code: null }

type Reply = { window: boolean; do: HostOrder[] }
let reply: Reply
let orders: HostOrder[]
let check: unknown
/** 도우미가 받은 알림 */
let said: { login: string; say: HostSay }[]
let bridge: { state: string; hello: { helperVersion: string } | null; helloError: string | null; retry: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; call: ReturnType<typeof vi.fn>; stream: ReturnType<typeof vi.fn>; onProgress: ReturnType<typeof vi.fn> }
let ports: { reload: ReturnType<typeof vi.fn<() => void>>; close: ReturnType<typeof vi.fn<() => void>>; read: ReturnType<typeof vi.fn<() => Promise<string | null>>> }
const hostSays = () => said.map(({ login }) => login)
const asked = () => bridge.call.mock.calls.map(([cmd]) => cmd as string)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  digest = vi.spyOn(crypto.subtle, 'digest')
  said = []
  orders = []
  reply = { window: false, do: [] }
  check = { registered: true, institutionCode: '12345678', steps: [{ name: 'find', ok: true }, { name: 'db', ok: true }, { name: 'registration', ok: true }] }
  bridge = {
    state: 'ready',
    hello: { helperVersion: '0.34.0' },
    helloError: null,
    retry: vi.fn(),
    close: vi.fn(),
    stream: vi.fn(),
    onProgress: vi.fn(),
    call: vi.fn(async (cmd: string, args: { login: string; say: HostSay }) => {
      if (cmd === 'phone.hostSay') {
        said.push(args)
        const answer = { ...reply, do: orders }
        orders = []
        return answer
      }
      if (cmd === 'bit.check') return check
      throw new Error(`모르는 명령 ${cmd}`)
    }),
  }
  ports = { reload: vi.fn<() => void>(), close: vi.fn<() => void>(), read: vi.fn<() => Promise<string | null>>(async () => PAGE('a-1')) }
  mocks.useBridge.mockReset().mockImplementation(() => bridge)
  mocks.openClaimChannel.mockReset().mockReturnValue(mocks.channel)
  mocks.channel.tell.mockReset()
  mocks.screens.length = 0
  mocks.rpc.mockReset().mockResolvedValue({ data: true, error: null })
  mocks.signIn.mockReset().mockResolvedValue({ error: null })
  mocks.signOut.mockReset().mockResolvedValue({ error: null })
  mocks.off.mockReset().mockResolvedValue(true)
  mocks.drop.mockReset().mockResolvedValue(undefined)
  mocks.pcs.mockReset().mockResolvedValue([{ link: LINK }])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
/** 해시(진짜 WebCrypto)는 가짜 시계로 끝나지 않는다: 부른 해시가 모두 끝날 때까지 기다린다 */
let digest: MockInstance<typeof crypto.subtle.digest>
const settled = async () => {
  await act(async () => void (await Promise.all(digest.mock.results.map(({ value }) => value as Promise<unknown>))))
  await settle()
}
const open = async (door: Parameters<typeof PhoneHost>[0]['door'] = { k: 'ok' }, failed = false) => {
  const made = render(<PhoneHost door={door} failed={failed} ports={ports} />)
  await settle()
  await settled()
  return made
}
const relay = () => ({ connect: vi.fn(async () => undefined), cancel: vi.fn(async () => undefined), disconnect: vi.fn(async () => undefined), stop: vi.fn(), idle: vi.fn(() => true) })
type Screen = { phone(): { always?: boolean; heard?(): void }; onPhone(link: unknown): void; channel: unknown; helperVersion: string }
const screenProps = () => mocks.screens.at(-1) as unknown as Screen
/** 청구 화면이 이어 주기의 모습을 알린다 */
const show = async (over: Record<string, unknown> = {}) => {
  const link = { relay: relay(), view: ON, working: false, loaded: false, ...over }
  await act(async () => screenProps().onPhone(link))
  await settle()
  return link as unknown as { relay: ReturnType<typeof relay> }
}

describe('AC-19702.2 도우미가 연 것이 아니면', () => {
  it.each([
    ['폰 자리가 아님', new BridgeError('E-BRIDGE-REJECTED')],
    ['명령을 모르는 옛 도우미', new BridgeError('E-HELPER-UNKNOWN-COMMAND')],
  ])('AC-19702.2: 창구가 폰 자리를 주지 않으면(%s) 안내 글만 보이고, 사람 자리를 놓고, 아무것도 읽지 않는다', async (_, error) => {
    bridge.call.mockRejectedValue(error)
    const { container } = await open()
    expect(container.textContent).toBe(ONLY)
    expect(asked()).toEqual(['phone.hostSay'])
    expect(bridge.close).toHaveBeenCalled()
    await settle(60_000)
    expect(asked()).toEqual(['phone.hostSay'])
    expect(bridge.retry).not.toHaveBeenCalled()
    expect(mocks.screens).toHaveLength(0)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.pcs).not.toHaveBeenCalled()
  })

  it.each(['no-helper', 'disconnected', 'not-allowed', 'update-helper', 'no-extension'])('AC-19702.2: 창구에 붙지 못하면(%s) 안내 글만 보이고 다시 붙지 않는다', async (state) => {
    bridge.state = state
    const { container } = await open()
    expect(container.textContent).toBe(ONLY)
    await settle(60_000)
    expect(bridge.retry).not.toHaveBeenCalled()
    expect(bridge.call).not.toHaveBeenCalled()
    expect(mocks.screens).toHaveLength(0)
  })

  it('AC-19702.1: 앞 연결이 아직 안 풀려 바쁘면(1013) 안내 글만 보이며 다시 붙어 보고, 붙으면 이어 준다', async () => {
    bridge.state = 'busy'
    const { container, rerender } = await open()
    expect(container.textContent).toBe(ONLY)
    expect(bridge.close).not.toHaveBeenCalled()
    await settle(5000)
    expect(bridge.retry).toHaveBeenCalledTimes(1)
    bridge = { ...bridge, state: 'connecting' }
    await act(async () => rerender(<PhoneHost door={{ k: 'ok' }} ports={ports} />))
    bridge = { ...bridge, state: 'ready' }
    await act(async () => rerender(<PhoneHost door={{ k: 'ok' }} ports={ports} />))
    await settle()
    await settled()
    expect(mocks.screens.length).toBeGreaterThan(0)
    expect(screen.queryByText(ONLY)).toBeNull()
  })

  it('AC-19702.2: 붙어 보는 동안에는 아무 글도 보이지 않고, 늘 창구로 바로 잇는다', async () => {
    bridge.state = 'connecting'
    const { container } = await open()
    expect(container.textContent).toBe('')
    expect(mocks.useBridge).toHaveBeenCalledWith(expect.objectContaining({ route: 'direct', allowPrompt: true }))
  })
})

describe('AC-19702.3 로그인', () => {
  it('AC-20604.6: 폰을 이어 주는 쪽은 폰이 부를 때만 다른 컴퓨터와 맞춘다(저절로 맞추기는 없음)', async () => {
    await open()
    expect(mocks.screens.at(-1)).toMatchObject({ share: 'once' })
  })

  it('AC-19702.3: 화면 없이 도는 중이면 로그인이 필요하다고 알리기만 하고 자료를 읽지 않는다', async () => {
    const { container } = await open({ k: 'login' })
    expect(said[0]).toEqual({ login: 'needed', say: EMPTY_SAY })
    expect(container.textContent).toBe('')
    expect(asked()).not.toContain('bit.check')
    expect(mocks.openClaimChannel).not.toHaveBeenCalled()
    expect(mocks.screens).toHaveLength(0)
  })

  it('AC-19702.3: 보이는 창이면 시안 ②의 글과 [Google로 로그인]이 있고, 누르면 /phone-host로 돌아오는 로그인이 시작된다', async () => {
    reply = { window: true, do: [] }
    await open({ k: 'login' })
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1.textContent).toBe('이 PC에서 한 번만 로그인해 주세요.')
    expect(h1.querySelector('em')?.textContent).toBe('한 번만')
    // 앱 틀 밖이라 화면 초기화(.app-ui)를 스스로 단다
    expect(h1.closest('.app-ui')).not.toBeNull()
    expect(screen.getByText('웹앱을 닫아도 이 PC가 폰 · 태블릿과 이어져 있게 해요. 지금 쓰는 계정으로 로그인하면 이 창은 저절로 닫혀요.')).toBeTruthy()
    expect(screen.getByText('이 병원에 쓰는 PC에서만 켜 주세요.')).toBeTruthy()
    // 로그인 서버에 맡기는 주소는 지금 로그인과 똑같다. 돌아올 곳은 넘어가기 전에 적는 쿠키로 안다
    const wrote: string[] = []
    const jar = vi.spyOn(document, 'cookie', 'set').mockImplementation((text) => void wrote.push(text))
    mocks.signIn.mockImplementationOnce(async () => {
      expect(wrote).toEqual([backCookie()])
      return { error: null }
    })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Google로 로그인' })))
    jar.mockRestore()
    expect(mocks.signIn).toHaveBeenCalledExactlyOnceWith({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth/callback` } })
    expect(wrote).toHaveLength(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-19702.3: 로그인을 못 마치고 돌아왔거나 시작하지 못하면 그 번호가 보이고 다시 누를 수 있다', async () => {
    reply = { window: true, do: [] }
    await open({ k: 'login' }, true)
    expect(screen.getByRole('alert').textContent).toContain('E-AUTH-CALLBACK')
    mocks.signIn.mockResolvedValue({ error: new Error('비밀 글') })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Google로 로그인' })))
    expect(screen.getByRole('alert').textContent).toContain('E-AUTH-START')
    expect(document.body.textContent).not.toContain('비밀 글')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Google로 로그인' }).disabled).toBe(false)
  })

  it('AC-19701.3: 보이는 창에서 로그인이 끝났으면 로그인됐다고 알리고, 이어 주기는 돌리지 않고, 닫으라면 닫는다', async () => {
    reply = { window: true, do: [] }
    orders = [{ k: 'close' }]
    await open()
    expect(said[0].login).toBe('ok')
    expect(ports.close).toHaveBeenCalledTimes(1)
    expect(asked()).not.toContain('bit.check')
    expect(mocks.screens).toHaveLength(0)
  })

  it('AC-19702.3: 도는 중 로그인이 풀리면 이어 주기를 거두고 로그인이 필요하다고 알린 뒤 다시 연다', async () => {
    await open()
    expect(mocks.screens.length).toBeGreaterThan(0)
    await act(async () => mocks.authChange?.('TOKEN_REFRESHED'))
    expect(ports.reload).not.toHaveBeenCalled()
    await act(async () => mocks.authChange?.('SIGNED_OUT'))
    await settle()
    expect(screen.queryByText('청구 화면')).toBeNull()
    expect(hostSays().at(-1)).toBe('needed')
    await settle(1000)
    expect(ports.reload).toHaveBeenCalledTimes(1)
  })
})

describe('AC-19702.3 로그인을 아직 모를 때', () => {
  it('AC-19702.3: 서버에 닿지 못해 로그인을 모르면 창구에 붙지도, 로그인됐다 · 필요하다고 말하지도 않고 10초마다 다시 열어 본다', async () => {
    const { container } = await open({ k: 'unread' })
    expect(container.textContent).toBe(ONLY)
    expect(mocks.useBridge).not.toHaveBeenCalled()
    await settle(9000)
    expect(ports.reload).not.toHaveBeenCalled()
    await settle(1000)
    expect(ports.reload).toHaveBeenCalled()
  })
})

describe('AC-19702.4 쓸 수 없는 계정 · 다른 병원', () => {
  it('AC-19702.4: 문이 막힌 계정이면 그 번호를 카드에 알리고 이어 주기를 돌리지 않는다. 5분마다 다시 열어 본다', async () => {
    await open({ k: 'blocked', code: 'E-VIEW-READONLY' })
    expect(said[0]).toEqual({ login: 'ok', say: { ...EMPTY_SAY, code: 'E-VIEW-READONLY' } })
    expect(mocks.screens).toHaveLength(0)
    expect(asked()).not.toContain('bit.check')
    await settle(4 * 60_000)
    expect(ports.reload).not.toHaveBeenCalled()
    await settle(2 * 60_000)
    expect(ports.reload).toHaveBeenCalled()
  })

  it('AC-19702.4: 이 PC에 등록한 병원의 계정이 아니면(묶인 비트 표시와 다름) 이어 주기를 돌리지 않고 번호를 알린다. 기관기호 글자는 보내지 않는다', async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null })
    await open()
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('phone_host_mine', { p_bit_mark: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain('12345678')
    expect(MARK).toHaveLength(64)
    expect(mocks.screens).toHaveLength(0)
    expect(said.at(-1)).toEqual({ login: 'ok', say: { ...EMPTY_SAY, code: 'E-AUTO-OTHER-BIT' } })
  })

  it.each([
    ['등록 없음', { registered: false, steps: [{ name: 'registration', ok: false, code: 'E-BIT-NOT-REGISTERED' }] }, 'E-BIT-NOT-REGISTERED'],
    ['등록한 의원과 다른 비트', { registered: true, steps: [{ name: 'registration', ok: false, code: 'E-BIT-HOSPITAL-MISMATCH' }] }, 'E-BIT-HOSPITAL-MISMATCH'],
  ])('AC-19702.4: %s이면 청구 탭이 보이는 그 번호를 알리고, 풀리면 스스로 이어 준다', async (_, answer, code) => {
    const good = check
    check = answer
    await open()
    expect(said.at(-1)?.say.code).toBe(code)
    expect(mocks.screens).toHaveLength(0)
    check = good
    await settle(60_000)
    await settled()
    expect(mocks.screens.length).toBeGreaterThan(0)
    await settle(2000)
    expect(said.at(-1)?.say.code).toBeNull()
  })

  it('AC-19702.4: 비트가 꺼져 있는 것(등록 말고 다른 단계)은 막지 않는다: 넣을 때 도우미가 비트를 켠다', async () => {
    check = { registered: true, institutionCode: '12345678', steps: [{ name: 'find', ok: true }, { name: 'db', ok: false, code: 'E-BIT-DB-FAILED' }] }
    await open()
    expect(mocks.screens.length).toBeGreaterThan(0)
  })

  it('AC-19702.9: 관리자 계정을 거절하는 함수(note_helper_seen)로 묻지 않는다: 관리자이면서 원장인 계정도 이어 준다', async () => {
    mocks.rpc.mockImplementation(async (name: string) => (name === 'phone_host_mine' ? { data: true, error: null } : { data: null, error: { code: '42501' } }))
    await open()
    expect(mocks.screens.length).toBeGreaterThan(0)
    expect(said.at(-1)?.say.code).toBeNull()
  })

  it('AC-19702.4: 병원을 확인하지 못하면(서버에 못 닿음) 돌리지 않고 잠시 뒤 다시 본다', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: '비밀 글' } })
    await open()
    expect(mocks.screens).toHaveLength(0)
    expect(said.at(-1)?.say.code).toBe('E-PHONE-LINK')
    await settle(60_000)
    await settled()
    expect(mocks.screens.length).toBeGreaterThan(0)
  })
})

describe('AC-19702.1 · AC-19704.2 도는 중', () => {
  it('AC-19702.1: 청구 화면을 그대로 돌리고(늘 연결 표시 always), 화면에는 아무것도 보이지 않는다', async () => {
    const { container } = await open()
    const props = screenProps()
    expect(props.channel).toBe(mocks.channel)
    expect(props.helperVersion).toBe('0.34.0')
    expect(props.phone()).toMatchObject({ always: true })
    expect(screen.getByText('청구 화면').closest('[hidden]')).not.toBeNull()
    expect(container.querySelectorAll('button')).toHaveLength(0)
  })

  it('AC-19705.1: 새 도우미임을 Worker에 알려 바뀐 진료만 저장하게 한다', async () => {
    await open()
    expect(mocks.channel.tell).toHaveBeenCalledWith({ type: 'storeVisits', on: true })
  })

  it('AC-19704.2 · AC-19704.3: 이어 주기의 모습이 바뀌면 바로 알리고, 시킨 일을 이어 주기에 시킨다', async () => {
    await open()
    const link = await show()
    expect(said.at(-1)?.say.devices).toEqual([DEVICE])
    orders = [{ k: 'pair' }, { k: 'cancelPair' }, { k: 'unpair', link: LINK }, { k: 'stop' }]
    await settle(2000)
    expect(link.relay.connect).toHaveBeenCalledTimes(1)
    expect(link.relay.cancel).toHaveBeenCalledTimes(1)
    expect(link.relay.disconnect).toHaveBeenCalledExactlyOnceWith(LINK)
    expect(link.relay.stop).toHaveBeenCalledTimes(1)
  })

  describe('이어 주는 쪽이 준비되기 전에 온 [폰 연결하기]', () => {
    const NOT_YET: RelayView = { k: 'none' }
    const order = async (...list: HostOrder[]) => {
      orders = list
      await settle(2000)
    }

    it('AC-19704.2 · AC-19706.2: 병원 확인 · 화면 띄우기 · 짝 읽기 앞에 시킨 [폰 연결하기]는 들고 있다가, 준비되면 한 번 한다', async () => {
      check = { registered: false, institutionCode: null, steps: [] }
      await open()
      expect(screen.queryByText('청구 화면')).toBeNull()
      await order({ k: 'pair' })
      check = { registered: true, institutionCode: '12345678', steps: [{ name: 'find', ok: true }, { name: 'db', ok: true }, { name: 'registration', ok: true }] }
      await settle(30_000)
      await settled()
      const link = await show({ view: NOT_YET })
      expect(link.relay.connect).not.toHaveBeenCalled()
      await act(async () => screenProps().onPhone({ ...link, view: { k: 'off', code: null } }))
      expect(link.relay.connect).toHaveBeenCalledTimes(1)
      await act(async () => screenProps().onPhone({ ...link, view: { k: 'wait' } }))
      await act(async () => screenProps().onPhone({ ...link, view: ON }))
      await settle(10_000)
      expect(link.relay.connect).toHaveBeenCalledTimes(1)
    })

    it('AC-19704.2: 준비되기 전에 [취소]를 누르면 버린다', async () => {
      await open()
      const link = await show({ view: NOT_YET })
      await order({ k: 'pair' }, { k: 'cancelPair' })
      await act(async () => screenProps().onPhone({ ...link, view: { k: 'off', code: null } }))
      await settle(5000)
      expect(link.relay.connect).not.toHaveBeenCalled()
    })

    it.each<[string, () => Promise<void>]>([
      ['늘 연결 끄기', () => order({ k: 'pair' }, { k: 'signOut' })],
      ['닫기', () => order({ k: 'pair' }, { k: 'close' })],
      ['로그인이 풀림', async () => {
        await order({ k: 'pair' })
        await act(async () => mocks.authChange?.('SIGNED_OUT'))
      }],
    ])('AC-19704.2 · AC-19701.5: 준비되기 전에 %s가 오면 버린다', async (_, leave) => {
      await open()
      const link = await show({ view: NOT_YET })
      const { onPhone } = screenProps()
      await leave()
      await act(async () => onPhone({ ...link, view: { k: 'off', code: null } }))
      await settle(5000)
      expect(link.relay.connect).not.toHaveBeenCalled()
    })
  })

  it('AC-19704.2: 앞에 시킨 일이 끝나야 다음 소식에 온 일을 한다. 끝나지 않는 일이 있어도 10초 뒤에는 다음 일을 한다', async () => {
    await open()
    const link = await show()
    link.relay.connect.mockImplementationOnce(() => new Promise(() => undefined))
    orders = [{ k: 'pair' }]
    await settle(2000)
    orders = [{ k: 'unpair', link: LINK }]
    await settle(4000)
    expect(link.relay.disconnect).not.toHaveBeenCalled()
    await settle(6000)
    expect(link.relay.disconnect).toHaveBeenCalledExactlyOnceWith(LINK)
  })

  it('AC-19704.3: 청구 화면이 일하는 중이거나 이어 주기에 하던 일이 있으면 working이다(도우미가 새 판으로 바꾸기를 미룬다)', async () => {
    await open()
    const link = await show({ working: true })
    expect(said.at(-1)?.say.working).toBe(true)
    await act(async () => screenProps().onPhone({ ...link, working: false }))
    link.relay.idle.mockReturnValue(false)
    await settle(2000)
    expect(said.at(-1)?.say.working).toBe(true)
    link.relay.idle.mockReturnValue(true)
    await settle(2000)
    expect(said.at(-1)?.say.working).toBe(false)
  })

  it('AC-19702.1: 창구가 끊기면 이어 주기를 둔 채 스스로 다시 붙고, 붙으면 이어 알린다', async () => {
    const { rerender } = await open()
    bridge = { ...bridge, state: 'disconnected' }
    await act(async () => rerender(<PhoneHost door={{ k: 'ok' }} ports={ports} />))
    const before = said.length
    await settle(5000)
    expect(bridge.retry).toHaveBeenCalled()
    expect(said).toHaveLength(before)
    expect(screen.getByText('청구 화면')).toBeTruthy()
    bridge = { ...bridge, state: 'ready' }
    await act(async () => rerender(<PhoneHost door={{ k: 'ok' }} ports={ports} />))
    await settle()
    expect(said.length).toBeGreaterThan(before)
    expect(screen.queryByText(ONLY)).toBeNull()
  })

  it('AC-19701.5: 로그아웃을 시키면 이어 주기를 거두고 기기를 모두 끊고 이 자리만 로그아웃한 뒤 닫는다. 서버에 안 닿아도 닫는다', async () => {
    await open()
    await show()
    mocks.off.mockRejectedValue(new Error('끊김'))
    mocks.signOut.mockImplementation(() => new Promise(() => undefined))
    orders = [{ k: 'signOut' }, { k: 'close' }]
    await settle(2000)
    expect(screen.queryByText('청구 화면')).toBeNull()
    expect(mocks.off).toHaveBeenCalledExactlyOnceWith(LINK)
    expect(mocks.drop).toHaveBeenCalledWith('pc', LINK)
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' })
    expect(ports.close).not.toHaveBeenCalled()
    await settle(6000)
    expect(ports.close).toHaveBeenCalledTimes(1)
  })
})

describe('AC-19702.5 · AC-19702.6 스스로 다시 열기', () => {
  it('AC-19702.5: 사이트가 새 판이 되면 10분 안에 다시 연다', async () => {
    await open()
    await show()
    ports.read.mockResolvedValue(PAGE('a-2'))
    await settle(9 * 60_000)
    expect(ports.reload).toHaveBeenCalled()
  })

  it('AC-19702.5: 부르기 · 넣기 · 저장 · ERP 중이면 끝난 뒤에 연다', async () => {
    await open()
    const link = await show()
    link.relay.idle.mockReturnValue(false)
    ports.read.mockResolvedValue(PAGE('a-2'))
    await settle(20 * 60_000)
    expect(ports.reload).not.toHaveBeenCalled()
    link.relay.idle.mockReturnValue(true)
    await settle(15_000)
    expect(ports.reload).toHaveBeenCalled()
  })

  it('AC-19702.5: 폰 글을 처리한 바로 뒤(고친 글이 저장될 틈)와 창구가 끊긴 동안에는 다시 열지 않는다', async () => {
    const { rerender } = await open()
    await show()
    ports.read.mockResolvedValue(PAGE('a-2'))
    const heard = setInterval(() => screenProps().phone().heard?.(), 5000)
    await settle(12 * 60_000)
    expect(ports.reload).not.toHaveBeenCalled()
    clearInterval(heard)
    bridge = { ...bridge, state: 'disconnected' }
    await act(async () => rerender(<PhoneHost door={{ k: 'ok' }} ports={ports} />))
    await settle(60_000)
    expect(ports.reload).not.toHaveBeenCalled()
    bridge = { ...bridge, state: 'ready' }
    await act(async () => rerender(<PhoneHost door={{ k: 'ok' }} ports={ports} />))
    await settle(20_000)
    expect(ports.reload).toHaveBeenCalled()
  })

  it('AC-19702.6: 30분 동안 폰 글이 없고 환자 자료를 들고 있으면 다시 연다. 글이 오면 그때부터 다시 센다', async () => {
    await open()
    await show({ loaded: true })
    await settle(20 * 60_000)
    screenProps().phone().heard?.()
    await settle(20 * 60_000)
    expect(ports.reload).not.toHaveBeenCalled()
    await settle(11 * 60_000)
    expect(ports.reload).toHaveBeenCalled()
  })

  it('AC-19702.6: 환자 자료를 들고 있지 않으면 30분이 지나도 다시 열지 않는다', async () => {
    await open()
    await show()
    await settle(120 * 60_000)
    expect(ports.reload).not.toHaveBeenCalled()
  })

  it('AC-19702.7: console에 아무것도 쓰지 않고 주소도 바꾸지 않는다', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(console, level))
    const href = window.location.href
    await open()
    await show({ loaded: true })
    await settle(10_000)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    expect(window.location.href).toBe(href)
  })
})

describe('AC-20007.2 비트용은 지금 그대로', () => {
  it('AC-20007.2: 끊겼다 다시 붙어도 병원은 처음 한 번만 확인하고 청구 화면을 다시 띄우지 않는다', async () => {
    const { rerender } = await open()
    await show()
    const checks = () => asked().filter((cmd) => cmd === 'bit.check').length
    expect(checks()).toBe(1)
    const relayNow = screenProps()
    for (const state of ['disconnected', 'connecting', 'ready']) {
      bridge = { ...bridge, state }
      await act(async () => rerender(<PhoneHost door={{ k: 'ok' }} ports={ports} />))
      await settle()
    }
    await settle(60_000)
    expect(checks()).toBe(1)
    expect(screenProps().phone).toBe(relayNow.phone)
    expect(said.at(-1)?.say).toMatchObject({ code: null, devices: [DEVICE] })
  })
})
