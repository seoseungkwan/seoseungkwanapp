// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { askLane } from '@/components/shell/openTabs'
import { enterScreen, leaveScreen, wantsLane } from '../bitLane'
import type { KeptClaim } from '../claimLoad'
import { ClaimMorning } from './ClaimMorning'
import { readMemo, writeDay, writeUsed } from './memo'
import type { MorningEnd } from './useMorning'

// 앱 틀의 저절로 점검(specs/claim-morning AC-20701.3 ~ .5 · .8). 숨은 청구 화면 · 도우미 통로는 가짜이고 비트 통로 차례(bitLane)는 진짜다

type Hidden = { call: unknown; stream: unknown; helperVersion: string; share: string; morning: { mode: string; onEnd(how: MorningEnd): void } }
const fake = vi.hoisted(() => ({
  path: '/dashboard',
  user: 'user-1' as string | null,
  on: true as boolean | 'fail',
  reach: true,
  hello: { state: 'ready', helperVersion: '0.34.1' } as object,
  bit: true,
  kept: null as unknown,
  inputBusy: false,
  opened: [] as { closed: boolean }[],
  shown: null as unknown,
  crash: false,
  log: [] as string[],
}))
vi.mock('next/navigation', () => ({ usePathname: () => fake.path }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { getSession: async () => ({ data: { session: fake.user ? { user: { id: fake.user } } : null }, error: null }) } }) }))
vi.mock('@/lib/storage/claimMorning', () => ({
  readMorningOn: async () => {
    if (fake.on === 'fail') throw new Error('x')
    return fake.on
  },
}))
vi.mock('@/lib/helperLink/connect', () => ({
  canReachHelper: async () => fake.reach,
  openHelper: (options: object) => {
    expect(options).toMatchObject({ allowPrompt: false, retryBusy: false, worker: 'worker' })
    const lane = {
      closed: false,
      hello: async () => fake.hello,
      call: async () => ({ steps: [{ ok: fake.bit }], registered: true }),
      stream: async () => ({}),
      close: () => {
        if (!lane.closed) fake.log.push('close')
        lane.closed = true
      },
    }
    fake.opened.push(lane)
    return lane
  },
}))
vi.mock('../claimLoad', () => ({ openClaimChannel: () => ({ worker: 'worker', kept: () => fake.kept, inputBusy: () => fake.inputBusy, tell: vi.fn() }) }))
vi.mock('../ClaimScreen', async () => {
  const { useEffect } = await import('react')
  return {
    ClaimScreen: (props: object) => {
      if (fake.crash) throw new Error('그리다 멈춤')
      fake.shown = props
      useEffect(
        () => () => {
          fake.shown = null
          fake.log.push('gone')
        },
        [],
      )
      return null
    },
  }
})

const today = '2026-12-25'
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const hidden = () => fake.shown as Hidden | null
const end = (how: MorningEnd) => act(async () => hidden()!.morning.onEnd(how))
const locks = { held: false, wait: null as (() => void) | null }
/** 창 사이 채널의 가짜: 같은 이름의 다른 채널에 바로 간다 */
class Tabs {
  static all = new Set<Tabs>()
  onmessage: ((event: { data: unknown }) => void) | null = null
  constructor(readonly name: string) {
    Tabs.all.add(this)
  }
  postMessage(data: unknown) {
    for (const other of [...Tabs.all]) if (other !== this && other.name === this.name) other.onmessage?.({ data })
  }
  close() {
    Tabs.all.delete(this)
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-25T08:30:00+09:00') })
  localStorage.clear()
  Object.assign(fake, { path: '/dashboard', user: 'user-1', on: true, reach: true, hello: { state: 'ready', helperVersion: '0.34.1' }, bit: true, kept: null, inputBusy: false, opened: [], shown: null, crash: false, log: [] })
  Object.assign(locks, { held: false, wait: null })
  Tabs.all.clear()
  vi.stubGlobal('BroadcastChannel', Tabs)
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (name: string, options: object, work: (lock: unknown) => unknown) => (expect([name, options]).toEqual(['ssk-claim-morning', { ifAvailable: true }]), locks.wait?.(), work(locks.held ? null : {})) } })
  writeUsed('user-1', '2026-12-24')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('앱을 열면 뒤에서 한 번', () => {
  it('AC-20701.3: 8초 뒤 숨은 청구 화면으로 점검하고, 끝나면 통로를 닫고 그날은 다시 하지 않는다', async () => {
    const { container } = render(<ClaimMorning />)
    await tick(7_900)
    expect(fake.opened).toHaveLength(0)
    await tick(200)
    expect(hidden()).toMatchObject({ helperVersion: '0.34.1', share: 'once', morning: { mode: 'quiet' } })
    expect(container.innerHTML).toBe('')
    writeDay('user-1', today, { done: true, from: '2026-12-24', to: '2026-12-24', fix: 3 })
    await end('done')
    expect(fake.log).toEqual(['close', 'gone'])
    expect(enterScreen(vi.fn())).toBe(true) // 통로 차례를 놓았다
    leaveScreen()
    await tick(60 * 60_000)
    expect(fake.opened).toHaveLength(1)
    expect(readMemo('user-1').tries).toBeUndefined()
  })

  it('AC-20701.3: 14일 안에 청구 탭을 쓴 적이 없거나, 다른 창이 하는 중이거나, 꺼 두었거나, 설정을 못 읽으면 하지 않는다', async () => {
    const quiet = async () => {
      render(<ClaimMorning />)
      await tick(10 * 60_000)
      cleanup()
      expect(fake.opened).toHaveLength(0)
    }
    localStorage.clear()
    await quiet()
    writeUsed('user-1', '2026-12-10')
    await quiet()
    writeUsed('user-1', '2026-12-24')
    locks.held = true
    await quiet()
    locks.held = false
    for (const on of [false, 'fail'] as const) {
      fake.on = on
      await quiet()
    }
    fake.on = true
    writeDay('user-1', today, { off: true })
    await quiet()
  })

  it('AC-20701.5: 도우미에 닿지 않는 PC · 체험판 · 로그인을 모르면 붙지 않는다', async () => {
    fake.reach = false
    render(<ClaimMorning />)
    await tick(10 * 60_000)
    cleanup()
    fake.reach = true
    render(
      <DemoContext.Provider value={true}>
        <ClaimMorning />
      </DemoContext.Provider>,
    )
    await tick(10 * 60_000)
    cleanup()
    fake.user = null
    render(<ClaimMorning />)
    await tick(10 * 60_000)
    expect(fake.opened).toHaveLength(0)
  })

  it('AC-20701.2: 청구 탭에서는 앱 틀이 하지 않는다(그 화면이 스스로 한다). 다른 탭으로 옮기면 5초 뒤 이어서 한다', async () => {
    fake.path = '/claim'
    const { rerender } = render(<ClaimMorning />)
    await tick(10 * 60_000)
    expect(fake.opened).toHaveLength(0)
    fake.path = '/contacts'
    rerender(<ClaimMorning />)
    await tick(5_100)
    expect(hidden()).not.toBeNull()
  })

  it('AC-20701.3: 도우미나 비트가 아직 준비되지 않았으면 통로만 놓고 5분 뒤 다시 본다(하루 다섯 번에 세지 않는다)', async () => {
    fake.hello = { state: 'no-helper' }
    render(<ClaimMorning />)
    await tick(8_100)
    expect(fake.opened[0].closed).toBe(true)
    fake.hello = { state: 'ready', helperVersion: '0.34.1' }
    fake.bit = false
    await tick(5 * 60_000)
    expect(fake.opened).toHaveLength(2)
    expect(hidden()).toBeNull()
    fake.bit = true
    await tick(5 * 60_000)
    expect(hidden()).not.toBeNull()
    expect(readMemo('user-1').tries).toBeUndefined()
  })
})

describe('비키기와 다시 하기', () => {
  it('AC-20701.4: 점검하는 동안 통로를 바란다고 알려 쉬던 화면이 스스로 깨지 않게 하고, 끝나면 거둔다', async () => {
    render(<ClaimMorning />)
    await tick(8_100)
    expect(wantsLane()).toBe(true)
    await end('failed')
    expect(wantsLane()).toBe(false)
  })

  it('AC-20701.4: 같은 브라우저의 다른 창이 비트에 붙으려 하면 비킨다', async () => {
    render(<ClaimMorning />)
    await tick(8_100)
    await act(async () => askLane())
    expect(fake.log).toEqual(['close', 'gone'])
    expect(readMemo('user-1').tries).toBe(1)
    fake.hello = { state: 'busy' }
    await tick(5_100)
    expect(fake.opened).toHaveLength(2)
    expect(hidden()).toBeNull()
    expect(wantsLane()).toBe(false)
  })

  it('AC-20701.4: 점검 중에 청구 탭을 열면 비키고 더 바라지 않는다(그 화면이 스스로 한다)', async () => {
    const { rerender } = render(<ClaimMorning />)
    await tick(8_100)
    const onFree = vi.fn()
    fake.path = '/claim'
    act(() => void enterScreen(onFree))
    rerender(<ClaimMorning />)
    await tick(0)
    expect(onFree).toHaveBeenCalled()
    expect(wantsLane()).toBe(false)
    leaveScreen(onFree)
  })

  it('AC-20701.3: 차례를 기다리는 사이 다른 창이 끝냈거나 사람이 멈췄으면 하지 않는다', async () => {
    locks.wait = () => writeDay('user-1', today, { done: true })
    render(<ClaimMorning />)
    await tick(8_100)
    expect(fake.opened).toHaveLength(0)
  })

  it('AC-20701.4: 비트를 쓰는 화면이 오면 통로를 닫고 숨은 화면을 내린 뒤 차례를 넘기고, 통로가 비면 처음부터 다시 한다', async () => {
    render(<ClaimMorning />)
    await tick(8_100)
    const onFree = vi.fn(() => void fake.log.push('screen'))
    act(() => expect(enterScreen(onFree)).toBe(false))
    await tick(0)
    expect(fake.log).toEqual(['close', 'gone', 'screen'])
    expect(readMemo('user-1').tries).toBe(1)
    await tick(30 * 60_000)
    expect(fake.opened).toHaveLength(1)
    act(() => leaveScreen(onFree))
    await tick(5_100)
    expect(fake.opened).toHaveLength(2)
    expect(hidden()).not.toBeNull()
  })

  it('AC-20701.4: 못 했거나 비킨 것을 더해 다섯 번이면 그날은 그만둔다', async () => {
    render(<ClaimMorning />)
    await tick(8_100)
    for (let n = 1; n <= 5; n++) {
      await end('failed')
      expect(readMemo('user-1').tries).toBe(n)
      await tick(5 * 60_000)
    }
    expect(fake.opened).toHaveLength(5)
  })

  it('AC-20701.4: 끝을 적은 뒤에 비키면 세지 않고 다시 하지 않는다', async () => {
    render(<ClaimMorning />)
    await tick(8_100)
    writeDay('user-1', today, { done: true, fix: 0 })
    const onFree = vi.fn()
    act(() => void enterScreen(onFree))
    await tick(0)
    act(() => leaveScreen(onFree))
    await tick(10 * 60_000)
    expect(fake.opened).toHaveLength(1)
    expect(readMemo('user-1').tries).toBeUndefined()
  })

  it('AC-20701.4: 숨은 화면이 그리다 멈추거나 끝이 오지 않아도 앱은 그대로이고 통로를 놓는다', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    fake.crash = true
    render(<ClaimMorning />)
    await tick(8_100)
    expect(fake.opened[0].closed).toBe(true)
    fake.crash = false
    error.mockRestore()
    await tick(5 * 60_000)
    expect(hidden()).not.toBeNull()
    await tick(15 * 60_000)
    expect(fake.opened[1].closed).toBe(true)
    expect(readMemo('user-1').tries).toBeGreaterThanOrEqual(2)
  })

  it('AC-20701.4: 앱 틀이 사라지면 통로를 닫고 차례를 놓는다', async () => {
    const { unmount } = render(<ClaimMorning />)
    await tick(8_100)
    unmount()
    expect(fake.opened[0].closed).toBe(true)
    await tick(0)
    expect(enterScreen(vi.fn())).toBe(true)
    leaveScreen()
  })
})

describe('켜 둔 채 날이 바뀜 · 남은 결과', () => {
  it('AC-20701.8: 5분마다 보다가 새 날이면 다시 한다. 어제 만든 결과가 남아 있어도 한다', async () => {
    writeDay('user-1', today, { done: true, fix: 1 })
    render(<ClaimMorning />)
    await tick(10 * 60_000)
    expect(fake.opened).toHaveLength(0)
    fake.kept = { result: { at: new Date('2026-12-25T08:40:00+09:00') } } as KeptClaim
    vi.setSystemTime(new Date('2026-12-26T08:30:00+09:00'))
    await tick(5 * 60_000)
    expect(hidden()).not.toBeNull()
  })

  it('AC-20701.8: 오늘 만든 결과가 남아 있거나 비트에 넣는 중이면 하지 않는다', async () => {
    fake.kept = { result: { at: new Date('2026-12-25T08:20:00+09:00') } } as KeptClaim
    render(<ClaimMorning />)
    await tick(10 * 60_000)
    expect(fake.opened).toHaveLength(0)
    fake.kept = null
    fake.inputBusy = true
    await tick(5 * 60_000)
    expect(fake.opened).toHaveLength(0)
    fake.inputBusy = false
    await tick(5 * 60_000)
    expect(fake.opened).toHaveLength(1)
  })
})
