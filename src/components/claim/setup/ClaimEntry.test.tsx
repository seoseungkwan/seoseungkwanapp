// @vitest-environment jsdom
// /claim 입구가 청구 화면에 도우미 판을 넘기는지(spec clinic-profile REQ-6611 AC-6611.1, design.md 13절).
// [뒤에 붙이기]는 도우미 판이 APPEND_HELPER(0.12.0) 이상일 때만 보이고 판을 모르면 숨기므로, 입구가 hello의 helperVersion을 넘겨야 한다.
// 통로(useBridge)·Worker 통로·청구 화면은 모두 가짜다. 실제 확장·도우미·Supabase에 붙지 않는다
import type { ReactNode } from 'react'
import { fireEvent, act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { ViewingProvider } from '@/components/shell/viewing'
import { DemoContext } from '@/components/demo/useDemo'
import { fakeLoopback, type LoopbackState } from '@/lib/helperLink/fakeHelper.test.data'
import { BridgeError } from '@/lib/bridge/protocol'
import type { PhoneHostState } from '@/types/bridge'
import type { PcSay, PhoneItem } from '@/types/phoneMemo'

const mocks = vi.hoisted(() => ({
  useBridge: vi.fn(),
  screenProps: [] as Record<string, unknown>[],
  channel: { worker: {}, tell: vi.fn() },
  replace: vi.fn(),
  /** 청구 Worker 통로 만들기(가짜). 처음은 늘 통로를 준다(확장 있는 PC) */
  openClaimChannel: vi.fn(),
}))
// Next처럼 같은 router를 늘 돌려준다(옮긴 주소를 본다)
const router = vi.hoisted(() => ({ replace: (href: string) => mocks.replace(href) }))
const phone = vi.hoisted(() => ({
  load: vi.fn(),
  poll: vi.fn(),
  open: vi.fn(),
  tick: undefined as (() => void) | undefined,
}))

vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('../useBridge', () => ({ useBridge: mocks.useBridge }))
vi.mock('../claimLoad', () => ({ openClaimChannel: (...args: unknown[]) => mocks.openClaimChannel(...args) }))
vi.mock('../OutsideCounts', () => ({ OutsideCounts: () => <div data-testid="outside-counts" /> }))
// 입구와 폰 화면은 그대로 두고 열쇠 · 서버 · Worker · 시계만 바꾼다.
vi.mock('@/lib/phoneLink/keys', () => ({ createPhoneKeys: () => ({ phones: async () => [await phone.load()].filter((one) => one !== null), pcs: async () => [] }) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/phoneLink/server', async (original) => ({
  ...await original<typeof import('@/lib/phoneLink/server')>(),
  createPhoneServer: () => ({
    readLink: async () => ({ state: 'on', pcSeen: new Date().toISOString() }),
    poll: phone.poll,
    send: async () => 1,
  }),
}))
vi.mock('@/workers/phoneClient', async (original) => ({
  ...await original<typeof import('@/workers/phoneClient')>(),
  createPhoneClient: () => ({
    open: phone.open,
    seal: async () => ({ iv: 'AAECAwQFBgcICQoL', body: 'Ym9keQ==' }),
    close: vi.fn(),
  }),
}))
vi.mock('@/workers/tickClient', () => ({
  createTicker: () => ({
    start(_ms: number, cb: () => void) { phone.tick = cb },
    stop() { phone.tick = undefined },
  }),
}))
vi.mock('../memoFile/MemoFileBar', () => ({
  MemoFileBar: ({ onSaved }: { onSaved: () => void }) => (
    <button type="button" onClick={onSaved}>
      메모 설정 파일 단추
    </button>
  ),
}))
vi.mock('../ClaimScreen', () => ({
  ClaimScreen: (props: Record<string, unknown>) => {
    mocks.screenProps.push(props)
    // 나눔 단추 줄은 진짜 화면처럼 받은 nav로 그린다(dx-input AC-18510.3)
    return <>{(props.nav as (steps: null) => ReactNode)(null)}<p>청구 화면</p></>
  },
}))

import { ClaimEntry } from './ClaimEntry'

const bridge = (hello: { helperVersion: string } | null, state = 'ready', helloError: string | null = null, retry = vi.fn()) => ({
  state,
  hello,
  helloError,
  helperUpdateAvailable: false,
  retry,
  call: vi.fn(),
  stream: vi.fn(),
  onProgress: vi.fn(),
})

beforeEach(() => {
  mocks.openClaimChannel.mockReset().mockImplementation(() => mocks.channel)
})
afterEach(() => {
  cleanup()
  mocks.screenProps.length = 0
  mocks.useBridge.mockReset()
  mocks.replace.mockReset()
  vi.unstubAllGlobals()
})

describe('AC-6611.1 청구 화면에 도우미 판 넘기기', () => {
  it('AC-6611.1: 연결되면 hello의 helperVersion을 청구 화면에 그대로 넘긴다([뒤에 붙이기]를 보일지 정하는 값)', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.12.0' }))
    render(<ClaimEntry />)
    expect(mocks.screenProps.at(-1)?.helperVersion).toBe('0.12.0')
    expect(mocks.screenProps.at(-1)?.channel).toBe(mocks.channel)
  })

  it('AC-6611.1: hello가 아직 없으면 판을 넘기지 않는다(판을 모르면 청구 화면이 [뒤에 붙이기]를 숨긴다)', () => {
    mocks.useBridge.mockReturnValue(bridge(null))
    render(<ClaimEntry />)
    expect(mocks.screenProps.at(-1)?.helperVersion).toBeUndefined()
  })
})

/** 청구 화면(가짜)이 마지막으로 받은 값 */
const lastScreen = () => mocks.screenProps.at(-1) as { onWorking?(working: boolean): void; reconnect?(): Promise<boolean> }
const HELLO = { helperVersion: '0.15.0' }

describe('AC-9313.1 청구에서 연결 화면으로 옮길 때 까닭을 싣는다', () => {
  it.each(['no-helper', 'update-helper', 'update-extension', 'disconnected'])('AC-9313.1: %s이면 /claim/setup?from=claim&why=그 까닭으로 옮긴다', (state) => {
    mocks.useBridge.mockReturnValue(bridge(null, state))
    render(<ClaimEntry />)
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(`/claim/setup?from=claim&why=${state}`)
  })

  it('AC-9313.1: hello가 오류 번호로 끝나 연결 중에 멈췄으면 끊김(disconnected) 까닭으로 옮긴다', () => {
    mocks.useBridge.mockReturnValue(bridge(null, 'connecting', 'E-BRIDGE-BAD-REPLY'))
    render(<ClaimEntry />)
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/claim/setup?from=claim&why=disconnected')
  })
})

describe('AC-10813.5 크롬이 도우미 연결을 막은 PC', () => {
  it('AC-10813.5: 통로가 not-allowed면 /claim/setup?from=claim&why=not-allowed로 옮긴다', () => {
    mocks.useBridge.mockReturnValue(bridge(null, 'not-allowed'))
    render(<ClaimEntry />)
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/claim/setup?from=claim&why=not-allowed')
  })
})

describe('AC-9313.2 연결 확인 중', () => {
  it('AC-9313.2: 연결을 확인하는 동안 제목 아래 "이 PC 연결을 확인하는 중…"이 보이고, 붙으면 사라진다', () => {
    mocks.useBridge.mockReturnValue(bridge(null, 'connecting'))
    const { rerender } = render(<ClaimEntry />)
    const h1 = screen.getByRole('heading', { level: 1, name: '청구' })
    const note = screen.getByText('이 PC 연결을 확인하는 중…')
    expect(h1.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(mocks.replace).not.toHaveBeenCalled()
    mocks.useBridge.mockReturnValue(bridge(HELLO))
    rerender(<ClaimEntry />)
    expect(screen.queryByText('이 PC 연결을 확인하는 중…')).toBeNull()
  })

  it('AC-9313.2: hello가 오류 번호로 끝났으면(연결 화면으로 옮김) 확인 중 글이 없다', () => {
    mocks.useBridge.mockReturnValue(bridge(null, 'connecting', 'E-BRIDGE-BAD-REPLY'))
    render(<ClaimEntry />)
    expect(screen.queryByText('이 PC 연결을 확인하는 중…')).toBeNull()
  })
})

describe('AC-9315.1 일하는 중에 도우미가 멈추면 옮기지 않는다', () => {
  it('AC-9315.1: 청구 화면이 일하는 중이라고 알린 동안 no-helper가 되면 연결 화면으로 옮기지 않고 청구 화면을 그대로 둔다. 일이 끝나도(멈춤 안내를 보는 동안) 옮기지 않는다', () => {
    mocks.useBridge.mockReturnValue(bridge(HELLO))
    const { rerender } = render(<ClaimEntry />)
    act(() => lastScreen().onWorking?.(true))
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'no-helper'))
    rerender(<ClaimEntry />)
    expect(screen.getByText('청구 화면')).toBeTruthy()
    act(() => lastScreen().onWorking?.(false))
    expect(mocks.replace).not.toHaveBeenCalled()
    expect(screen.getByText('청구 화면')).toBeTruthy()
  })

  it('AC-9315.1: 일하는 중이 아닐 때 끊기면 지금처럼 연결 화면으로 옮긴다', () => {
    mocks.useBridge.mockReturnValue(bridge(HELLO))
    const { rerender } = render(<ClaimEntry />)
    act(() => lastScreen().onWorking?.(false))
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'no-helper'))
    rerender(<ClaimEntry />)
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/claim/setup?from=claim&why=no-helper')
  })

  it('AC-9315.1: 멈춘 뒤 [다시 불러오기](reconnect)는 다시 붙기(retry)를 부르고 붙으면 참이다. 그 뒤 끊기면 다시 옮긴다', async () => {
    const retry = vi.fn()
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'ready', null, retry))
    const { rerender } = render(<ClaimEntry />)
    act(() => lastScreen().onWorking?.(true))
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'no-helper', null, retry))
    rerender(<ClaimEntry />)
    act(() => lastScreen().onWorking?.(false))

    let answer: Promise<boolean> = Promise.resolve(false)
    act(() => {
      answer = lastScreen().reconnect!()
    })
    expect(retry).toHaveBeenCalledTimes(1)
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'connecting', null, retry))
    rerender(<ClaimEntry />)
    expect(screen.getByText('청구 화면')).toBeTruthy() // 다시 붙는 동안에도 화면을 그대로 둔다
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'ready', null, retry))
    rerender(<ClaimEntry />)
    await expect(answer).resolves.toBe(true)
    expect(mocks.replace).not.toHaveBeenCalled()

    mocks.useBridge.mockReturnValue(bridge(HELLO, 'no-helper', null, retry))
    rerender(<ClaimEntry />)
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/claim/setup?from=claim&why=no-helper')
  })

  it('AC-9315.1: 다시 붙지 못하면(도우미가 아직 없음) 거짓이고 청구 화면은 멈춤 안내를 그대로 둔다', async () => {
    const retry = vi.fn()
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'ready', null, retry))
    const { rerender } = render(<ClaimEntry />)
    act(() => lastScreen().onWorking?.(true))
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'no-helper', null, retry))
    rerender(<ClaimEntry />)
    act(() => lastScreen().onWorking?.(false))
    let answer: Promise<boolean> = Promise.resolve(true)
    act(() => {
      answer = lastScreen().reconnect!()
    })
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'connecting', null, retry))
    rerender(<ClaimEntry />)
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'no-helper', null, retry))
    rerender(<ClaimEntry />)
    await expect(answer).resolves.toBe(false)
    expect(mocks.replace).not.toHaveBeenCalled()
    expect(screen.getByText('청구 화면')).toBeTruthy()
  })

  it('AC-9315.1: 붙어 있을 때 reconnect는 다시 붙지 않고 바로 참이다', async () => {
    const retry = vi.fn()
    mocks.useBridge.mockReturnValue(bridge(HELLO, 'ready', null, retry))
    render(<ClaimEntry />)
    await expect(lastScreen().reconnect!()).resolves.toBe(true)
    expect(retry).not.toHaveBeenCalled()
  })
})

// 확장 없이 바로 잇기(spec helper-direct AC-10813.2): 확장이 없으면 청구 Worker 통로는 크롬 허용(granted·옛 크롬 unknown)을 물은 뒤 만든다.
// 묻는 동안은 통로(useBridge)를 열지 않는다 — Worker 없이 열었다가 Worker를 받아 다시 열면 도우미 창구가 두 번째 연결을 바쁨으로 닫는다.
// 허용은 가짜 navigator.permissions(fakeLoopback)이고 통로·Worker 통로는 가짜다
describe('AC-10813.2 확장 없는 PC의 청구 Worker 통로', () => {
  let loopback: ReturnType<typeof fakeLoopback> | null = null
  const noExtension = (state: LoopbackState) => {
    vi.stubGlobal('chrome', undefined)
    loopback = fakeLoopback(state)
    // 확장이 없으면 허용을 알려 주기(reachable) 전에는 통로가 없다(진짜 openClaimChannel과 같은 갈래)
    mocks.openClaimChannel.mockImplementation((options?: { reachable?: boolean }) => (options?.reachable === true ? mocks.channel : null))
    return loopback
  }
  afterEach(() => {
    loopback?.restore()
    loopback = null
  })
  const workers = () => mocks.useBridge.mock.calls.map(([options]) => (options as { worker?: unknown }).worker)

  it.each<LoopbackState>(['granted', 'unsupported'])(
    'AC-10813.2 AC-18510.3: 허용이 %s(unsupported = 옛 크롬 unknown)면 답이 온 뒤 Worker 통로를 만들어 그 Worker로만 통로를 연다 — 답 전에는 통로를 열지 않고 "확인하는 중"이며 제목은 답 뒤와 같은 24px다',
    async (state) => {
      const fake = noExtension(state)
      mocks.useBridge.mockReturnValue(bridge(HELLO))
      render(<ClaimEntry />)
      expect(mocks.useBridge).not.toHaveBeenCalled()
      expect(screen.getByRole('heading', { level: 1, name: '청구' }).classList.contains('text-heading-m')).toBe(true)
      expect(screen.getByText('이 PC 연결을 확인하는 중…')).toBeTruthy()
      await waitFor(() => expect(mocks.useBridge).toHaveBeenCalled())
      expect(mocks.openClaimChannel).toHaveBeenLastCalledWith({ reachable: true })
      expect(new Set(workers())).toEqual(new Set([mocks.channel.worker]))
      expect(mocks.screenProps.at(-1)?.channel).toBe(mocks.channel)
      expect(fake.request).not.toHaveBeenCalled()
    },
  )

  it.each<LoopbackState>(['prompt', 'denied'])('AC-10813.2: 허용이 %s면 지금처럼 Worker 통로 없이 통로를 연다(Worker를 만들지 않는다)', async (state) => {
    const fake = noExtension(state)
    mocks.useBridge.mockReturnValue(bridge(null, 'no-helper'))
    render(<ClaimEntry />)
    await waitFor(() => expect(mocks.useBridge).toHaveBeenCalled())
    expect(new Set(workers())).toEqual(new Set([undefined]))
    expect(mocks.openClaimChannel.mock.calls.some(([options]) => (options as { reachable?: boolean } | undefined)?.reachable === true)).toBe(false)
    expect(fake.request).not.toHaveBeenCalled()
  })

  it('AC-10813.2·AC-013.12: 확장이 있으면 지금처럼 그 자리에서 Worker 통로를 만들어 넘기고 허용은 묻지 않는다', () => {
    vi.stubGlobal('chrome', { runtime: {} })
    loopback = fakeLoopback('granted')
    mocks.useBridge.mockReturnValue(bridge(HELLO))
    render(<ClaimEntry />)
    expect(new Set(workers())).toEqual(new Set([mocks.channel.worker]))
    expect(mocks.openClaimChannel).toHaveBeenCalledTimes(1)
    expect(mocks.openClaimChannel).toHaveBeenCalledWith()
    expect(loopback.query).not.toHaveBeenCalled()
  })
})

describe('AC-13005.1 청구 안쪽 메뉴', () => {
  it.each(['ready', 'connecting', 'busy', 'no-extension'])('AC-16203.1: %s일 때도 맨 위에 메모 설정 파일 단추가 있다', (state) => {
    mocks.useBridge.mockReturnValue(bridge(null, state))
    render(<ClaimEntry />)
    expect(screen.getByText('메모 설정 파일 단추')).toBeTruthy()
  })

  it('AC-16203.5: 메모 설정 파일을 저장하면 청구 화면에 다시 점검 신호(settingsTick)가 오른다', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.12.0' }))
    render(<ClaimEntry />)
    expect(mocks.screenProps.at(-1)?.settingsTick).toBe(0)
    fireEvent.click(screen.getByText('메모 설정 파일 단추'))
    expect(mocks.screenProps.at(-1)?.settingsTick).toBe(1)
  })

  it.each(['ready', 'connecting', 'busy', 'no-extension'])('AC-13005.1: %s일 때도 청구메모 · SAM점검 · 실사 대비 메뉴가 있다', (state) => {
    mocks.useBridge.mockReturnValue(bridge(null, state))
    render(<ClaimEntry />)
    const nav = screen.getByRole('navigation', { name: '청구 안 메뉴' })
    expect([...nav.querySelectorAll('a')].map((link) => [link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
      ['/claim', 'page'],
      ['/claim/sam', null],
      ['/claim/audit', null],
    ])
  })
})

describe('폰 청구 탭 자리 · isPhoneScreen()', () => {
  const offline = '이 PC에서는 청구 점검을 열 수 없어요'
  const counts = '다른 PC에서는 건수만 볼 수 있어요'

  function noHelper(width: number, coarse: boolean) {
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query === '(pointer: coarse)' && coarse,
    }))
    mocks.openClaimChannel.mockReturnValue(null)
    mocks.useBridge.mockReturnValue(bridge(null, 'no-extension'))
    phone.load.mockReset().mockResolvedValue(null)
    phone.tick = undefined
  }

  const entry = (viewing: boolean) => (
    <ViewingProvider viewing={viewing ? { hospitalId: 'test', name: '가상 의원' } : null}>
      <ClaimEntry />
    </ViewingProvider>
  )

  it('AC-19113.1 너비 767인 터치 화면은 폰 ① 아래에 기존 건수 안내와 OutsideCounts를 둔다', async () => {
    noHelper(767, true)
    render(<ClaimEntry />)
    const connect = await screen.findByRole('button', { name: '이 폰 연결' })
    expect(screen.getByText('폰으로 청구메모 넣기')).toBeTruthy()
    expect(screen.queryByText(offline)).toBeNull()
    expect(screen.queryByRole('link', { name: '이 PC를 비트 PC로 연결' })).toBeNull()
    const note = screen.getByText(counts)
    expect(connect.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(note.compareDocumentPosition(screen.getByTestId('outside-counts')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-19123.1 컴퓨터 같은 태블릿 모양([data-desk])이면 틀의 메뉴와 메모 설정 파일 줄을 숨긴다', async () => {
    noHelper(767, true)
    render(<ClaimEntry />)
    await screen.findByRole('button', { name: '이 폰 연결' })
    const hides = (element: Element) => element.closest('.group-has-\\[\\[data-desk\\]\\]\\/claim\\:hidden')
    expect(hides(screen.getByRole('navigation', { name: '청구 안 메뉴' }))).toBeTruthy()
    expect(hides(screen.getByRole('button', { name: '메모 설정 파일 단추' }))).toBeTruthy()
    expect(hides(screen.getByRole('button', { name: '이 폰 연결' }))).toBeNull()
    expect(screen.getByRole('navigation', { name: '청구 안 메뉴' }).closest('.group\\/claim')).toBeTruthy()
  })

  const device = (platform: string, touches: number) => {
    vi.stubGlobal('chrome', undefined)
    vi.stubGlobal('navigator', Object.create(window.navigator, {
      platform: { value: platform },
      maxTouchPoints: { value: touches },
    }))
  }

  // 큰 안드로이드 태블릿의 크롬은 'PC 화면으로 보기'가 켜져 있어 이름이 리눅스 PC로 나오고, 아이패드는 맥으로 나온다. 덮개 자판을 붙이면 터치가 첫 입력이 아니다
  it.each([
    ['안드로이드 세로', 800, 'Linux armv8l', true, 5],
    ['손가락 하나만 아는 구형', 800, 'Linux armv7l', true, 1],
    ['안드로이드 가로', 1280, 'Linux aarch64', true, 5],
    ['안드로이드 + 덮개 자판', 1280, 'Linux aarch64', false, 5],
    ['아이패드', 1024, 'MacIntel', true, 5],
  ] as const)('AC-19113.1 태블릿(%s, 너비 %i)은 통로를 열지 않고 폰 ①을 보인다', async (_, width, platform, coarse, touches) => {
    noHelper(width, coarse)
    device(platform, touches)
    mocks.openClaimChannel.mockClear()
    render(<ClaimEntry />)
    expect(await screen.findByRole('button', { name: '이 폰 연결' })).toBeTruthy()
    expect(screen.queryByText(offline)).toBeNull()
    expect(mocks.openClaimChannel).not.toHaveBeenCalled()
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  it.each([
    ['터치되는 윈도우 PC', 'Win32', 10, true],
    ['맥', 'MacIntel', 0, false],
  ] as const)('AC-19113.2 %s(넓은 화면)는 지금처럼 기존 연결 안내다', async (_, platform, touches, coarse) => {
    noHelper(1366, coarse)
    device(platform, touches)
    render(<ClaimEntry />)
    expect(await screen.findByText(offline)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '이 폰 연결' })).toBeNull()
  })

  it('AC-19113.4 체험판의 폰(좁은 터치 화면)에는 폰 화면 대신 폰 기능 전과 같은 "열 수 없어요" 안내를 둔다', async () => {
    noHelper(767, true)
    render(
      <DemoContext.Provider value={true}>
        <ClaimEntry />
      </DemoContext.Provider>,
    )
    expect(await screen.findByText(offline)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '이 폰 연결' })).toBeNull()
    expect(screen.queryByText('폰으로 청구메모 넣기')).toBeNull()
  })

  it.each<[LoopbackState, string]>([
    ['denied', 'not-allowed'],
    ['prompt', 'no-helper'],
    ['granted', 'no-helper'],
  ])('AC-19113.1 폰 크롬이 도우미 허용을 %s로 답해도 도우미 통로를 열지 않고 비트 PC 연결 화면으로 보내지 않으며 폰 ①을 보인다', async (permission, bridgeState) => {
    noHelper(412, true)
    vi.stubGlobal('chrome', undefined)
    const loopback = fakeLoopback(permission)
    // 진짜 통로라면 이 허용에서 이 상태가 된다(막힘 → not-allowed, 물을 차례 · 도우미 없음 → no-helper)
    mocks.useBridge.mockReturnValue(bridge(null, bridgeState))
    try {
      render(<ClaimEntry />)
      expect(await screen.findByRole('button', { name: '이 폰 연결' })).toBeTruthy()
      expect(mocks.replace).not.toHaveBeenCalled()
      expect(mocks.useBridge).not.toHaveBeenCalled()
      expect(mocks.openClaimChannel).not.toHaveBeenCalled()
      expect(loopback.query).not.toHaveBeenCalled()
      expect(screen.getByTestId('outside-counts')).toBeTruthy()
    } finally {
      loopback.restore()
    }
  })

  it('AC-19113.1 폰으로 연 뒤 가로로 돌려 너비가 915가 되어도 폰 화면 그대로이고 PC 안내 · 연결 단추가 나오지 않는다', async () => {
    noHelper(412, true)
    vi.stubGlobal('chrome', undefined)
    render(<ClaimEntry />)
    await screen.findByRole('button', { name: '이 폰 연결' })
    act(() => {
      vi.stubGlobal('innerWidth', 915)
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByRole('button', { name: '이 폰 연결' })).toBeTruthy()
    expect(screen.queryByText(offline)).toBeNull()
    expect(screen.queryByRole('link', { name: '이 PC를 비트 PC로 연결' })).toBeNull()
  })

  // 서버는 폰을 모른다(창 없음): 서버 그림은 '연결 확인하는 중'(보는 중이면 도우미 없는 자리)이다. 그 위에 폰이 붙어도 어긋나지 않아야 한다
  it.each([false, true])('AC-19113.1 AC-19113.3 서버 그림 위에 폰이 붙을 때(보는 중 %s) 어긋남 오류가 없고, 붙은 뒤 통로를 열지 않는다', async (viewing) => {
    vi.stubGlobal('chrome', undefined)
    mocks.openClaimChannel.mockReturnValue(null)
    mocks.useBridge.mockReturnValue(bridge(null, viewing ? 'no-extension' : 'connecting'))
    phone.load.mockReset().mockResolvedValue(null)
    phone.tick = undefined
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(entry(viewing))
    noHelper(412, true)
    vi.stubGlobal('chrome', undefined)
    mocks.openClaimChannel.mockClear()
    mocks.useBridge.mockClear()
    const recoverable = vi.fn()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    let root!: ReturnType<typeof hydrateRoot>
    try {
      await act(async () => {
        root = hydrateRoot(container, entry(viewing), { onRecoverableError: recoverable })
      })
      expect(recoverable).not.toHaveBeenCalled()
      expect(logged).not.toHaveBeenCalled()
      expect(mocks.openClaimChannel).not.toHaveBeenCalled()
      expect(mocks.useBridge).not.toHaveBeenCalled()
      expect(mocks.replace).not.toHaveBeenCalled()
      if (viewing) expect(screen.queryByRole('button', { name: '이 폰 연결' })).toBeNull()
      else expect(await screen.findByRole('button', { name: '이 폰 연결' })).toBeTruthy()
      expect(screen.getByTestId('outside-counts')).toBeTruthy()
    } finally {
      logged.mockRestore()
      await act(async () => root?.unmount())
      container.remove()
    }
  })

  it.each([
    [1280, false],
    [768, true],
    [390, false],
  ] as const)('AC-19113.2 너비 %i, 터치 %s인 PC에는 기존 연결 안내와 건수만 보인다', async (width, coarse) => {
    noHelper(width, coarse)
    render(<ClaimEntry />)
    expect(await screen.findByText(offline)).toBeTruthy()
    expect(screen.getByRole('link', { name: '이 PC를 비트 PC로 연결' }).getAttribute('href')).toBe('/claim/setup')
    expect(screen.getByText(counts)).toBeTruthy()
    expect(screen.getByTestId('outside-counts')).toBeTruthy()
    expect(screen.queryByText('폰으로 청구메모 넣기')).toBeNull()
    expect(screen.queryByRole('button', { name: '이 폰 연결' })).toBeNull()
  })

  it('AC-19113.3 같은 폰에서 관리자가 다른 의원을 보는 중에는 짝짓기 단추가 없다', async () => {
    noHelper(390, true)
    const { rerender } = render(entry(false))
    expect(await screen.findByRole('button', { name: '이 폰 연결' })).toBeTruthy()
    rerender(entry(true))
    await waitFor(() => expect(screen.queryByRole('button', { name: '이 폰 연결' })).toBeNull())
    expect(screen.queryByRole('button', { name: /^(?:\d+명 비트에 )?넣기$/ })).toBeNull()
    expect(screen.getByTestId('outside-counts')).toBeTruthy()
  })

  it('AC-19113.3 짝지은 폰에서 확인 창을 연 뒤 관리자 보기로 바뀌면 목록과 확인 창의 넣기 단추가 모두 없다', async () => {
    noHelper(390, true)
    const date = '2025-12-22'
    const item: PhoneItem = {
      id: 'a'.repeat(64), c: 'b'.repeat(64), name: '박서진', date, rx: [{ name: '초음파 유도', qty: 1, benefit: false }], dx: [],
      memo: 'Rt knee IA 시행 (초음파 유도)', only: false, on: true, warns: [], today: false, manual: false, chart: [],
    }
    phone.load.mockResolvedValue({ role: 'phone', stage: 'on', link: '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5', key: {}, sign: {} })
    const now = new Date('2025-12-23T14:13:00+09:00')
    const online = { state: 'on', otherSeen: now.toISOString(), msgs: [] }
    phone.poll.mockReset().mockResolvedValue(online)
    phone.open.mockReset()
    const reply = async (id: number, say: PcSay) => {
      phone.poll.mockResolvedValueOnce({ ...online, msgs: [{ id, iv: 'AAECAwQFBgcICQoL', body: 'Ym9keQ==' }] })
      phone.open.mockResolvedValueOnce(say)
      await act(async () => { phone.tick?.() })
    }
    vi.useFakeTimers({ toFake: ['Date'], now })
    try {
      const { rerender } = render(entry(false))
      await waitFor(() => expect(phone.poll).toHaveBeenCalled())
      await reply(2, { k: 'state', period: { from: date, to: '2025-12-23' }, institution: '12345678', ready: true })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: '12월 22일 메모 불러오기' })) })
      await reply(3, { k: 'list', day: date, items: [item], counts: { go: 1, check: 0, done: 0 } })
      fireEvent.click(screen.getByRole('button', { name: '1명 비트에 넣기' }))
      expect(screen.getByRole('button', { name: '넣기' })).toBeTruthy()
      rerender(entry(true))
      await waitFor(() => expect(screen.queryByRole('button', { name: '넣기' })).toBeNull())
      expect(screen.queryByRole('button', { name: '1명 비트에 넣기' })).toBeNull()
      expect(screen.queryByRole('button', { name: '이 폰 연결' })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

// ── phone-memo TASK-6: PC 청구 화면에 폰 카드 부품 · 넣는 중 제목 · 결과 칸의 "폰" 단추 ─────────────
describe('phone-memo PC 쪽 이음(design.md 4-4)', () => {
  type PcScreen = { phone?: unknown; onHeadline?(headline: unknown): void; onPhoneButton?(button: ReactNode | null): void }
  const pcScreen = () => mocks.screenProps.at(-1) as PcScreen

  it('AC-19115.2 도우미가 0.32.1 이상이면 청구 화면에 폰 부품을 주고, 낮거나 판을 모르면 주지 않는다', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.32.1' }))
    render(<ClaimEntry />)
    expect(typeof pcScreen().phone).toBe('function')
    cleanup()
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.31.6' }))
    render(<ClaimEntry />)
    expect(pcScreen().phone).toBeUndefined()
    cleanup()
    mocks.useBridge.mockReturnValue(bridge(null))
    render(<ClaimEntry />)
    expect(pcScreen().phone).toBeUndefined()
  })

  it('AC-19113.4 체험판이면 도우미 판이 0.32.1이어도 PC 청구 화면에 폰 부품을 주지 않는다(체험 도우미 · 체험 자료에는 폰 짝이 없다)', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.32.1' }))
    render(
      <DemoContext.Provider value={true}>
        <ClaimEntry />
      </DemoContext.Provider>,
    )
    expect(pcScreen().phone).toBeUndefined()
  })

  it('AC-19113.3 관리자가 다른 의원을 보는 중이면 PC 청구 화면에도 폰 부품을 주지 않는다', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.32.1' }))
    render(
      <ViewingProvider viewing={{ hospitalId: 'test', name: '가상 의원' }}>
        <ClaimEntry />
      </ViewingProvider>,
    )
    expect(pcScreen().phone).toBeUndefined()
  })

  it('AC-19109.5 폰에서 넣는 중이면 제목이 "폰에서 넣는 중 · {done} / {total}명"이다', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.32.1' }))
    render(<ClaimEntry />)
    act(() => pcScreen().onHeadline?.({ kind: 'phone', done: 5, total: 14 }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('폰에서 넣는 중 · 5 / 14명')
  })

  it('AC-19112.1 청구 화면이 준 "폰" 단추는 청구 안 나눔 오른쪽에 놓인다', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.32.1' }))
    render(<ClaimEntry />)
    act(() => pcScreen().onPhoneButton?.(<button type="button">폰</button>))
    expect(screen.getByRole('button', { name: '폰' })).toBeTruthy()
    act(() => pcScreen().onPhoneButton?.(null))
    expect(screen.queryByRole('button', { name: '폰' })).toBeNull()
  })
})

// ── 늘 연결(specs/phone-always REQ-19701 · AC-19704.1): 카드가 먼저 도우미에게 켜졌는지 묻는다 ─────────────
describe('늘 연결과 청구 탭', () => {
  type PcScreen = { phone?: unknown; always?: { host: PhoneHostState; act: unknown }; share?: 'poll' | 'once' }
  const pcScreen = () => mocks.screenProps.at(-1) as PcScreen
  const OFF: PhoneHostState = { on: false, phase: 'off', say: null, age: null, code: null }
  const ON: PhoneHostState = { on: true, phase: 'up', say: null, age: 0, code: null }
  function helper(helperVersion: string, answer: () => Promise<PhoneHostState>) {
    const call = vi.fn((cmd: string, args: unknown) => (cmd === 'phone.host' && (args as { do: string }).do === 'state' ? answer() : Promise.reject(new BridgeError('E-HELPER-UNKNOWN-COMMAND'))))
    mocks.useBridge.mockReturnValue({ ...bridge({ helperVersion }), call })
    return call
  }

  it('AC-19701.7: 옛 도우미(0.33.0) · 체험판 · 관리자 보는 중이면 묻지 않고, [늘 연결 켜기]를 그릴 것도 주지 않는다', () => {
    const old = helper('0.33.0', async () => OFF)
    render(<ClaimEntry />)
    expect(old).not.toHaveBeenCalled()
    expect(typeof pcScreen().phone).toBe('function')
    expect(pcScreen().always).toBeUndefined()
    cleanup()
    const call = helper('0.34.0', async () => OFF)
    render(<DemoContext.Provider value={true}><ClaimEntry /></DemoContext.Provider>)
    expect(pcScreen().always).toBeUndefined()
    cleanup()
    render(<ViewingProvider viewing={{ hospitalId: 'test', name: '가상 의원' }}><ClaimEntry /></ViewingProvider>)
    expect(pcScreen().always).toBeUndefined()
    expect(call).not.toHaveBeenCalled()
  })

  it('AC-20604.4 · AC-20605.3: 병원 PC의 청구 화면만 다른 컴퓨터와 맞춘다. 체험판 · 관리자가 다른 의원을 보는 중에는 맞추지 않는다', () => {
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.32.1' }))
    render(<ClaimEntry />)
    expect(pcScreen().share).toBe('poll')
    cleanup()
    render(<DemoContext.Provider value={true}><ClaimEntry /></DemoContext.Provider>)
    expect(pcScreen().share).toBeUndefined()
    cleanup()
    render(<ViewingProvider viewing={{ hospitalId: 'test', name: '가상 의원' }}><ClaimEntry /></ViewingProvider>)
    expect(pcScreen().share).toBeUndefined()
  })

  it('AC-20701.5 · AC-20702.1: 병원 PC의 청구 화면만 저절로 점검한다. 체험판 · 관리자가 다른 의원을 보는 중에는 하지 않고, 제목은 청구 화면이 알린 것을 쓴다', () => {
    type Morning = PcScreen & { morning?: unknown; onHeadline(headline: unknown): void }
    mocks.useBridge.mockReturnValue(bridge({ helperVersion: '0.32.1' }))
    render(<ClaimEntry />)
    expect((pcScreen() as Morning).morning).toEqual({ mode: 'tab' })
    const title = () => screen.getByRole('heading', { level: 1 }).textContent
    for (const [state, text] of [['done', '어제 점검이 끝났어요'], ['run', '어제 점검을 하고 있어요'], ['off', '어제 점검을 아직 못 했어요']] as const) {
      act(() => (pcScreen() as Morning).onHeadline({ kind: 'morning', state, days: '어제' }))
      expect(title()).toBe(text)
    }
    act(() => (pcScreen() as Morning).onHeadline({ kind: 'morning', state: 'done', days: '12/18 (금) ~ 12/19 (토)' }))
    expect(title()).toBe('12/18 (금) ~ 12/19 (토) 점검이 끝났어요')
    cleanup()
    render(<DemoContext.Provider value={true}><ClaimEntry /></DemoContext.Provider>)
    expect((pcScreen() as Morning).morning).toBeUndefined()
    cleanup()
    render(<ViewingProvider viewing={{ hospitalId: 'test', name: '가상 의원' }}><ClaimEntry /></ViewingProvider>)
    expect((pcScreen() as Morning).morning).toBeUndefined()
  })

  it('AC-19701.1: 새 도우미가 꺼져 있다고 답하면 지금처럼 이어 주는 부품과 함께 켤 수 있다고 알린다. 답 전에는 이어 주지 않는다', async () => {
    let answer!: (state: PhoneHostState) => void
    helper('0.34.0', () => new Promise((resolve) => (answer = resolve)))
    render(<ClaimEntry />)
    expect(pcScreen().phone).toBeUndefined()
    expect(pcScreen().always).toBeUndefined()
    await act(async () => answer(OFF))
    expect(typeof pcScreen().phone).toBe('function')
    expect(pcScreen().always?.host).toEqual(OFF)
  })

  it('AC-19704.1: 켜져 있으면 청구 탭은 이어 주기를 돌리지 않고(부품 없음) 도우미가 알린 모습만 준다', async () => {
    helper('0.34.0', async () => ON)
    render(<ClaimEntry />)
    await waitFor(() => expect(pcScreen().always?.host).toEqual(ON))
    expect(pcScreen().phone).toBeUndefined()
  })

  it('AC-19701.7: 명령을 모른다고 답하면(확장으로 이은 옛 길) 지금 카드 그대로다', async () => {
    helper('0.34.0', () => Promise.reject(new BridgeError('E-HELPER-UNKNOWN-COMMAND')))
    render(<ClaimEntry />)
    await waitFor(() => expect(typeof pcScreen().phone).toBe('function'))
    expect(pcScreen().always).toBeUndefined()
  })
})
