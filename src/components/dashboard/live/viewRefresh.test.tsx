// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VIEW_REFRESH_MS } from '@/components/dashboard/live/useViewRefresh'
import { LiveDashboard } from '@/components/dashboard/summary/LiveDashboard'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { AdminViewError, readViewedHospital } from '@/lib/auth/adminView'
import { readDays } from '@/lib/storage/stats'
import type { DayPayload } from '@/types/payload'

// 보는 중 대시보드는 5분마다 저장된 숫자를 다시 읽는다 (specs/quiet-upload AC-18208.5). 저장 코드 · 비트 읽기는 가짜이고 의원 이름 · 숫자는 지어낸 값이다
vi.mock('@/lib/storage/stats', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/stats')>()), readDays: vi.fn() }))
vi.mock('@/lib/auth/adminView', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/auth/adminView')>()), readViewedHospital: vi.fn() }))
vi.mock('@/lib/storage/dashDays', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/dashDays')>()), withDashDays: (_: unknown, read: Promise<unknown>) => read }))
vi.mock('@/components/dashboard/live/rxGroups', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/components/dashboard/live/rxGroups')>()), readDashboardGroups: vi.fn(async () => ({ lines: [], defs: [] })) }))
vi.mock('@/components/dashboard/live/readBitDays', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/components/dashboard/live/readBitDays')>()), readBitDays: vi.fn(() => new Promise(() => {})) }))
vi.mock('@/components/dashboard/warranty/useWarrantySoon', () => ({ useWarrantySoon: () => [] }))
vi.mock('@/components/dashboard/notices/RuleAlert', () => ({ RuleAlert: () => null }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn(async () => ({ categories: [], items: [] })) }))

const TODAY = '2026-11-02'
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
const day = (ymd: string, newPatients: number, returning: number, partial = false): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial,
  totals: { patients: newPatients + returning, newPatients, returning, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: newPatients, within7: 0, within14: 0 },
})
type SavedResult = Awaited<ReturnType<typeof readDays>>
let returning = 3
let todayRow = true
const reload = vi.fn()
const saved = (): SavedResult => ({ rows: [day('2026-10-26', 7, 60), ...(todayRow ? [day(TODAY, 2, returning, true)] : [])], dropped: 0, latest: { at: '2026-11-02T03:05:00Z', source: 'bit' }, fromFile: false })
const draw = (viewing: Viewing | null) =>
  render(
    <ViewingProvider viewing={viewing}>
      <LiveDashboard today={TODAY} />
    </ViewingProvider>,
  )
const settle = () =>
  act(async () => {
    for (let i = 0; i < 40; i += 1) await Promise.resolve()
  })
const wait = async (ms: number) => {
  act(() => void vi.advanceTimersByTime(ms))
  await settle()
}
const reads = () => vi.mocked(readDays).mock.calls.filter(([range]) => range.to === TODAY).length
let shown: DocumentVisibilityState = 'visible'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-11-02T06:42:00Z'))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ report: null, stale: false, usage: { calls: 0, tokens: 0, costMicroUsd: 0 } }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  returning = 3
  todayRow = true
  shown = 'visible'
  reload.mockReset()
  vi.stubGlobal('location', { ...window.location, reload })
  vi.mocked(readViewedHospital).mockReset()
  vi.mocked(readViewedHospital).mockResolvedValue(VIEWING.hospitalId)
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => shown })
  vi.mocked(readDays).mockReset()
  vi.mocked(readDays).mockImplementation(async () => saved())
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(document, 'visibilityState')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('보는 중 대시보드 다시 읽기', () => {
  it('AC-18208.5: 다른 의원을 보는 중이면 5분마다 다시 읽어 새 숫자를 보이고, 떠나면 멈춘다', async () => {
    expect(VIEW_REFRESH_MS).toBe(5 * 60_000)
    const { unmount } = draw(VIEWING)
    await settle()
    expect(screen.getByText('오늘 지금까지 환자 5명이 왔습니다.')).toBeTruthy()
    returning = 9
    await wait(VIEW_REFRESH_MS - 1)
    expect(reads()).toBe(1)
    await wait(1)
    expect(reads()).toBe(2)
    expect(screen.getByText('오늘 지금까지 환자 11명이 왔습니다.')).toBeTruthy()
    unmount()
    await wait(VIEW_REFRESH_MS * 3)
    expect(reads()).toBe(2)
  })

  it('AC-18208.5: 저절로 읽다 실패하면 앞 숫자를 그대로 두고 오류 글도 단추 글자 바뀜도 없다', async () => {
    const { container } = draw(VIEWING)
    await settle()
    const before = container.innerHTML
    vi.mocked(readDays).mockRejectedValueOnce(new Error('끊김'))
    act(() => void vi.advanceTimersByTime(VIEW_REFRESH_MS))
    expect(screen.getByRole('button', { name: '저장된 숫자 새로고침' })).toBeTruthy()
    await settle()
    expect(reads()).toBe(2)
    expect(container.innerHTML).toBe(before)
  })

  it('AC-18208.5: 고른 날은 다시 읽은 뒤에도 그대로다', async () => {
    draw(VIEWING)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '이전 날' }))
    await settle()
    const heading = screen.getAllByRole('heading', { level: 1 })[0]!.textContent
    returning = 9
    await wait(VIEW_REFRESH_MS)
    expect(reads()).toBe(2)
    expect(screen.getAllByRole('heading', { level: 1 })[0]!.textContent).toBe(heading)
    expect(screen.getByRole('button', { name: '오늘로' })).toBeTruthy()
  })

  it('AC-18208.5: 오늘 줄이 없어 어제로 열렸을 때 직접 고른 어제는 오늘 줄이 생겨도 그대로고, 고르지 않았으면 오늘로 넘어간다', async () => {
    for (const picks of [true, false]) {
      todayRow = false
      vi.mocked(readDays).mockClear()
      draw(VIEWING)
      await settle()
      if (picks) {
        fireEvent.click(screen.getByRole('button', { name: '이전 날' }))
        await settle()
        fireEvent.click(screen.getByRole('button', { name: '다음 날' }))
        await settle()
      }
      const heading = () => screen.getAllByRole('heading', { level: 1 })[0]!.textContent
      const before = heading()
      todayRow = true
      await wait(VIEW_REFRESH_MS)
      expect(reads()).toBe(2)
      if (picks) expect(heading()).toBe(before)
      else expect(heading()).toContain('오늘')
      cleanup()
    }
  })

  it.each([
    ['보기가 끝남(12시간 지남 · 다른 탭에서 끝냄)', null],
    ['다른 의원으로 바뀜', '00000000-0000-4000-8000-0000000000e9'],
  ])('AC-18208.5: %s이면 읽은 숫자를 보이지 않고 화면을 새로 연다', async (_, now) => {
    const { container } = draw(VIEWING)
    await settle()
    const before = container.innerHTML
    returning = 9
    vi.mocked(readViewedHospital).mockResolvedValue(now)
    await wait(VIEW_REFRESH_MS)
    expect(reads()).toBe(2)
    expect(container.innerHTML).toBe(before)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-18208.5: 보는 의원을 묻는 것이 실패하면 앞 숫자 그대로 두고 새로 열지 않는다. 묻는 것은 숫자를 읽은 뒤다', async () => {
    const { container } = draw(VIEWING)
    await settle()
    expect(readViewedHospital).not.toHaveBeenCalled()
    const before = container.innerHTML
    returning = 9
    vi.mocked(readViewedHospital).mockRejectedValueOnce(new AdminViewError('끊김'))
    await wait(VIEW_REFRESH_MS)
    expect(container.innerHTML).toBe(before)
    expect(reload).not.toHaveBeenCalled()
    expect(vi.mocked(readViewedHospital).mock.invocationCallOrder[0]!).toBeGreaterThan(vi.mocked(readDays).mock.invocationCallOrder.at(-1)!)
    await wait(VIEW_REFRESH_MS)
    expect(container.innerHTML).not.toBe(before)
  })

  it('AC-18208.5: 가려진 탭이면 읽지 않고 다시 보일 때 한 번 읽는다', async () => {
    draw(VIEWING)
    await settle()
    shown = 'hidden'
    await wait(VIEW_REFRESH_MS * 3)
    expect(reads()).toBe(1)
    shown = 'visible'
    fireEvent(document, new Event('visibilitychange'))
    await settle()
    expect(reads()).toBe(2)
    fireEvent(document, new Event('visibilitychange'))
    await settle()
    expect(reads()).toBe(2)
  })

  it('AC-18208.5: 보는 중이 아니면 저절로 다시 읽지 않는다', async () => {
    draw(null)
    await settle()
    const first = reads()
    await wait(VIEW_REFRESH_MS * 3)
    expect(reads()).toBe(first)
  })
})
