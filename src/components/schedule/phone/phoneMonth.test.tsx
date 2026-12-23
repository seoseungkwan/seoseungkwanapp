// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ev, EVENTS, NOW } from '@/lib/schedule/schedule.test.data'
import { addSchedule, listSchedule } from '@/lib/storage/schedule'
import type { ScheduleEvent } from '@/types/schedule'
import { ScheduleScreen } from '../ScheduleScreen'

// 폰 내 일정 (specs/phone-app REQ-19310, design.md 7절, 승인 시안 docs/mockups/phone-app/3-schedule.png).
// 저장 함수와 supabaseBrowser는 흉내다. 시계는 한국 2026-12-07 (월) 10:40, 일정은 지어낸 팀장 일정(schedule.test.data)

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/schedule', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/schedule')>()),
  listSchedule: vi.fn(),
  addSchedule: vi.fn(),
}))

const PHONE = 'screen and (width < 48rem)'
let phone = true
let listeners: (() => void)[] = []
const setPhone = (next: boolean) => {
  phone = next
  act(() => listeners.forEach((listener) => listener()))
}
const settle = () => act(async () => {})
const list = vi.mocked(listSchedule)

beforeEach(() => {
  phone = true
  listeners = []
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === PHONE && phone
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: () => {},
  }))
  list.mockResolvedValue([...EVENTS])
  vi.mocked(addSchedule).mockResolvedValue(EVENTS[0]!)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function open() {
  render(<ScheduleScreen />)
  await settle()
}
const day = (name: RegExp | string) => screen.getByRole('button', { name })
const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const picked = () => screen.getByRole('region', { name: /일정$/ })
const rows = () => within(picked()).queryAllByRole('listitem').map((row) => row.textContent)
const dots = (button: HTMLElement) => button.querySelectorAll('[data-dot]').length

describe('REQ-19310 폰 내 일정', () => {
  it('AC-19310.1: 한 달이 옆으로 밀지 않고 다 보이고, 날마다 일정 수만큼 점(셋까지), 오늘이 골라져 있다', async () => {
    await open()
    expect(heading()).toBe('2026년 12월')
    expect(screen.queryByRole('group', { name: '보기' })).toBeNull()
    expect(document.querySelector('[class*="min-w-225"]')).toBeNull()
    const days = Array.from(document.querySelectorAll<HTMLElement>('[data-day]'))
    expect([days.length, days[0]!.dataset.day, days.at(-1)!.dataset.day]).toEqual([35, '2026-11-30', '2027-01-03'])
    const today = day('12월 7일 (월) 오늘, 일정 4개')
    expect(today.getAttribute('aria-pressed')).toBe('true')
    expect(dots(today)).toBe(3)
    expect(dots(day('12월 1일 (화), 일정 1개'))).toBe(1)
    expect(dots(day('12월 5일 (토), 일정 없음'))).toBe(0)
    expect(days.filter((el) => el.getAttribute('aria-pressed') === 'true')).toHaveLength(1)
  })

  it('AC-19310.2: 고른 날의 일정이 아래에 하루 종일부터 차례로 나오고, 없으면 없다고 한다', async () => {
    await open()
    expect(within(picked()).getByRole('heading', { level: 2 }).textContent).toBe('12월 7일 월요일 4')
    expect(rows()).toEqual(['직원 연말정산 서류 받기12월 7일 (월) ~ 9일 (수) 하루 종일', '주간 회의09:00 – 09:30', '청구 점검 돌리기10:30 – 11:30', '세무사 통화16:00 – 16:30'])
    fireEvent.click(day('12월 5일 (토), 일정 없음'))
    expect(within(picked()).getByRole('heading', { level: 2 }).textContent).toBe('12월 5일 토요일')
    expect(within(picked()).getByText('이날은 일정이 없어요.')).toBeTruthy()
    expect(day('12월 5일 (토), 일정 없음').getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-19310.2 · AC-19310.3: 다른 달 날짜를 누르면 그 달로, 앞뒤 달은 오늘이 든 달이면 오늘 · 아니면 1일, [오늘]은 오늘로', async () => {
    await open()
    fireEvent.click(document.querySelector<HTMLElement>('[data-day="2027-01-02"]')!)
    await settle()
    expect(heading()).toBe('2027년 1월')
    expect(document.querySelector('[aria-pressed="true"]')?.getAttribute('data-day')).toBe('2027-01-02')
    fireEvent.click(day('이전 달'))
    await settle()
    expect([heading(), document.querySelector('[aria-pressed="true"]')?.getAttribute('data-day')]).toEqual(['2026년 12월', '2026-12-07'])
    fireEvent.click(day('이전 달'))
    await settle()
    expect([heading(), document.querySelector('[aria-pressed="true"]')?.getAttribute('data-day')]).toEqual(['2026년 11월', '2026-11-01'])
    fireEvent.click(day('오늘'))
    await settle()
    expect([heading(), document.querySelector('[aria-pressed="true"]')?.getAttribute('data-day')]).toEqual(['2026년 12월', '2026-12-07'])
  })

  it('AC-19310.3: 새 달을 읽는 동안에는 일정이 없다고 하지 않는다', async () => {
    await open()
    let answer!: (events: ScheduleEvent[]) => void
    list.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    fireEvent.click(day('다음 달'))
    await settle()
    expect(within(picked()).queryByText('이날은 일정이 없어요.')).toBeNull()
    expect(screen.queryAllByRole('button', { name: /일정 (없음|\d+개)$/ })).toEqual([]) // 날짜 단추 이름도 아직 모른다
    expect(day('1월 15일 (금)')).toBeTruthy()
    await act(async () => answer([]))
    expect(within(picked()).getByText('이날은 일정이 없어요.')).toBeTruthy()
  })

  it('AC-19310.4: 일정 줄을 누르면 보기 칸, [일정 추가]는 고른 날의 추가 칸이다 — 오늘이면 다음 정각, 아니면 09:00', async () => {
    await open()
    fireEvent.click(within(picked()).getByRole('button', { name: /^청구 점검 돌리기/ }))
    expect(within(screen.getByRole('dialog')).getByText('11월 진료분 마지막 점검')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '닫기' }))
    fireEvent.click(day('일정 추가'))
    const value = (label: string) => (within(screen.getByRole('dialog')).getByLabelText(label) as HTMLInputElement).value
    expect([value('시작 날짜'), value('시작 시간')]).toEqual(['2026-12-07', '11:00'])
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '닫기' }))
    fireEvent.click(day('12월 5일 (토), 일정 없음'))
    fireEvent.click(day('일정 추가'))
    expect([value('시작 날짜'), value('시작 시간')]).toEqual(['2026-12-05', '09:00'])
  })

  it('AC-19310.4: [일정 추가]는 아래 메뉴 위에 떠 있고, 목록 끝에 그만큼 자리가 있다', async () => {
    await open()
    expect(day('일정 추가').className).toContain('bottom-[calc(var(--phone-bar)+16px)]')
    expect(document.querySelector('[data-phone-month]')?.className).toMatch(/\bpb-24\b/)
    expect(document.querySelector('[data-phone-month]')?.className).toMatch(/\bmin-w-0\b/) // 긴 제목이 달력을 넓히지 않게(진짜 폭은 둘러보기가 잰다)
  })

  it('AC-19310.5: 768px 이상이면 지금 그대로이고, 폭을 오가도 고른 날과 앞서 고른 보기가 남는다', async () => {
    phone = false
    await open()
    expect(screen.getByRole('region', { name: '월 보기' })).toBeTruthy()
    fireEvent.click(day('주'))
    await settle()
    const week = heading()
    setPhone(true)
    await settle()
    expect(heading()).toBe('2026년 12월')
    fireEvent.click(document.querySelector<HTMLElement>('[data-day="2026-12-16"]')!)
    setPhone(false)
    await settle()
    expect(heading()).not.toBe(week) // 폰에서 고른 16일이 든 주다
    expect(screen.getByRole('region', { name: '주 보기' }).textContent).toContain('16')
    expect(day('주').getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-19310.5: 불러오기 실패 글과 [다시 불러오기]는 폰에서도 그대로다', async () => {
    list.mockRejectedValueOnce(new Error('끊김'))
    await open()
    expect(screen.getByRole('alert').textContent).toContain('일정을 불러오지 못했어요.')
    expect([heading(), day('이전 달'), day('오늘')]).toHaveLength(3) // 못 읽은 달에서도 다른 달로 갈 수 있다
    fireEvent.click(day('일정 추가')) // 컴퓨터처럼 못 읽었어도 추가할 수 있다
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '닫기' }))
    fireEvent.click(day('다시 불러오기'))
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(rows()).toHaveLength(4)
  })

  it('AC-19310.2: 여러 날 일정은 덮는 날마다 나온다', async () => {
    list.mockResolvedValue([ev('x1', '학회', '2026-12-07', '2026-12-08', null, null, 'none', 'sage', '')])
    await open()
    fireEvent.click(day('12월 8일 (화), 일정 1개'))
    expect(rows()).toEqual(['학회12월 7일 (월) ~ 8일 (화) 하루 종일'])
  })
})
