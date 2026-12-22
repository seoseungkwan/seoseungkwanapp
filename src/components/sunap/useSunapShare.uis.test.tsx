// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBridge } from '@/components/claim/useBridge'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { dayTotals } from '@/lib/sunap/ledger'
import { closeSunapDay, listSpends, loadSunapDay, loadSunapSettings } from '@/lib/storage/sunap'
import { listSunapShare, saveSunapCells, saveSunapFixed } from '@/lib/storage/sunapShare'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { DEFAULT_RSV_KINDS, type Ledger, type SunapShareCell } from '@/types/sunap'
import type { SunapLedgerView, SunapOutbox } from '@/workers/sunap/messages'
import { OFF_PULL, PullContext } from '@/components/uispull/PullContext'
import { SunapScreen } from './SunapScreen'
import { SHARE_POLL_MS, SHARE_SEND_MS, useSunapShare } from './useSunapShare'
import type { SunapWorkerApi } from './useSunapWorker'

// 의사랑 병원의 수납일지(spec uis-helper AC-18115.7): 고친 칸 함께 보기(차트번호가 든 sunap_edits · sunap_fixed)를 읽지도 보내지도 않는다.
// 마감 합계 숫자(sunap_days)는 환자 값이 아니라 그대로다. 차트번호 · 금액은 지어낸 값이다

const CLIENT = vi.hoisted(() => ({ fake: 'client' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => CLIENT }))
vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn() }))
vi.mock('@/lib/storage/sunapShare', () => ({ listSunapShare: vi.fn(), saveSunapCells: vi.fn(), saveSunapFixed: vi.fn() }))
vi.mock('@/lib/storage/sunap', async (original) => ({
  ...(await original<typeof import('@/lib/storage/sunap')>()),
  closeSunapDay: vi.fn(),
  loadSunapDay: vi.fn(),
  listSpends: vi.fn(),
  loadSunapSettings: vi.fn(),
}))
const worker = vi.hoisted(() => ({ api: null as unknown }))
vi.mock('./useSunapWorker', () => ({ useSunapWorkerObject: () => ({}), useSunapWorker: () => worker.api }))

const DAY = '2026-11-16'
const CELLS: SunapShareCell[] = [{ chart: '10231', field: 'card', value: 20000 }]
const OUTBOX: SunapOutbox = { day: DAY, cells: CELLS, fixed: { late: false, fixed: { '10231': 'none' } }, held: 0 } as SunapOutbox
const LEDGER: Ledger = { day: DAY, unsure: false, rows: [], paid: [], closedAt: null, late: false, doctors: [] }
const TOTALS = dayTotals(LEDGER)
const VIEW: SunapLedgerView = { ...LEDGER, totals: TOTALS, doctors: null }
const SHARE = [listSunapShare, saveSunapCells, saveSunapFixed]

const apiOf = (over: Partial<SunapWorkerApi> = {}) =>
  ({
    view: VIEW,
    loading: false,
    loadedAt: new Date('2026-11-16T09:00:00.000Z'),
    error: null,
    outbox: null,
    load: vi.fn(),
    edit: vi.fn(),
    close: vi.fn(async () => ({ day: DAY, totals: TOTALS, late: false, fixed: { '10231': 'none' } })),
    reopen: vi.fn(),
    merge: vi.fn(async () => ({ taken: 0 })),
    shareAll: vi.fn(async () => ({ day: DAY, cells: CELLS, fixed: null, held: 0 })),
    shareDone: vi.fn(),
    ...over,
  }) as unknown as SunapWorkerApi
const clinicIs = (state: 'loading' | 'ready' | 'failed', emr: 'bit' | 'uisarang') =>
  vi.mocked(useClinicProfile).mockReturnValue({ state, profile: { emr } } as unknown as ReturnType<typeof useClinicProfile>)
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))))

beforeEach(() => {
  for (const fn of SHARE) vi.mocked(fn).mockReset()
  vi.mocked(listSunapShare).mockResolvedValue({ cells: [], fixed: null, savedAt: null })
  vi.mocked(saveSunapCells).mockResolvedValue({ savedAt: '2026-11-16T09:52:30.000Z', blocked: 0 })
  vi.mocked(loadSunapDay).mockReset().mockResolvedValue(null)
  vi.mocked(closeSunapDay).mockReset().mockResolvedValue(undefined as never)
  vi.mocked(listSpends).mockReset().mockResolvedValue([])
  vi.mocked(loadSunapSettings).mockReset().mockResolvedValue({ kinds: DEFAULT_RSV_KINDS, blockGroup: null, ptGroup: null } as never)
  vi.mocked(listStatsRxGroups).mockReset().mockResolvedValue([])
  vi.mocked(useBridge).mockReturnValue({
    state: 'ready', hello: { state: 'ready', helperVersion: '0.29.0', helperUpdateAvailable: false }, helloError: null, helperUpdateAvailable: false,
    call: vi.fn(), stream: vi.fn(), onProgress: vi.fn(), close: vi.fn(), retry: vi.fn(),
  } as unknown as ReturnType<typeof useBridge>)
  worker.api = apiOf()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AC-18115.7 의사랑 병원은 수납일지 함께 보기를 쓰지 않는다', () => {
  it('AC-18115.7: 꺼 둔 훅은 열기 · 고침 · 30초 · 마감 앞 · 떠나기 어디서도 서버를 부르지 않는다', async () => {
    vi.useFakeTimers()
    const say = vi.fn()
    const onServerDay = vi.fn()
    let api = apiOf()
    const hook = renderHook(() => useSunapShare({ day: DAY, api, hold: false, onServerDay, say, off: true }))
    api = apiOf({ outbox: OUTBOX })
    hook.rerender()
    await act(async () => void (await vi.advanceTimersByTimeAsync(SHARE_POLL_MS * 2 + SHARE_SEND_MS)))
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await act(async () => {
      expect(await hook.result.current.sync()).toBe(true)
      await hook.result.current.save()
    })
    expect(hook.result.current).toMatchObject({ status: 'idle', savedAt: null, others: 0 })
    hook.unmount()
    await vi.advanceTimersByTimeAsync(SHARE_POLL_MS)
    for (const fn of [...SHARE, loadSunapDay]) expect(fn).not.toHaveBeenCalled()
    expect(api.merge).not.toHaveBeenCalled()
    expect(onServerDay).not.toHaveBeenCalled()
  })

  it('AC-18115.7: 의사랑 병원 장부에는 [저장]이 없고, 마감하면 합계 숫자만 올라간다(차트번호가 든 고정값은 안 감)', async () => {
    clinicIs('ready', 'uisarang')
    worker.api = apiOf({ outbox: OUTBOX })
    render(<SunapScreen initialToday={DAY} />)
    await settle()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(document.body.textContent).not.toContain('차트번호와 함께 서버에 저장돼')
    await userEvent.click(screen.getByRole('button', { name: '마감하기' }))
    await settle()
    expect(closeSunapDay).toHaveBeenCalledWith(CLIENT, DAY, TOTALS, false)
    for (const fn of SHARE) expect(fn).not.toHaveBeenCalled()
  })

  it('AC-18115.7: 병원 정보를 다시 읽다 실패해도 의사랑 병원이던 창은 보내지 않는다. 의사랑인 적이 없는 창은 지금처럼 함께 본다', async () => {
    clinicIs('failed', 'bit')
    const drawn = (on: boolean) => (
      <PullContext.Provider value={{ ...OFF_PULL, on }}>
        <SunapScreen initialToday={DAY} />
      </PullContext.Provider>
    )
    const { unmount } = render(drawn(true))
    await settle()
    await userEvent.click(screen.getByRole('button', { name: '마감하기' }))
    await settle()
    for (const fn of SHARE) expect(fn).not.toHaveBeenCalled()
    unmount()
    render(drawn(false))
    await settle()
    expect(listSunapShare).toHaveBeenCalledWith(CLIENT, DAY)
  })

  it('AC-18115.7: 어느 병원인지 읽는 동안에는 보내지 않고, 비트 병원으로 읽히면 지금처럼 함께 본다', async () => {
    clinicIs('loading', 'bit')
    const { rerender } = render(<SunapScreen initialToday={DAY} />)
    await settle()
    for (const fn of SHARE) expect(fn).not.toHaveBeenCalled()
    clinicIs('ready', 'bit')
    rerender(<SunapScreen initialToday={DAY} />)
    await settle()
    expect(listSunapShare).toHaveBeenCalledWith(CLIENT, DAY)
    expect(screen.getByRole('button', { name: '저장' })).toBeTruthy()
  })
})
