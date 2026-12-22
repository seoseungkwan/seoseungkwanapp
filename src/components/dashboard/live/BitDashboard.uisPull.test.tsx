// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveDashboard } from '@/components/dashboard/summary/LiveDashboard'
import { ViewingProvider } from '@/components/shell/viewing'
import { OFF_PULL, PullContext, type PullHook } from '@/components/uispull/PullContext'
import { addDays, compareYmd } from '@/lib/analytics/dates'
import { readDays } from '@/lib/storage/stats'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'

// 대시보드 의사랑 자료 불러오기 잇기(spec uis-helper AC-18112.1 · .5 · .7 · AC-18113.3). 가짜 저장 숫자 + 가짜 불러오기 상태. 숫자 · 날짜는 지어낸 값이다
vi.mock('./readBitDays', async (importOriginal) => ({ ...(await importOriginal<typeof import('./readBitDays')>()), readBitDays: vi.fn() }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/statsClient')>()), createStatsWorker: vi.fn() }))
vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMonths: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/dashDays', () => ({ withDashDays: vi.fn((_range: unknown, read: unknown) => read) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('./rxGroups', async (importOriginal) => ({ ...(await importOriginal<typeof import('./rxGroups')>()), readDashboardGroups: vi.fn(async () => ({ lines: [], defs: [], pt: null })) }))
vi.mock('@/components/dashboard/warranty/useWarrantySoon', () => ({ useWarrantySoon: () => [] }))
vi.mock('@/components/dashboard/notices/RuleAlert', () => ({ RuleAlert: () => null }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn(async () => ({ categories: [], items: [] })) }))
const clinic = vi.hoisted(() => ({ emr: 'uisarang' as 'bit' | 'uisarang' }))
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({
    state: 'ready',
    profile: { displayName: null, phone: null, address: null, honorific: '원장님', hours: [], closedDates: [], staff: [], logoPath: null, emr: clinic.emr },
    saved: true,
    signupName: '',
    signupPhone: null,
    name: '',
    logoDataUrl: null,
    reload: () => undefined,
  }),
}))

const TODAY = '2026-12-18' // 금요일
const day = (ymd: string, patients: number): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: false,
  totals: { patients, newPatients: 5, returning: patients - 5, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 0, within7: null, within14: null },
})
const ROWS = [day('2026-12-17', 141), day('2026-12-16', 122), day('2026-11-27', 97), day('2026-03-20', 83), day('2026-03-19', 75)]
let stored: DayPayload[] = []
const within2 = (range: DateRange) => (row: DayPayload) => compareYmd(range.from, row.day) <= 0 && compareYmd(row.day, range.to) <= 0

const pullOf = (over: Partial<PullHook> = {}): PullHook => ({ ...OFF_PULL, on: true, today: TODAY, link: { ...OFF_PULL.link, state: 'ready', version: '1.1.0' }, count: () => ({ all: 1, old: 0, fresh: 1 }), start: vi.fn(), dashDue: { current: 0 }, ...over })
const tree = (pull: PullHook, wrap: (node: ReactNode) => ReactNode = (node) => node) => <>{wrap(<PullContext.Provider value={pull}><LiveDashboard today={TODAY} /></PullContext.Provider>)}</>
const button = () => screen.queryByRole('button', { name: '자료 불러오기' })
// 읽기 프로그램 글로 견준다(세는 숫자의 보이는 쪽은 aria-hidden)
const headline = () => {
  const copy = screen.getByRole('heading', { level: 1 }).cloneNode(true) as HTMLElement
  for (const hidden of Array.from(copy.querySelectorAll('[aria-hidden="true"]'))) hidden.remove()
  return (copy.textContent ?? '').replace(/\s+/g, ' ')
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

beforeEach(() => {
  clinic.emr = 'uisarang'
  stored = ROWS
  vi.stubGlobal('chrome', undefined)
  vi.mocked(readDays).mockImplementation(async (range) => ({ rows: stored.filter(within2(range)), dropped: 0, latest: { at: '2026-12-17T10:12:00Z', day: '2026-12-17' }, fromFile: false }) as unknown as Awaited<ReturnType<typeof readDays>>)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('AC-18112.1 대시보드 단추', () => {
  it('AC-18112.1 의사랑 병원은 [자료 불러오기]가 있고, 누르면 지금 보는 기간 없는 창이 열린다', async () => {
    const pull = pullOf()
    render(tree(pull))
    await waitFor(() => expect(button()).not.toBeNull())
    fireEvent.click(button()!)
    const dialog = screen.getByRole('dialog', { name: '어느 기간을 불러올까요?' })
    expect(within(dialog).queryByRole('button', { name: '지금 보는 기간' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: /불러오기 시작/ }))
    expect(pull.start).toHaveBeenCalledOnce()
  })

  it('AC-18112.1 비트 병원은 그대로다', async () => {
    clinic.emr = 'bit'
    render(tree(OFF_PULL))
    await settle()
    expect(button()).toBeNull()
  })

  it('AC-18112.1 자료가 하나도 없으면 가운데 큰 단추이고, 엑셀을 직접 올리는 칸은 눌러야 열린다', async () => {
    stored = []
    render(tree(pullOf()))
    expect(await screen.findByText('의사랑 자료를 한 번 불러오면 숫자가 채워져요')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '의사랑 엑셀 올리기' })).toBeNull()
    expect(button()).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '엑셀을 직접 올릴게요' }))
    expect(screen.getByRole('region', { name: '의사랑 엑셀 올리기' })).toBeTruthy()
  })
})

describe('AC-18112.7 고른 기간의 마지막 진료일', () => {
  it('AC-18112.7 끝나면 저장 숫자를 다시 읽고 고른 기간의 마지막 진료일을 보인다. [오늘로]로 돌아온다', async () => {
    const { rerender } = render(tree(pullOf()))
    await waitFor(() => expect(headline()).toContain('12월 17일 환자는 141명'))
    const before = vi.mocked(readDays).mock.calls.length
    rerender(tree(pullOf({ picked: { from: '2026-11-20', to: '2026-11-29' }, pickedAt: 1, published: 1 })))
    await waitFor(() => expect(headline()).toContain('11월 27일 환자는 97명'))
    expect(vi.mocked(readDays).mock.calls.length).toBeGreaterThan(before)
    fireEvent.click(screen.getByRole('button', { name: '오늘로' }))
    await waitFor(() => expect(headline()).not.toContain('11월 27일'))
  })

  it('AC-18112.7 대시보드에서 누르고 다른 탭에 간 동안 끝나도, 돌아오면 고른 기간의 마지막 진료일이다. 한 번 본 뒤에는 저장된 마지막 날이다', async () => {
    const asked = pullOf()
    render(tree(asked))
    await waitFor(() => expect(button()).not.toBeNull())
    fireEvent.click(button()!)
    fireEvent.click(within(screen.getByRole('dialog', { name: '어느 기간을 불러올까요?' })).getByRole('button', { name: /불러오기 시작/ }))
    cleanup()
    for (const picked of [{ from: '2026-11-20', to: '2026-11-29' }, { from: '2026-03-01', to: '2026-03-22' }]) {
      const dashDue = { ...asked.dashDue }
      const back = () => render(tree(pullOf({ picked, pickedAt: 1, published: 1, dashDue })))
      back()
      await waitFor(() => expect(headline()).toContain(picked.to < '2026-04' ? '3월 20일 환자는 83명' : '11월 27일 환자는 97명'))
      cleanup()
      back()
      await waitFor(() => expect(headline()).toContain('12월 17일 환자는 141명'))
      await settle()
      expect(headline()).toContain('12월 17일 환자는 141명')
      cleanup()
    }
  })

  it('AC-18112.7 통계에서 누른 불러오기가 끝난 뒤 대시보드를 열면 저장된 마지막 날 그대로다', async () => {
    render(tree(pullOf({ picked: { from: '2026-11-20', to: '2026-11-29' }, pickedAt: 1, published: 1 })))
    await waitFor(() => expect(headline()).toContain('12월 17일 환자는 141명'))
    await settle()
    expect(headline()).toContain('12월 17일 환자는 141명')
  })

  it('AC-18112.7 100일보다 옛 기간도 그 기간 숫자를 읽어 보이고, 앞뒤 날로 옮길 수 있다', async () => {
    const { rerender } = render(tree(pullOf()))
    await waitFor(() => expect(headline()).toContain('12월 17일'))
    rerender(tree(pullOf({ picked: { from: '2026-03-01', to: '2026-03-22' }, pickedAt: 1 })))
    await waitFor(() => expect(headline()).toContain('3월 20일 환자는 83명'))
    expect(vi.mocked(readDays).mock.calls.some(([range]) => range.to === '2026-03-22' && compareYmd(range.from, addDays('2026-03-22', -30)) <= 0)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '이전 날' }))
    await waitFor(() => expect(headline()).toContain('3월 19일 환자는 75명'))
    fireEvent.click(screen.getByRole('button', { name: '오늘로' }))
    await waitFor(() => expect(headline()).not.toContain('3월'))
  })
})

describe('AC-18113.3 다른 PC · 관리자', () => {
  it('AC-18113.3 도우미가 없는 원장 PC는 단추가 잠기고 띠가 보인다', async () => {
    render(tree(pullOf({ link: { ...OFF_PULL.link, state: 'no-helper' } })))
    await waitFor(() => expect(button()).toHaveProperty('disabled', true))
    expect(screen.getByRole('region', { name: '의사랑 PC에서 올린 숫자를 보고 있어요' })).toBeTruthy()
  })

  it('AC-18113.3 보는 중인 관리자에게는 단추가 없고 띠만 있다', async () => {
    render(tree(OFF_PULL, (node) => <ViewingProvider viewing={{ hospitalId: '00000000-0000-4000-8000-000000000001', name: '가나 정형외과의원' }}>{node}</ViewingProvider>))
    const strip = await screen.findByRole('region', { name: '의사랑 PC에서 올린 숫자를 보고 있어요' })
    expect(button()).toBeNull()
    expect(within(strip).queryByRole('button', { name: '의사랑 도우미 받기' })).toBeNull()
  })

  it('AC-18112.4 도는 중에는 진행 상자가 대시보드에도 보인다', async () => {
    render(tree(pullOf({ view: { kind: 'run', span: { from: '2026-12-01', to: TODAY }, progress: { step: 'visits', done: 1, total: 5, files: 1, filesTotal: 40 } } })))
    expect(await screen.findByRole('region', { name: '의사랑에서 자료를 불러오고 있어요' })).toBeTruthy()
  })
})
