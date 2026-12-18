// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { fakeLoopback } from '@/lib/helperLink/fakeHelper.test.data'
import type { RevisitPlan } from '@/types/revisit'
import { RUNS_READ, RevisitAuto, START_DELAY_MS, TICK_MS } from './RevisitAuto'

// 저절로 넣기 부품(spec revisit-sync REQ-9710 · design.md 3-7, TASK-13). 앱 틀이 props 없이 늘 그리고 아무것도 그리지 않는다.
// 저장 층 · 처방 묶음 · 통로 입구(connectScreenBridge) · Worker를 가짜로 바꾸고 진짜 deps 잇기 · 보는 중 · 멈춤만 본다(한 차례 판단은 revisitAuto.test.ts).
// 차례 판단과 부품은 한 파일(RevisitAuto.tsx)이다 — 대소문자만 다른 revisitAuto.ts를 두면 윈도우에서 같은 파일로 풀린다
// 진짜 Supabase · 도우미 · 리비짓에 붙지 않는다. 값은 모두 지어낸 것이다

const storage = vi.hoisted(() => ({
  loadRevisitPlan: vi.fn(),
  listRevisitRuns: vi.fn(),
  claimRevisitRun: vi.fn(),
  reportRevisitRun: vi.fn(),
}))
vi.mock('@/lib/storage/revisitSync', () => storage)
const groups = vi.hoisted(() => ({ listStatsRxGroups: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => groups)
const sink = vi.hoisted(() => ({ connectScreenBridge: vi.fn() }))
vi.mock('@/lib/bridge/workerSink', () => sink)

const T = '2026-12-01'
const PC = 'a1b2c3d4e5f60718'
const NOW = new Date('2026-12-01T09:00:00+09:00')
const VIEW_KEY = '33333333-3333-4333-8333-333333333333'

function plan(over: Partial<RevisitPlan> = {}): RevisitPlan {
  return {
    enabled: true,
    autoOn: true,
    firstOpenOn: true,
    eveningOn: true,
    eveningAt: '19:30',
    pcTag: PC,
    revisitHospital: 4321,
    testedAt: '2026-12-01T08:40:00+09:00',
    stopError: null,
    stopAt: null,
    throughDay: '2026-11-29',
    firstFrom: '2025-11-29',
    firstTo: '2026-11-28',
    firstState: 'done',
    firstPausedOn: null,
    firstFinishedAt: '2026-11-28T10:00:00+09:00',
    today: T,
    tags: [],
    ...over,
  }
}

/** 가짜 Worker 생성자(만든 주소 · 선택을 적는다) */
class FakeWorker {
  static made: FakeWorker[] = []
  url: string
  options: unknown
  postMessage = vi.fn()
  addEventListener = vi.fn()
  removeEventListener = vi.fn()
  terminate = vi.fn()
  constructor(url: URL | string, options?: unknown) {
    this.url = String(url)
    this.options = options
    FakeWorker.made.push(this)
  }
}

let cookie = ''
const runtime = { connect: vi.fn() }

beforeEach(() => {
  cookie = ''
  FakeWorker.made = []
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => cookie, set: () => {} })
  vi.stubGlobal('chrome', { runtime })
  vi.stubGlobal('Worker', FakeWorker)
  storage.loadRevisitPlan.mockResolvedValue(null)
  storage.listRevisitRuns.mockResolvedValue([])
  storage.claimRevisitRun.mockResolvedValue(null)
  storage.reportRevisitRun.mockResolvedValue(undefined)
  groups.listStatsRxGroups.mockResolvedValue([])
  sink.connectScreenBridge.mockImplementation(() => ({
    hello: vi.fn(async () => ({ state: 'no-helper', helperUpdateAvailable: false })),
    call: vi.fn(),
    stream: vi.fn(),
    close: vi.fn(),
  }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('RevisitAuto 부품 (AC-9710.1 · AC-9710.6)', () => {
  it('AC-9710.6: 아무것도 그리지 않고, 15초 뒤 · 30초마다 서버 계획을 읽는다(꺼짐이면 통로를 열지 않는다)', async () => {
    vi.useFakeTimers({ now: NOW })
    const { container } = render(<RevisitAuto />)
    expect(container.innerHTML).toBe('')
    await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS - 1))
    expect(storage.loadRevisitPlan).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(storage.loadRevisitPlan).toHaveBeenCalledTimes(1)
    await act(() => vi.advanceTimersByTimeAsync(TICK_MS))
    expect(storage.loadRevisitPlan).toHaveBeenCalledTimes(2)
    expect(sink.connectScreenBridge).not.toHaveBeenCalled()
    expect(FakeWorker.made).toHaveLength(0)
    expect(container.innerHTML).toBe('')
  })

  it('AC-9710.3: 할 일이 있으면 기록 20줄을 읽고, 새 revisit Worker와 그 Worker를 붙인 통로(chrome.runtime)를 함께 연다. 도우미가 없으면 잡지 않고 닫는다', async () => {
    vi.useFakeTimers({ now: NOW })
    storage.loadRevisitPlan.mockResolvedValue(plan())
    const { container } = render(<RevisitAuto />)
    await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS))
    expect(storage.listRevisitRuns).toHaveBeenCalledWith(RUNS_READ)
    expect(FakeWorker.made).toHaveLength(1)
    // 시험 도구(Vite)는 Worker 주소 뒤에 ?worker_file…을 붙인다
    expect(FakeWorker.made[0].url).toMatch(/\/src\/workers\/revisit\.worker\.ts(\?|$)/)
    expect(FakeWorker.made[0].options).toEqual({ type: 'module' })
    // 뒤에서 도는 일이라 '다른 창'이면 다시 붙지 않는다(specs/bridge-busy AC-16102.3)
    expect(sink.connectScreenBridge).toHaveBeenCalledWith({ runtime, worker: FakeWorker.made[0], allowPrompt: false, retryBusy: false })
    expect(storage.claimRevisitRun).not.toHaveBeenCalled()
    expect(FakeWorker.made[0].terminate).toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })

  it('AC-9710.1: 탭이 숨어 있어도 돈다(크롬이 비트 창 뒤에 있어도 저녁 넣기)', async () => {
    vi.useFakeTimers({ now: NOW })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      render(<RevisitAuto />)
      await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS))
      expect(storage.loadRevisitPlan).toHaveBeenCalledTimes(1)
    } finally {
      Reflect.deleteProperty(document, 'visibilityState')
    }
  })

  it('AC-9710.1: 보는 중(ViewingProvider)이면 아무 일도 하지 않는다', async () => {
    vi.useFakeTimers({ now: NOW })
    render(
      <ViewingProvider viewing={{ hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라의원' }}>
        <RevisitAuto />
      </ViewingProvider>,
    )
    await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS + TICK_MS * 2))
    expect(storage.loadRevisitPlan).not.toHaveBeenCalled()
  })

  it('AC-9710.1: 보기 쿠키가 있으면(앱 틀 뿌리라 ViewingProvider 밖이어도) 아무 일도 하지 않는다', async () => {
    vi.useFakeTimers({ now: NOW })
    cookie = `ssk_view=${VIEW_KEY}`
    render(<RevisitAuto />)
    await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS + TICK_MS * 2))
    expect(storage.loadRevisitPlan).not.toHaveBeenCalled()
  })

  it('AC-9710.1: 확장 통로가 없는 브라우저(비트 PC 아님)면 서버 계획도 읽지 않는다', async () => {
    vi.useFakeTimers({ now: NOW })
    vi.stubGlobal('chrome', undefined)
    render(<RevisitAuto />)
    await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS + TICK_MS * 2))
    expect(storage.loadRevisitPlan).not.toHaveBeenCalled()
  })

  it('AC-10804.5: 확장이 없고 크롬 허용이 granted면 계획을 읽고, 새 revisit Worker를 붙인 통로를 바로 잇기로 연다(크롬 허용은 묻지 않음)', async () => {
    vi.useFakeTimers({ now: NOW })
    vi.stubGlobal('chrome', undefined)
    const loopback = fakeLoopback('granted')
    try {
      storage.loadRevisitPlan.mockResolvedValue(plan())
      render(<RevisitAuto />)
      await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS))
      expect(storage.loadRevisitPlan).toHaveBeenCalledTimes(1)
      expect(FakeWorker.made).toHaveLength(1)
      expect(sink.connectScreenBridge).toHaveBeenCalledWith({
        runtime: undefined,
        worker: FakeWorker.made[0],
        direct: 'granted',
        allowPrompt: false,
        retryBusy: false,
      })
      expect(loopback.request).not.toHaveBeenCalled()
    } finally {
      loopback.restore()
    }
  })

  it.each(['prompt', 'denied'] as const)('AC-10804.5: 확장이 없고 크롬 허용이 %s면 서버 계획도 읽지 않는다(뒤에서 크롬 묻는 창을 띄우지 않음)', async (state) => {
    vi.useFakeTimers({ now: NOW })
    vi.stubGlobal('chrome', undefined)
    const loopback = fakeLoopback(state)
    try {
      render(<RevisitAuto />)
      await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS + TICK_MS * 2))
      expect(storage.loadRevisitPlan).not.toHaveBeenCalled()
      expect(sink.connectScreenBridge).not.toHaveBeenCalled()
    } finally {
      loopback.restore()
    }
  })

  it('AC-9710.6: 떠나면(앱 틀을 벗어남 · 로그아웃) 더 깨지 않는다', async () => {
    vi.useFakeTimers({ now: NOW })
    const { unmount } = render(<RevisitAuto />)
    await act(() => vi.advanceTimersByTimeAsync(START_DELAY_MS))
    expect(storage.loadRevisitPlan).toHaveBeenCalledTimes(1)
    unmount()
    await act(() => vi.advanceTimersByTimeAsync(TICK_MS * 3))
    expect(storage.loadRevisitPlan).toHaveBeenCalledTimes(1)
  })
})
