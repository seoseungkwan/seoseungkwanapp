// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listDaySales } from '@/lib/storage/daySales'
import { loadInventory } from '@/lib/storage/inventory'
import { listNotices, sourceStates, unreadCount } from '@/lib/storage/notices'
import type { DayPayload } from '@/types/payload'
import { DashboardHome } from '../briefing/DashboardHome'
import { BitDashboard } from '../live/BitDashboard'
import { DashboardSkeleton } from '../live/DashboardSkeleton'

// 폰 대시보드 접어 둔 것 · 뼈대 (specs/phone-app REQ-19309, design.md 6절, 시안 docs/mockups/phone-app 1-dashboard). 숫자는 모두 지어낸 값이다
vi.mock('../live/saveBitDays', () => ({ saveBitDays: vi.fn(async () => undefined) }))
vi.mock('@/lib/storage/daySales', () => ({ listDaySales: vi.fn() }))
vi.mock('@/lib/storage/notices', () => ({
  NOTICES_CHANGED: 'notices:changed',
  ruleAlerts: vi.fn(async () => []),
  unreadCount: vi.fn(),
  listNotices: vi.fn(),
  sourceStates: vi.fn(),
}))
vi.mock('@/lib/storage/ruleChanges', () => ({ ruleChangeAlerts: vi.fn(async () => []) }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({ state: 'ready', profile: { honorific: '원장님', emr: 'bit' }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }),
}))

const TODAY = '2026-11-02'
const day = (ymd: string, patients: number, partial = false): DayPayload =>
  ({
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial,
    totals: { patients, newPatients: 5, returning: patients - 5, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 5, within7: 0, within14: 0 },
  }) as unknown as DayPayload
const DAYS = [day(TODAY, 52, true), day('2026-10-31', 45), day('2026-10-30', 41)]

let ai = vi.fn()
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === 'screen and (width < 48rem)', media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))
  ai = vi.fn(async () => new Response(JSON.stringify({ report: null, stale: false, usage: { calls: 0, tokens: 0, costMicroUsd: 0 } }), { status: 200 }))
  vi.stubGlobal('fetch', ai)
  vi.mocked(listDaySales).mockResolvedValue(new Map())
  vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [] })
  vi.mocked(unreadCount).mockResolvedValue(0)
  vi.mocked(listNotices).mockResolvedValue({ total: 0, unread: 0, rows: [] })
  vi.mocked(sourceStates).mockResolvedValue([])
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-02T06:42:00Z'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(async () => {})
}
async function draw(days: readonly DayPayload[] = DAYS) {
  const view = render(<BitDashboard today={TODAY} initial={{ kind: 'data', days: [...days] }} savedAt="2026-11-02T02:30:00Z" groups={{ lines: [], defs: [] }} />)
  await settle()
  return view
}
const fold = (name: RegExp) => screen.getByRole('button', { name })
const region = (name: RegExp) => document.getElementById(fold(name).getAttribute('aria-controls')!)
const open = async (name: RegExp) => {
  fireEvent.click(fold(name))
  await settle()
}
const REPORT = /^오늘 보고 문장/
const FLOW = /^기간별 흐름/
const AI = /^AI 경영 리포트/

describe('REQ-19309 접어 둔 것', () => {
  it('AC-19309.1: 접힌 줄 셋이 이름 · 짧은 말과 함께 차례로 있고 50px이다', async () => {
    await draw()
    const rows = [REPORT, FLOW, AI].map(fold)
    expect(rows.map((row) => row.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['오늘 보고 문장 복사하기', '기간별 흐름 최근 30일', 'AI 경영 리포트 10월'])
    for (const row of rows) {
      expect(row.getAttribute('aria-expanded')).toBe('false')
      expect(Array.from(row.classList)).toContain('min-h-12.5')
    }
  })

  it('AC-19309.2: 펼치기 전에는 안의 것을 그리거나 읽지 않는다', async () => {
    await draw()
    expect(screen.queryByRole('button', { name: '복사' })).toBeNull()
    expect(screen.queryByText('환자 수 추이')).toBeNull()
    expect(ai).not.toHaveBeenCalled()
    await open(AI)
    expect(ai).toHaveBeenCalledTimes(1)
  })

  it('AC-19309.1: 누르면 그 자리에서 펼쳐지고 다시 누르면 접힌다', async () => {
    await draw()
    await open(REPORT)
    expect(fold(REPORT).getAttribute('aria-expanded')).toBe('true')
    expect(within(region(REPORT)!).getByRole('button', { name: /복사/ })).toBeTruthy()
    await open(REPORT)
    expect(fold(REPORT).getAttribute('aria-expanded')).toBe('false')
    expect(region(REPORT)!.hidden).toBe(true)
  })

  it('AC-19309.1: 접었다 다시 펴도 고른 기간이 그대로이고 짧은 말도 따라가며, 리포트를 다시 읽지 않는다', async () => {
    await draw()
    await open(FLOW)
    fireEvent.click(within(region(FLOW)!).getByRole('button', { name: /^(?:최근 )?7일/ }))
    await open(FLOW)
    expect(fold(FLOW).textContent).toContain('최근 7일')
    await open(FLOW)
    expect(within(region(FLOW)!).getByRole('button', { name: /^(?:최근 )?7일/ }).getAttribute('aria-pressed')).toBe('true')
    await open(AI)
    await open(AI)
    await open(AI)
    expect(ai).toHaveBeenCalledTimes(1)
  })

  it('AC-19309.1: 다른 날을 고르면 보고 문장 줄의 이름이 그날이고, 일 숫자가 하나도 없으면 AI 줄이 없다', async () => {
    await draw()
    fireEvent.change(screen.getByLabelText('날짜 고르기'), { target: { value: '2026-10-31' } })
    expect(fold(/^10월 31일 보고 문장/)).toBeTruthy()
    cleanup()
    await draw([])
    expect(screen.queryByRole('button', { name: AI })).toBeNull()
  })

  it('AC-19309.1: 펼친 칸의 등장은 기다리지 않는다(컴퓨터 화면의 늦춤을 쓰지 않는다)', async () => {
    await draw()
    await open(FLOW)
    expect(region(FLOW)!.querySelectorAll('[data-rise]').length).toBeGreaterThan(0)
    expect(Array.from(region(FLOW)!.classList)).toContain('**:data-rise:[--rise-delay:0ms]!')
  })

  it('AC-19309.3: 숫자가 있으면 사전점검 카드 · 기능 목차를 768px 미만에서만 숨기고, 숫자가 없으면 그대로다', () => {
    const hiddenAt = (el: HTMLElement) => el.closest('.not-print\\:max-md\\:hidden') // 인쇄에는 지금처럼 있다
    const view = render(<DashboardHome today={TODAY} dateLine={null} report={<h1>대시보드</h1>} />)
    const index = () => screen.getByRole('heading', { name: /기능/ })
    const precheck = () => screen.getAllByText(/사전점검/)[0]!
    expect(hiddenAt(index())).toBeTruthy()
    expect(hiddenAt(precheck())).toBeTruthy()
    view.rerender(<DashboardHome today={TODAY} report={<h1>대시보드</h1>} />)
    expect(hiddenAt(index())).toBeNull()
    expect(hiddenAt(precheck())).toBeNull()
  })

  it('AC-19309.4: 뼈대는 768px 미만에 새 짜임, 768px 이상에 지금 짜임을 보인다', () => {
    const { container } = render(<DashboardSkeleton />)
    const phone = container.querySelector('[data-phone-part="all"]')!
    expect(Array.from(phone.classList)).toContain('md:hidden')
    expect(phone.querySelector('[data-phone-part="numbers"]')!.children).toHaveLength(4)
    for (const part of ['head', 'sales', 'list', 'folds']) expect(phone.querySelector(`[data-phone-part="${part}"]`), part).toBeTruthy()
    expect(container.querySelector('[data-part="numbers"]')!.closest('.max-md\\:hidden')).toBeTruthy()
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
})
