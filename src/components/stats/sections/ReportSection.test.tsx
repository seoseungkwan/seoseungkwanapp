// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps, ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { groupKey } from '@/components/stats/treatmentView'
import { UIS_NA, UIS_WHY } from '@/components/stats/uisarang/texts'
import type { WideDays } from '@/components/stats/useWideDays'
import { formatClinicReport } from '@/lib/clinicReport/reportText'
import { loadGoal } from '@/lib/storage/goals'
import { readCoverage } from '@/lib/storage/stats'
import { readUisPeriods } from '@/lib/storage/uisarang'
import type { CalSlotRow } from '@/types/calendar'
import type { ClinicReportMode, ClinicReportNumbers } from '@/types/clinicReport'
import type { Goal } from '@/types/goals'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SavedRevenueDay } from '@/types/revenue'
import { BitLoadContext } from './BitEmpty'
import type { StatsCalendarShown } from './CalendarSection'
import type { GoalRead } from './GoalSection'
import { StatsCard } from './parts'
import { MonthlyReportSection, ReportSection, reportTitle, type PickReport, type ReportData } from './ReportSection'
import { HolidaySection } from './HolidaySection'
import { VisitHoursSection } from './VisitHoursSection'
import type { ClinicProfileView } from '@/components/clinic/useClinicProfile'
import { statsRange } from '@/components/stats/view'
import { VISIT_HOURS } from '@/lib/analytics/visitHours'
import { DEFAULT_HOURS, type Honorific } from '@/types/clinicProfile'
import type { BitSectionsView, PatientMix } from '@/types/stats'

// 월간 보고서(stats-insights REQ-6108)가 읽는 서버 자리: 고른 달 목표 · 고른 달과 앞 달 하루 매출. 이 파일 안에서만 가짜다
vi.mock('@/lib/storage/goals', () => ({ loadGoal: vi.fn() }))
const revenueStore = vi.hoisted(() => ({ loadDays: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
// 의사랑 의원 월간 보고서(uisarang-upload AC-8817.5)가 더 읽는 자리: 고른 달 처방·나이대 줄 · 덮은 날. 이 파일 안에서만 가짜다(나머지는 진짜 그대로)
vi.mock('@/lib/storage/uisarang', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/uisarang')>()), readUisPeriods: vi.fn() }))
vi.mock('@/lib/storage/stats', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/stats')>()), readCoverage: vi.fn() }))
// 병원 정보 훅(clinic-profile AC-6606.1~3): 칸 부품이 부르면 이 값이다. 이 파일 안에서만 가짜다
const clinic = vi.hoisted(() => ({ view: null as unknown }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: () => clinic.view }))
// 통계 틀을 그릴 때 처방 골라 보기·처방별 추세 칸이 읽는 저장 코드(읽는 중에 머문다)
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(() => new Promise(() => undefined)), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(() => new Promise(() => undefined)), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))

// 원장님 보고 문장 (stats REQ-513 AC-513.6·513.8, 시안 notes.md §3). 숫자·병원 이름은 시험 안에서 지은 가짜다

const TODAY = '2026-11-13' // 금요일
const HOSPITAL = '튼튼의원'

function numbers(period: string, over: Partial<Extract<ClinicReportNumbers, { ok: true }>> = {}): ClinicReportNumbers {
  return {
    ok: true,
    period,
    totalVisits: 120,
    newPatients: 20,
    returnPatients: 100,
    totalAmount: 1000000,
    insurerAmount: 700000,
    noncoveredAmount: 300000,
    cashAmount: 100000,
    cardAmount: 200000,
    transferAmount: 0,
    treatments: { manual: 10, eswt: 5, carm: 3, sono: 2, cryo: 1 },
    laCodes: [{ code: 'LA9001', count: 2 }],
    financeUnconfirmed: false,
    notes: [],
    ...over,
  }
}
const DAILY = [numbers('2026-11-13'), numbers('2026-11-12', { totalVisits: 99 })]
const MONTHLY = [numbers('2026-11', { totalVisits: 777 }), numbers('2026-10', { totalVisits: 888 })]
const data = (over: Partial<ReportData['numbers']> = {}, rest: Partial<Omit<ReportData, 'numbers'>> = {}): ReportData => ({
  numbers: { daily: DAILY, monthly: MONTHLY, ...over },
  loadedAt: '18:42',
  closedToday: false,
  ...rest,
})
const draw = (report: ReportData | null, saved = true, hospitalName = HOSPITAL) =>
  render(<ReportSection report={report} hospitalName={hospitalName} today={TODAY} saved={saved} />)
const pick = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

function textOf(mode: ClinicReportMode, n: ClinicReportNumbers, hospitalName = HOSPITAL) {
  const result = formatClinicReport({ mode, numbers: n, hospitalName }, TODAY)
  if ('error' in result) throw new Error(result.error)
  return result
}
// 글 줄들을 담은 칸(줄 수 제한이 붙는 곳). 바탕·모서리·여백은 그 바깥 칸(textBox)이 맡는다(first90 AC-4415.1: 여백 안으로 다음 줄이 비치지 않게)
const reportBox = () => screen.getByText('고생하셨습니다 !!').parentElement!
const textBox = () => reportBox().parentElement!
const shownLines = () => Array.from(reportBox().children).map((line) => line.textContent)
const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
afterEach(() => {
  cleanup()
  if (original) Object.defineProperty(navigator, 'clipboard', original)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

describe('AC-513.6: 고르기', () => {
  it('AC-513.6: h2 + 옆 설명 + 고르기 묶음 넷이고 처음은 오늘 일일보고다', () => {
    draw(data())
    expect(screen.getByRole('heading', { level: 2, name: '원장님 보고 문장' })).toBeTruthy()
    expect(screen.getByText('비트 PC에서 불러온 숫자로 만든 보고 글')).toBeTruthy()
    const group = screen.getByRole('group', { name: '보고 고르기' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['오늘 일일보고', '어제 일일보고', '이번 달 월말보고', '지난달 월말보고'])
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false'])
  })

  it('AC-513.6: 고른 벌의 글로 바뀌고 그 단추만 눌림이다', () => {
    draw(data())
    expect(shownLines()).toEqual(textOf('daily', DAILY[0]!).text.split('\n'))
    pick('어제 일일보고')
    expect(shownLines()).toEqual(textOf('daily', DAILY[1]!).text.split('\n'))
    expect(screen.getByRole('button', { name: '어제 일일보고' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '오늘 일일보고' }).getAttribute('aria-pressed')).toBe('false')
    pick('이번 달 월말보고')
    expect(shownLines()).toEqual(textOf('monthly', MONTHLY[0]!).text.split('\n'))
    pick('지난달 월말보고')
    expect(shownLines()).toEqual(textOf('monthly', MONTHLY[1]!).text.split('\n'))
  })

  it('AC-513.6: 벌은 차례가 아니라 기간으로 찾는다', () => {
    draw(data({ daily: [DAILY[1]!, DAILY[0]!], monthly: [MONTHLY[1]!, MONTHLY[0]!] }))
    expect(shownLines()).toEqual(textOf('daily', DAILY[0]!).text.split('\n'))
    pick('이번 달 월말보고')
    expect(shownLines()).toEqual(textOf('monthly', MONTHLY[0]!).text.split('\n'))
  })

  it('AC-513.6: 날짜 줄은 시안 글이다', () => {
    draw(data())
    expect(screen.getByText('11월 13일 금요일 · 18:42까지 불러온 숫자예요(오늘은 진료 중)')).toBeTruthy()
    pick('어제 일일보고')
    expect(screen.getByText('11월 12일 목요일')).toBeTruthy()
    pick('이번 달 월말보고')
    expect(screen.getByText('11월 1일 – 11월 13일 · 오늘까지 불러온 숫자예요')).toBeTruthy()
    pick('지난달 월말보고')
    expect(screen.getByText('10월 1일 – 10월 31일')).toBeTruthy()
  })

  it('AC-513.6: 오늘 진료 끝을 켜고 불러왔으면 "오늘은 진료 중"을 쓰지 않는다', () => {
    draw(data({}, { closedToday: true }))
    expect(screen.getByText('11월 13일 금요일 · 18:42까지 불러온 숫자예요')).toBeTruthy()
    expect(screen.queryByText(/진료 중/)).toBeNull()
  })
})

describe('AC-513.6: 보고 글', () => {
  it('AC-513.6·AC-4415.1: 글자로만 그리고 줄바꿈·띄어쓰기를 그대로 두며 시안의 옅은 회색 작은 둥근 칸이다', () => {
    draw(data())
    expect(classesOf(textBox())).toEqual(expect.arrayContaining(['bg-st-canvas', 'rounded-st-sm', 'text-st-ink']))
    expect(reportBox().className).toContain('whitespace-pre-wrap')
    expect(shownLines()).toContain('총환                  120명')
    expect(shownLines()).toContain('')
  })

  it('AC-513.6: 병원 이름에 HTML이 들어도 글자로 보인다', () => {
    const name = '<b>가짜의원</b>'
    const { container } = draw(data(), true, name)
    expect(screen.getByText(name)).toBeTruthy()
    expect(container.querySelector('b')).toBeNull()
  })

  it('AC-513.6: 안내 목록과 안심 줄이 있다', () => {
    draw(data())
    const notes = textOf('daily', DAILY[0]!).notes
    expect(notes.length).toBeGreaterThan(0)
    for (const note of notes) expect(screen.getByText(note)).toBeTruthy()
    expect(screen.getByText('보고 문장은 숫자만 쓰고 환자 이름은 쓰지 않아요.')).toBeTruthy()
  })
})

// ── first90: 네 줄 미리보기 · [전체 보기] · [복사] (REQ-4415, design.md 5-0·5-2·5-3, 시안 redesign.html .s-rep) ─────────────────
// 네 줄 셈: jsdom은 줄을 그리지 않으므로 글의 줄바꿈으로 나눈 줄 수(빈 줄도 한 줄)로 센다. 화면에서는 줄 수 제한(line-clamp-4)이 자른다
describe('AC-4415.1·AC-4415.2: 네 줄 미리보기 · [전체 보기] · [복사]', () => {
  const more = () => screen.getByRole('button', { name: '전체 보기' })
  const drawPick = (text: string | null) =>
    render(<ReportSection report={data()} hospitalName={HOSPITAL} today={TODAY} saved pick={{ label: '2026년 10월 1일 – 31일', text }} />)
  const clipboard = () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    return writeText
  }

  it('AC-4415.1: 처음에는 글 칸에 줄 수 제한(line-clamp-4)이 붙어 네 줄만 보이고, 글 줄은 모두 그대로 있다', () => {
    draw(data())
    const { text } = textOf('daily', DAILY[0]!)
    expect(text.split('\n').length).toBeGreaterThan(4)
    expect(classesOf(reportBox())).toContain('line-clamp-4')
    expect(shownLines()).toEqual(text.split('\n'))
  })

  it('AC-4415.1: 빈 줄도 줄바꿈(br) 한 줄이라 화면의 네 줄 셈에 든다', () => {
    draw(data())
    const blanks = Array.from(reportBox().children).filter((line) => line.textContent === '')
    expect(blanks.length).toBeGreaterThan(0)
    for (const blank of blanks) expect(blank.querySelector('br')).not.toBeNull()
  })

  it('AC-4415.1: 글 바로 아래 줄에 [전체 보기] · [복사]가 차례로 있고, 보고 고르기 줄에는 [복사]가 없다', () => {
    draw(data())
    const row = textBox().nextElementSibling as HTMLElement
    expect(within(row).getAllByRole('button').map((button) => button.textContent)).toEqual(['전체 보기', '복사'])
    const group = screen.getByRole('group', { name: '보고 고르기' })
    expect(group.parentElement!.contains(screen.getByRole('button', { name: '복사' }))).toBe(false)
    expect(within(group).getAllByRole('button')).toHaveLength(4)
  })

  it('AC-4415.1: [전체 보기]를 누르면 줄 수 제한이 풀리고 [접기](aria-expanded true)가 되며, 다시 누르면 네 줄로 돌아온다', () => {
    draw(data())
    expect(more().getAttribute('aria-expanded')).toBe('false')
    expect(textBox().id).not.toBe('')
    expect(more().getAttribute('aria-controls')).toBe(textBox().id)
    fireEvent.click(more())
    const fold = screen.getByRole('button', { name: '접기' })
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    expect(fold.getAttribute('aria-controls')).toBe(textBox().id)
    expect(screen.queryByRole('button', { name: '전체 보기' })).toBeNull()
    expect(classesOf(reportBox())).not.toContain('line-clamp-4')
    fireEvent.click(fold)
    expect(more().getAttribute('aria-expanded')).toBe('false')
    expect(classesOf(reportBox())).toContain('line-clamp-4')
  })

  it('AC-4415.1: 접힌 채로 [복사]를 눌러도 글 전체를 복사한다', async () => {
    const writeText = clipboard()
    draw(data())
    expect(more().getAttribute('aria-expanded')).toBe('false')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '복사' }))
    })
    expect(writeText).toHaveBeenCalledWith(textOf('daily', DAILY[0]!).text)
  })

  it('AC-4415.1: 다른 보고를 고르면 그 글은 다시 네 줄로 접혀 있다', () => {
    draw(data())
    fireEvent.click(more())
    pick('어제 일일보고')
    expect(shownLines()).toEqual(textOf('daily', DAILY[1]!).text.split('\n'))
    expect(more().getAttribute('aria-expanded')).toBe('false')
    expect(classesOf(reportBox())).toContain('line-clamp-4')
  })

  it('AC-4415.1: 흐림 덧칠(그라데이션·가림 층)과 움직임 클래스가 없다(접힘·펼침 둘 다)', () => {
    const { container } = draw(data())
    const DECORATION = /^(?:[\w-]+:)*(?:bg-(?:linear|radial|conic|gradient)|from-|via-|to-|mask-|backdrop-|blur|animate-|st-)/
    const MOTION = /^(?:[\w-]+:)*(?:transition|duration-|ease-|delay-)/
    const check = () => {
      expect(Array.from(container.querySelectorAll('*')).flatMap(classesOf).filter((token) => DECORATION.test(token))).toEqual([])
      const box = [textBox(), ...Array.from(textBox().querySelectorAll('*'))]
      expect(box.flatMap(classesOf).filter((token) => MOTION.test(token) || /^(?:after|before):/.test(token))).toEqual([])
      expect(textBox().children).toHaveLength(1) // 글 줄 칸 하나뿐: 위에 덮는 층이 없다
    }
    check()
    fireEvent.click(more())
    check()
  })

  it('AC-4415.2: 글이 네 줄이면 [전체 보기]가 없고 줄 수 제한도 없으며 [복사]는 있다', () => {
    drawPick('첫 줄\n둘째 줄\n셋째 줄\n넷째 줄')
    expect(screen.queryByRole('button', { name: '전체 보기' })).toBeNull()
    expect(classesOf(screen.getByText('넷째 줄').parentElement!)).not.toContain('line-clamp-4')
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-4415.2: 한 줄 고른 기간 글도 [전체 보기]가 없다', () => {
    drawPick('2026년 10월 1일 – 31일 환자는 하루 평균 42명, 신환 120명·재진 980명입니다.')
    expect(screen.queryByRole('button', { name: '전체 보기' })).toBeNull()
    expect(screen.getByRole('button', { name: '복사' })).toBeTruthy()
  })

  it('AC-4415.1·AC-4415.2: 다섯 줄(빈 줄 포함)이면 [전체 보기]가 있다 — 네 줄 셈은 글의 줄바꿈으로 나눈 줄 수다', () => {
    drawPick('첫 줄\n\n셋째 줄\n넷째 줄\n다섯째 줄')
    expect(more().getAttribute('aria-expanded')).toBe('false')
    expect(classesOf(screen.getByText('다섯째 줄').parentElement!)).toContain('line-clamp-4')
  })

  it('AC-4415.1: 글이 없는 벌(확정할 수 없음·비트 자료 없음·고른 기간 자료 없음)은 [전체 보기]가 없고 [복사]는 막힌 채다', () => {
    draw(data({ daily: [DAILY[0]!, { ok: false, period: '2026-11-12', reason: '가짜 사유 글' }] }))
    pick('어제 일일보고')
    expect(screen.queryByRole('button', { name: '전체 보기' })).toBeNull()
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBe('true')
    cleanup()
    draw(data({ daily: [numbers('2026-11-12')] }))
    expect(screen.queryByRole('button', { name: '전체 보기' })).toBeNull()
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBe('true')
    cleanup()
    drawPick(null)
    expect(screen.queryByRole('button', { name: '전체 보기' })).toBeNull()
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBe('true')
  })
})

// ── stats-pc-ux: 보고 아래 · 글 접기 (REQ-4004 AC-4004.2 ⑤·AC-4004.3, 기본값 11) ─────────────────
describe('AC-4004.2 ⑤·AC-4004.3: 보고 아래 · 글은 "어떻게 세나요?" 안이다', () => {
  const PRIVACY = '보고 문장은 숫자만 쓰고 환자 이름은 쓰지 않아요.'
  const howButton = () => screen.getByRole('button', { name: '어떻게 세나요?' })
  const howBody = () => document.getElementById(howButton().getAttribute('aria-controls')!)!

  it('AC-4004.2: · 글들은 "어떻게 세나요?" 칸 안에 차례대로 있고 처음에는 접혀(hidden) 있어 그 자리에 보이지 않는다', () => {
    draw(data())
    const notes = textOf('daily', DAILY[0]!).notes
    expect(howButton().getAttribute('aria-expanded')).toBe('false')
    expect(howBody().hidden).toBe(true)
    for (const note of notes) expect(screen.getByText(note).closest('[hidden]')).toBe(howBody())
    const items = Array.from(howBody().querySelectorAll('li')).map((li) => li.lastElementChild!.textContent)
    expect(items).toEqual(notes)
  })

  it('AC-4004.2: 누르면 · 글이 보이고 다시 누르면 접힌다', () => {
    draw(data())
    fireEvent.click(howButton())
    expect(howButton().getAttribute('aria-expanded')).toBe('true')
    expect(howBody().hidden).toBe(false)
    fireEvent.click(howButton())
    expect(howBody().hidden).toBe(true)
  })

  it('AC-4004.2·AC-4415.1: 접는 칸은 보고 글과 그 아래 [전체 보기]·[복사] 줄 바로 다음이다', () => {
    draw(data())
    const buttons = textBox().nextElementSibling!
    expect(buttons.contains(screen.getByRole('button', { name: '복사' }))).toBe(true)
    expect(buttons.nextElementSibling).toBe(howButton().parentElement)
    expect(howButton().parentElement!.contains(howBody())).toBe(true)
  })

  it('AC-4004.3: 날짜 줄과 개인정보 줄은 접지 않고 그대로 보이며 개인정보 줄은 접는 칸 다음이다', () => {
    draw(data())
    expect(screen.getByText('11월 13일 금요일 · 18:42까지 불러온 숫자예요(오늘은 진료 중)').closest('[hidden]')).toBeNull()
    const privacy = screen.getByText(PRIVACY)
    expect(privacy.closest('[hidden]')).toBeNull()
    expect(howButton().parentElement!.contains(privacy)).toBe(false)
    expect(howButton().compareDocumentPosition(privacy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-4004.2: 넣을 · 글이 없으면(고른 기간 보고 · 확정할 수 없음 · 비트 자료 없음) 접는 칸도 없다', () => {
    render(<ReportSection report={null} hospitalName={HOSPITAL} today={TODAY} saved pick={{ label: '2026년 10월', text: '가짜 보고 글' }} />)
    expect(screen.queryByRole('button', { name: '어떻게 세나요?' })).toBeNull()
    cleanup()
    draw(data({ daily: [DAILY[0]!, { ok: false, period: '2026-11-12', reason: '가짜 사유 글' }] }))
    pick('어제 일일보고')
    expect(screen.queryByRole('button', { name: '어떻게 세나요?' })).toBeNull()
    cleanup()
    draw(null)
    expect(screen.queryByRole('button', { name: '어떻게 세나요?' })).toBeNull()
  })
})

// bit-total REQ-6908 AC-6908.5: 0.13.0 전 도우미의 financeUnconfirmed 벌도 날짜 줄·글 칸은 보통 벌과 같다('· 금액 확인 필요'·노란 줄 없음)
describe('AC-6908.5: financeUnconfirmed 벌(0.13.0 전 도우미)', () => {
  const UNCONFIRMED = numbers('2026-11-12', { financeUnconfirmed: true, financeUnconfirmedReason: '가짜 사유' })
  const ALL_UNCONFIRMED = {
    daily: [numbers(TODAY, { financeUnconfirmed: true }), UNCONFIRMED],
    monthly: [numbers('2026-11', { financeUnconfirmed: true }), numbers('2026-10', { financeUnconfirmed: true })],
  }

  it("AC-6908.5: 날짜 줄에 ' · 금액 확인 필요'가 붙지 않는다(오늘·어제·이번 달·지난달)", () => {
    draw(data(ALL_UNCONFIRMED))
    expect(screen.getByText('11월 13일 금요일 · 18:42까지 불러온 숫자예요(오늘은 진료 중)')).toBeTruthy()
    pick('어제 일일보고')
    expect(screen.getByText('11월 12일 목요일')).toBeTruthy()
    pick('이번 달 월말보고')
    expect(screen.getByText('11월 1일 – 11월 13일 · 오늘까지 불러온 숫자예요')).toBeTruthy()
    pick('지난달 월말보고')
    expect(screen.getByText('10월 1일 – 10월 31일')).toBeTruthy()
    expect(screen.queryByText(/확인 필요/)).toBeNull()
  })

  it('AC-6908.5: 글 줄은 formatClinicReport 글 그대로이고 어느 줄도 노란 바탕·경고 색이 아니다(금액 줄 "–"도 보통 줄)', () => {
    draw(data({ daily: [DAILY[0]!, UNCONFIRMED] }))
    pick('어제 일일보고')
    const { text } = textOf('daily', UNCONFIRMED)
    const lines = Array.from(reportBox().children)
    expect(lines.map((line) => line.textContent)).toEqual(text.split('\n'))
    expect(lines.map((line) => line.textContent)).toContain('총진료비        –')
    for (const line of lines) expect(classesOf(line)).toEqual(['block', 'min-h-5.5'])
    expect(reportBox().textContent).not.toContain('확인 필요')
  })

  it('AC-6908.5: [복사]는 누를 수 있고 글 전체를 복사한다', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    draw(data({ daily: [DAILY[0]!, UNCONFIRMED] }))
    pick('어제 일일보고')
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '복사' }))
    })
    const { text } = textOf('daily', UNCONFIRMED)
    expect(writeText).toHaveBeenCalledWith(text)
    expect(text).toContain('건당진료비      –')
    expect(text).toContain('고생하셨습니다 !!')
  })

  it("AC-6908.5: ok가 false인 벌의 '이 기간은 보고를 확정할 수 없어요'는 그대로다", () => {
    draw(data({ daily: [UNCONFIRMED, { ok: false, period: '2026-11-13', reason: '가짜 사유 글' }] }))
    expect(screen.getByText('이 기간은 보고를 확정할 수 없어요')).toBeTruthy()
    expect(screen.getByText('비트 원본 통계에서 11월 13일 숫자를 확인해 주세요. 이유: 가짜 사유 글')).toBeTruthy()
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBe('true')
  })
})

// stats-tabs REQ-9110 AC-9110.2: [비트에서 불러오기] → [이 기간 불러오기] 이름 바꾸기는 통계 화면 글만이다. 보고 글(lib/clinicReport/reportText.ts, 대시보드도 씀)은 그대로다.
// 이 기기에서 불러올 수 있는 통계 화면(문맥 있음)에서 불러온 뒤 보이는 글 줄 · 안내 줄을 reportText 글자 그대로 손으로 적어 견준다(formatClinicReport를 답으로 쓰지 않는다)
describe('AC-9110.2: 보고 글(reportText)은 그대로다', () => {
  // numbers(TODAY, { financeUnconfirmed: true })의 오늘 일일보고 글(0.13.0 전 도우미가 금액을 세지 않은 벌, 금액 줄은 '–')
  const LINES = [
    HOSPITAL,
    '2026년 11월 13일 금요일',
    '',
    '총환                  120명',
    '신환                  20명',
    '재진                  100명',
    '총진료비        –',
    '조합청구액      –',
    '입금액 (현금)         –',
    '       (카드)         –',
    '       (계좌이체)     –',
    '비급여          –',
    '',
    '도수                10명',
    '씨암블락              3명',
    '크라이오              1명',
    '쏘노                2명',
    '충격파               5명',
    '',
    '건당진료비      –',
    '',
    '신환 내원경로',
    '소개                  0명',
    '간판                  0명',
    '인터넷                0명',
    '기타                  0명',
    '',
    '고생하셨습니다 !!',
  ]
  const NOTES = [
    '총환은 내원 건수 기준이며, 건당진료비는 총진료비 ÷ 총환에서 원 미만을 버립니다.',
    '입금액은 비트 원본 수납 구분에 따라 현금·카드·계좌이체를 각각 집계하며 서로 합산하거나 재분류하지 않습니다.',
    '신환 내원경로의 0은 요청에 따른 고정값이며 실제 유입 집계가 아닙니다.',
    '치료 인원은 치료별 당일 환자 중복을 제외한 값입니다.',
    '이 기간은 환불·변경수납·예치금 또는 연결 중복이 있어 지금 도우미가 금액을 세지 않았습니다(–). 도우미를 0.13.0으로 올린 뒤 [비트에서 불러오기]를 다시 하면 채워집니다.',
  ]

  it('AC-9110.2: 불러온 보고 글 줄 · 안내 줄은 reportText 글자 그대로이고, 금액을 세지 않은 벌의 안내는 reportText의 [비트에서 불러오기]를 그대로 쓴다([이 기간 불러오기]로 바꾸지 않음)', () => {
    render(
      <BitLoadContext.Provider value={{ onLoad: vi.fn(), busy: false, loading: false }}>
        <ReportSection report={data({ daily: [numbers(TODAY, { financeUnconfirmed: true }), DAILY[1]!] })} hospitalName={HOSPITAL} today={TODAY} saved />
      </BitLoadContext.Provider>,
    )
    expect(shownLines()).toEqual(LINES)
    const how = screen.getByRole('button', { name: '어떻게 세나요?' })
    fireEvent.click(how)
    const body = document.getElementById(how.getAttribute('aria-controls')!)!
    expect(Array.from(body.querySelectorAll('li')).map((li) => li.lastElementChild!.textContent)).toEqual(NOTES)
    const section = screen.getByRole('heading', { level: 2, name: '원장님 보고 문장' }).closest('section')!
    expect(section.textContent).toContain('[비트에서 불러오기]를 다시 하면 채워집니다.')
    expect(section.textContent).not.toContain('이 기간 불러오기')
  })
})

describe('AC-513.6: ok: false 벌', () => {
  const BAD: ClinicReportNumbers = { ok: false, period: '2026-11-12', reason: '가짜 사유 글' }

  it('AC-513.6: "이 기간은 보고를 확정할 수 없어요" + 비트 원본 통계 안내이고 글·[복사]가 없다', () => {
    draw(data({ daily: [DAILY[0]!, BAD] }))
    pick('어제 일일보고')
    expect(screen.getByText('이 기간은 보고를 확정할 수 없어요')).toBeTruthy()
    expect(screen.getByText('비트 원본 통계에서 11월 12일 숫자를 확인해 주세요. 이유: 가짜 사유 글')).toBeTruthy()
    expect(screen.getByText('11월 12일 목요일')).toBeTruthy()
    expect(screen.queryByText('고생하셨습니다 !!')).toBeNull()
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-513.6: 월말 벌은 달 이름으로 안내한다', () => {
    draw(data({ monthly: [MONTHLY[0]!, { ok: false, period: '2026-10', reason: '가짜 사유 글' }] }))
    pick('지난달 월말보고')
    expect(screen.getByText('비트 원본 통계에서 10월 숫자를 확인해 주세요. 이유: 가짜 사유 글')).toBeTruthy()
  })
})

describe('AC-513.6: [복사]', () => {
  const clipboard = () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    return writeText
  }

  it('AC-513.6: 고른 벌의 글을 복사하고 2초 "복사했어요"가 된다', async () => {
    const writeText = clipboard()
    draw(data())
    pick('어제 일일보고')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '복사' }))
    })
    expect(writeText).toHaveBeenCalledWith(textOf('daily', DAILY[1]!).text)
    expect(screen.getByRole('button', { name: '복사했어요' }).className).toContain('min-w-28')
  })

  it('AC-513.6: 다른 벌을 고르면 "복사했어요" 표시가 남지 않는다', async () => {
    clipboard()
    draw(data())
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '복사' }))
    })
    pick('어제 일일보고')
    expect(screen.getByRole('button', { name: '복사' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '복사했어요' })).toBeNull()
  })
})

// stats-tabs REQ-9104: 보고 문장 숫자가 없는 자리는 한 줄 안내 대신 빈 자리 상자(BitEmpty)다. 단추는 통계 화면이 주는 문맥(BitLoadContext)이 있을 때만이고
// 지난 기간을 볼 때(pastView, 통계 틀이 `loadable && planLoad(today, range, 'view').past`로 넘김)는 이유 글 · 단추 없음(AC-9104.2 (마)). onLoad는 가짜 함수다
describe('AC-513.8·AC-9104.2·AC-9104.3: 비트 PC에서 불러온 자료가 없을 때 보고 문장 빈 자리', () => {
  const TITLE = '비트 PC에서 불러오면 보여요'
  const MONEY = '금액은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.'
  const PAST = '지난 기간을 볼 때는 불러와도 보고 문장이 바뀌지 않아요. 최근 기간을 골라 불러오면 보여요.'
  const LOAD = '이 기간 불러오기'
  const boxes = () => Array.from(document.querySelectorAll<HTMLElement>('[data-bit-empty]'))
  const box = () => {
    expect(boxes()).toHaveLength(1)
    return boxes()[0]!
  }
  const wordsOf = (el: HTMLElement) => Array.from(el.querySelectorAll('p')).map((p) => p.textContent)
  const withLoad = (ui: ReactElement, onLoad = vi.fn()) => <BitLoadContext.Provider value={{ onLoad, busy: false, loading: false }}>{ui}</BitLoadContext.Provider>
  const section = (over: Partial<ComponentProps<typeof ReportSection>> = {}) => <ReportSection report={null} hospitalName={HOSPITAL} today={TODAY} saved {...over} />

  it('AC-9104.2 (라)·AC-513.8: 비트 자료가 없으면 h2·옆 설명 아래 빈 자리 상자(제목 + 금액 설명)이고, 문맥이 없으면 고르기·[복사]·단추가 없다', () => {
    render(section())
    expect(wordsOf(box())).toEqual([TITLE, MONEY])
    expect(screen.queryByText(`${TITLE} · ${MONEY}`)).toBeNull()
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('비트 PC에서 불러온 숫자로 만든 보고 글')).toBeTruthy()
  })

  it('AC-9104.2·AC-9104.4: 문맥이 있으면 상자 안에 [이 기간 불러오기]가 있고 누르면 기간 카드와 같은 일(onLoad)을 한 번 부른다', () => {
    const onLoad = vi.fn()
    render(withLoad(section(), onLoad))
    fireEvent.click(within(box()).getByRole('button', { name: LOAD }))
    expect(onLoad).toHaveBeenCalledTimes(1)
  })

  it('AC-513.8: 저장된 숫자가 하나도 없으면 h2와 상자뿐이다(옆 설명 없음)', () => {
    render(section({ saved: false }))
    expect(wordsOf(box())).toEqual([TITLE, MONEY])
    expect(screen.queryByText('비트 PC에서 불러온 숫자로 만든 보고 글')).toBeNull()
  })

  it('AC-9104.3·AC-513.8: 불러왔지만 고른 벌 숫자가 없으면(불러온 뒤 날이 바뀜) 글 자리에 같은 상자 · 단추이고 [복사]가 막힌다. 숫자 있는 벌은 상자가 없다', () => {
    render(withLoad(section({ report: data({ daily: [numbers('2026-11-12')] }) })))
    expect(wordsOf(box())).toEqual([TITLE, MONEY])
    expect(within(box()).getByRole('button', { name: LOAD })).toBeTruthy()
    expect(screen.getByRole('button', { name: '복사' }).getAttribute('aria-disabled')).toBe('true')
    pick('어제 일일보고')
    expect(screen.getByText('고생하셨습니다 !!')).toBeTruthy()
    expect(boxes()).toHaveLength(0)
  })

  it('AC-9104.3: 월말보고도 숫자가 없으면 같은 상자다', () => {
    render(withLoad(section({ report: data({ monthly: [MONTHLY[1]!] }) })))
    pick('이번 달 월말보고')
    expect(wordsOf(box())).toEqual([TITLE, MONEY])
    pick('지난달 월말보고')
    expect(boxes()).toHaveLength(0)
  })

  it('AC-9104.3·AC-1707.4: [고른 기간 보고]가 있으면 처음은 상자가 없고, 비트 자료 없이 옛 넷을 고르면 같은 상자 · 단추다', () => {
    render(withLoad(section({ pick: { label: '2026년 10월 1일 – 31일', text: '가짜 보고 글' } })))
    expect(boxes()).toHaveLength(0)
    pick('오늘 일일보고')
    expect(wordsOf(box())).toEqual([TITLE, MONEY])
    expect(within(box()).getByRole('button', { name: LOAD })).toBeTruthy()
  })

  it('AC-9104.2 (마): pastView면 제목은 그대로이고 설명이 지난 기간 글이며, 문맥이 있어도 단추가 없다', () => {
    const onLoad = vi.fn()
    render(withLoad(section({ pastView: true }), onLoad))
    expect(wordsOf(box())).toEqual([TITLE, PAST])
    expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
    expect(screen.queryByText(MONEY)).toBeNull()
    cleanup()
    // 불러온 뒤 숫자가 없는 벌(옛 넷 글 자리)도 같다
    render(withLoad(section({ pastView: true, report: data({ daily: [numbers('2026-11-12')] }) }), onLoad))
    expect(wordsOf(box())).toEqual([TITLE, PAST])
    expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('AC-9104.2 (마): pastView를 주지 않거나 거짓이면 금액 설명 + 단추다', () => {
    render(withLoad(section({ pastView: false })))
    expect(wordsOf(box())).toEqual([TITLE, MONEY])
    expect(within(box()).getByRole('button', { name: LOAD })).toBeTruthy()
  })

  it('AC-9104.5·AC-8812.2: 의사랑 의원(uis)은 상자 대신 지금 셀 수 없음 안내이고, 문맥이 있어도 단추가 없다', () => {
    render(withLoad(section({ uis: true })))
    expect(boxes()).toHaveLength(0)
    expect(screen.getByText(UIS_NA).parentElement!.textContent).toBe(`${UIS_NA} · ${UIS_WHY.report}`)
    expect(screen.queryByText(TITLE)).toBeNull()
    expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
  })
})

// ── 고른 기간 보고 (stats-period REQ-1707) ─────────────────
describe('AC-1707.1·AC-1707.3·AC-1707.4: [고른 기간 보고]', () => {
  const PICK_TEXT = '2026년 10월 1일 – 31일 환자는 하루 평균 42명, 신환 120명·재진 980명입니다. 하루 평균은 9월보다 3명(7.6%) 늘었습니다.'
  const PICK: PickReport = { label: '2026년 10월 1일 – 31일', text: PICK_TEXT }
  const drawPick = (report: ReportData | null, pickReport: PickReport | null = PICK) =>
    render(<ReportSection report={report} hospitalName={HOSPITAL} today={TODAY} saved pick={pickReport} />)
  const buttonsOf = () => within(screen.getByRole('group', { name: '보고 고르기' })).getAllByRole('button')

  it('AC-1707.1: 고르기에 들어오면 단추는 [고른 기간 보고]가 맨 앞인 다섯이고 [고른 기간 보고]가 눌려 있다', () => {
    drawPick(data())
    expect(buttonsOf().map((b) => b.textContent)).toEqual(['고른 기간 보고', '오늘 일일보고', '어제 일일보고', '이번 달 월말보고', '지난달 월말보고'])
    expect(buttonsOf().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false'])
    expect(screen.getByText(PICK_TEXT)).toBeTruthy()
  })

  it('AC-1707.1: 옛 넷을 누르면 지금 글이고, [고른 기간 보고]로 돌아오면 고른 기간 글이다', () => {
    drawPick(data())
    pick('어제 일일보고')
    expect(screen.queryByText(PICK_TEXT)).toBeNull()
    expect(reportBox()).toBeTruthy()
    pick('고른 기간 보고')
    expect(screen.getByText(PICK_TEXT)).toBeTruthy()
  })

  it('AC-1707.1: pick이 null이면(빠른 단추) 넷뿐이고 지금과 같다', () => {
    drawPick(data(), null)
    expect(buttonsOf().map((b) => b.textContent)).toEqual(['오늘 일일보고', '어제 일일보고', '이번 달 월말보고', '지난달 월말보고'])
  })

  it('AC-1707.3: 고른 기간 글이 있으면 [복사]를 누를 수 있다', () => {
    drawPick(data())
    expect(screen.getByRole('button', { name: /복사/ }).getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-1707.3: current 자료가 없으면 "{label}은 자료가 없어 보고 문장을 만들 수 없어요."이고 [복사]는 누를 수 없다', () => {
    drawPick(data(), { label: '2026년 10월 1일 – 31일', text: null })
    expect(screen.getByText('2026년 10월 1일 – 31일은 자료가 없어 보고 문장을 만들 수 없어요.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /복사/ }).getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-1707.4: 비트에서 불러오지 않았어도(report null) [고른 기간 보고] 글은 저장된 숫자로 보이고 옛 넷은 "비트 PC에서 불러오면 보여요"다', () => {
    drawPick(null)
    expect(buttonsOf()).toHaveLength(5)
    expect(screen.getByText(PICK_TEXT)).toBeTruthy()
    expect(screen.queryByText('비트 PC에서 불러오면 보여요')).toBeNull()
    pick('오늘 일일보고')
    expect(screen.queryByText(PICK_TEXT)).toBeNull()
    expect(screen.getByText('비트 PC에서 불러오면 보여요')).toBeTruthy()
    expect(screen.getByRole('button', { name: /복사/ }).getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-4403.4: 모든 날에 90일초진이 있는 고른 기간 글(신환·90일초진·재진)도 글 그대로 한 덩이로 보인다', () => {
    const text = '2026년 10월 1일 – 31일 환자는 하루 평균 42명, 신환 120명·90일초진 60명·재진 920명입니다. 하루 평균은 9월보다 3명(7.6%) 늘었습니다.'
    drawPick(data(), { label: '2026년 10월 1일 – 31일', text })
    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.getByRole('button', { name: /복사/ }).getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-1707.4: 비트 자료도 고른 기간도 없으면(report null, pick null) 지금처럼 안내 한 줄뿐이다', () => {
    drawPick(null, null)
    expect(screen.queryByRole('group', { name: '보고 고르기' })).toBeNull()
    expect(screen.getByText('비트 PC에서 불러오면 보여요')).toBeTruthy()
  })
})

// ── 월간 보고서 (stats-insights REQ-6108 AC-6108.1~AC-6108.3, 시안 docs/mockups/stats-insights ⑧) ─────────────
// 오늘 2026-11-13 → 고를 수 있는 달 = 2025-12 ~ 2026-11. 저장된 날: 11월·10월·9월·2025년 12월. 숫자·이름·차트번호는 지어낸 가짜다
describe('AC-6108.1·AC-6108.2·AC-6108.3·AC-9109.3·AC-9104.6: 월간 보고서 칸', () => {
  // stats-tabs AC-9109.3 이유 한 줄(requirements.md 글 그대로)
  const MONTHLY_NONE = '최근 12달에 저장된 달이 없어서 만들 보고서가 없어요.'
  const G_DOSU: StatsRxGroup = { id: 'g1', name: '도수', codes: ['MM01'], sortOrder: 0 }
  const DOSU = groupKey(G_DOSU.codes, G_DOSU)
  const day = (ymd: string, patients: number, newPatients: number): DayPayload => ({
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients, returning: patients - newPatients, unknown: 0 },
    rx: [],
    groups: [{ id: DOSU, patients: 10, newPatients: 0, returning: 10 }],
    revisit: { cohort: newPatients, within7: null, within14: null },
  })
  const DAYS = [day('2025-12-01', 400, 20), day('2026-09-07', 600, 50), day('2026-10-05', 700, 40), day('2026-11-02', 100, 5)]
  const wideOf = (over: Partial<WideDays> = {}): WideDays => ({ state: 'ready', days: DAYS, retry: vi.fn(), ...over })
  // roughTotal = 총액이 없는(확인 필요로 저장된) 날의 참고 금액(bit-total AC-6901.3). 둘 다 null이면 금액을 모르는 옛 날
  const salesDay = (date: string, total: number | null, roughTotal: number | null = null) => ({ date, total, roughTotal, dayCodes: false }) as unknown as SavedRevenueDay
  const CHART = '99001' // 가짜 차트번호
  const SLOT: CalSlotRow = { day: '2026-10-05', staffId: 's1', staffName: '김시행', kindId: 'dosu', kindName: '도수', status: 'came', auto: null, start: 540, len: 60, chart: CHART }
  const CALENDAR: StatsCalendarShown = {
    rows: [{ day: '2026-10-05', staffId: 's1', staffName: '김시행', kindId: 'dosu', kindName: '도수', status: 'came', auto: null, origDay: null, gMoved: false }],
    today: TODAY,
    onReread: vi.fn(),
    slots: { rows: [SLOT], offs: [] },
    settings: { kinds: [{ id: 'dosu', name: '도수', len: 30, color: null, words: ['도수'] }], staff: [{ id: 's1', name: '김선생', mark: '김', color: 'blueberry' }], openHour: 9, closeHour: 18, sunday: false },
  }
  const printSpy = vi.fn()

  const monthlyEl = (over: { wide?: WideDays; goal?: GoalRead<Goal>; revision?: number } = {}) => (
    <StatsCard title="원장님 보고 문장">
      <MonthlyReportSection
        today={TODAY}
        hospitalName={HOSPITAL}
        wide={over.wide ?? wideOf()}
        groups={[G_DOSU]}
        calendar={CALENDAR}
        bit={null}
        goal={over.goal}
        revision={over.revision ?? 0}
      />
    </StatsCard>
  )
  const drawMonthly = (over: { wide?: WideDays; goal?: GoalRead<Goal>; revision?: number } = {}) => render(monthlyEl(over))
  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))))
  const goalReadsOf = (month: string) => vi.mocked(loadGoal).mock.calls.filter(([, asked]) => asked === month).length
  const monthGroup = () => screen.getByRole('group', { name: '달' })
  const paperTitle = () => screen.getByRole('heading', { level: 4 })
  const paperEl = () => document.querySelector('[data-print-report]') as HTMLElement

  beforeEach(() => {
    vi.mocked(loadGoal).mockReset()
    vi.mocked(loadGoal).mockResolvedValue({ visits: 1000, newPatients: null, revenue: null })
    revenueStore.loadDays.mockReset()
    revenueStore.loadDays.mockResolvedValue([salesDay('2026-09-07', 50_000_000), salesDay('2026-10-05', 110_000_000)])
    printSpy.mockReset()
    window.print = printSpy
  })

  it("AC-10009.1·AC-6108.1: 제목 '월간 보고서'(카드 안 h3) 아래 달 고르기 = 최근 12달 가운데 저장된 달(새 달부터)이고 처음은 지난달이다", async () => {
    drawMonthly()
    expect(screen.getByRole('heading', { level: 3, name: '월간 보고서' })).toBeTruthy()
    expect(within(monthGroup()).getAllByRole('button').map((b) => b.textContent)).toEqual(['2026년 11월', '10월', '9월', '2025년 12월'])
    expect(within(monthGroup()).getByRole('button', { name: '10월' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(monthGroup()).getByRole('button', { name: '9월' }).getAttribute('aria-pressed')).toBe('false')
    expect(paperTitle().textContent).toContain('2026년 10월 통계 보고')
    expect(screen.getByText('튼튼의원 · 11월 13일 뽑음')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('내원 700건 / 목표 1,000건 · 70%')).toBeTruthy())
  })

  it('AC-6108.1: [인쇄]를 누르면 window.print()를 부르고, 달 고르기·[인쇄]는 보고서 종이 밖이다(인쇄에 나오지 않는다)', () => {
    drawMonthly()
    fireEvent.click(screen.getByRole('button', { name: '인쇄' }))
    expect(printSpy).toHaveBeenCalledTimes(1)
    expect(paperEl().contains(monthGroup())).toBe(false)
    expect(paperEl().contains(screen.getByRole('button', { name: '인쇄' }))).toBe(false)
  })

  it('AC-6108.2: 고른 달의 목표(loadGoal)와 그 달·앞 달 하루 매출을 읽고, 다른 달을 고르면 그 달 보고서로 바뀐다', async () => {
    drawMonthly()
    await waitFor(() => expect(screen.getByText('110,000,000원')).toBeTruthy())
    expect(loadGoal).toHaveBeenCalledWith(expect.anything(), '2026-10')
    expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-10-31' })
    fireEvent.click(within(monthGroup()).getByRole('button', { name: '9월' }))
    expect(within(monthGroup()).getByRole('button', { name: '9월' }).getAttribute('aria-pressed')).toBe('true')
    expect(paperTitle().textContent).toContain('2026년 9월 통계 보고')
    await waitFor(() => expect(loadGoal).toHaveBeenCalledWith(expect.anything(), '2026-09'))
    expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-08-01', to: '2026-09-30' })
  })

  it('AC-6901.3·AC-6906.2·AC-6902.1~AC-6902.3: 확인 필요로 저장된 날도 참고 금액(roughTotal)으로 더하고 금액을 모르는 날은 빼며, 매출 글 세 곳은 원 단위다', async () => {
    vi.mocked(loadGoal).mockResolvedValue({ visits: 1000, newPatients: null, revenue: 100_000_000 })
    revenueStore.loadDays.mockResolvedValue([
      salesDay('2026-09-07', 50_000_000),
      salesDay('2026-09-08', null),
      salesDay('2026-10-05', 110_000_000),
      salesDay('2026-10-06', null, 4_980_450),
      salesDay('2026-10-07', null),
    ])
    drawMonthly()
    await waitFor(() => expect(within(paperEl()).getByText('114,980,450원')).toBeTruthy())
    expect(within(paperEl()).getByText('매출 114,980,450원 / 목표 100,000,000원 · 114%')).toBeTruthy()
    expect(within(paperEl()).getByText('매출 · 9월보다 130% 많아요 (50,000,000원 → 114,980,450원)')).toBeTruthy()
    expect(paperEl().textContent).not.toContain('만 원')
  })

  it('AC-10009.1·AC-6108.2: 이번 달은 요약 칸 목표 훅이 읽은 이번 달 목표를 쓰고 따로 읽지 않는다', async () => {
    drawMonthly({ goal: { visits: 200, newPatients: null, revenue: null } })
    fireEvent.click(within(monthGroup()).getByRole('button', { name: '2026년 11월' }))
    expect(paperTitle().textContent).toContain('2026년 11월 통계 보고')
    expect(screen.getByText('내원 100건 / 목표 200건 · 50%')).toBeTruthy()
    await waitFor(() => expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-10-01', to: '2026-11-12' }))
    expect(loadGoal).not.toHaveBeenCalledWith(expect.anything(), '2026-11')
  })

  it('AC-6108.4: 이번 달 하루 매출은 어제(11월 12일)까지만 읽는다 — 넓은 하루·목표 칸과 같은 끝이다. 지난 달은 그 달 끝까지다', async () => {
    drawMonthly()
    await waitFor(() => expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-10-31' }))
    fireEvent.click(within(monthGroup()).getByRole('button', { name: '2026년 11월' }))
    await waitFor(() => expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-10-01', to: '2026-11-12' }))
    expect(revenueStore.loadDays).not.toHaveBeenCalledWith({ from: '2026-10-01', to: '2026-11-30' })
    expect(revenueStore.loadDays).not.toHaveBeenCalledWith({ from: '2026-10-01', to: TODAY })
  })

  it('AC-10009.1·AC-6108.5·AC-6102.6: revision이 늘면(비트에서 불러오기·저장·매출 읽기가 끝남) 고른 달 매출·목표를 다시 읽고, 다시 읽는 동안 앞 값(매출 칸·목표 줄)을 그대로 둔다', async () => {
    const view = drawMonthly()
    await waitFor(() => expect(screen.getByText('110,000,000원')).toBeTruthy())
    await waitFor(() => expect(screen.getByText('내원 700건 / 목표 1,000건 · 70%')).toBeTruthy())
    let finishSales!: (rows: SavedRevenueDay[]) => void
    let finishGoal!: (goal: Goal) => void
    revenueStore.loadDays.mockImplementationOnce(() => new Promise((resolve) => (finishSales = resolve)))
    vi.mocked(loadGoal).mockImplementationOnce(() => new Promise((resolve) => (finishGoal = resolve)))
    view.rerender(monthlyEl({ revision: 1 }))
    // 다시 그린 바로 그때부터 앞 값 — 매출 칸·목표 줄이 사라지지 않는다
    expect(screen.getByText('110,000,000원')).toBeTruthy()
    expect(screen.getByText('내원 700건 / 목표 1,000건 · 70%')).toBeTruthy()
    await settle()
    expect(revenueStore.loadDays).toHaveBeenCalledTimes(2)
    expect(goalReadsOf('2026-10')).toBe(2)
    expect(screen.getByText('110,000,000원')).toBeTruthy()
    expect(screen.getByText('내원 700건 / 목표 1,000건 · 70%')).toBeTruthy()
    await act(async () => finishSales([salesDay('2026-09-07', 50_000_000), salesDay('2026-10-05', 130_000_000)]))
    expect(screen.getByText('130,000,000원')).toBeTruthy()
    expect(screen.getByText('내원 700건 / 목표 1,000건 · 70%')).toBeTruthy()
    await act(async () => finishGoal({ visits: 1400, newPatients: null, revenue: null }))
    expect(screen.getByText('내원 700건 / 목표 1,400건 · 50%')).toBeTruthy()
    expect(screen.queryByText('110,000,000원')).toBeNull()
  })

  it('AC-6108.5: 다른 달을 고르면 앞 달 매출을 새 달 칸에 보이지 않는다(새 달은 읽는 중)', async () => {
    drawMonthly()
    await waitFor(() => expect(screen.getByText('110,000,000원')).toBeTruthy())
    revenueStore.loadDays.mockImplementationOnce(() => new Promise(() => undefined))
    fireEvent.click(within(monthGroup()).getByRole('button', { name: '9월' }))
    await settle()
    expect(paperTitle().textContent).toContain('2026년 9월 통계 보고')
    expect(screen.queryByText('110,000,000원')).toBeNull()
    expect(within(paperEl()).queryByText('매출')).toBeNull()
  })

  it('AC-6108.2: 매출·목표 읽기가 실패하면 종이 밖에 오류 카드 + [다시 읽기]이고 그 칸만 빼고 그린다. [다시 읽기]는 다시 읽는다', async () => {
    revenueStore.loadDays.mockRejectedValueOnce(new Error('가짜 실패'))
    drawMonthly()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('E-STATS-READ-FAILED')
    expect(paperEl().contains(alert)).toBe(false)
    expect(within(paperEl()).queryByText('매출')).toBeNull()
    expect(paperTitle().textContent).toContain('2026년 10월 통계 보고')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(screen.getByText('110,000,000원')).toBeTruthy())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-6108.1·AC-9109.3: 넓은 하루 읽기가 읽는 중이면 제목뿐이고(이유 한 줄 없음), 실패면 오류 카드 + [다시 읽기](넓은 읽기를 다시)다', () => {
    drawMonthly({ wide: wideOf({ state: 'reading', days: [] }) })
    const region = screen.getByRole('region', { name: '월간 보고서' })
    const heading = within(region).getByRole('heading', { level: 3, name: '월간 보고서' })
    expect(Array.from(region.children)).toEqual([heading.parentElement])
    expect(screen.queryByRole('group', { name: '달' })).toBeNull()
    expect(screen.queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(screen.queryByText(MONTHLY_NONE)).toBeNull()
    cleanup()
    const retry = vi.fn()
    drawMonthly({ wide: wideOf({ state: 'failed', days: [], retry }) })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(paperEl()).toBeNull()
    expect(screen.queryByText(MONTHLY_NONE)).toBeNull()
  })

  // stats-tabs REQ-9109 AC-9109.3: 칸은 늘 자리를 지킨다(지금 '칸을 그리지 않음'이 바뀜, 시안 ?s=report-quiet · notes.md §8)
  it('AC-9109.3: 이번 달 포함 최근 12달에 저장된 날이 든 달이 없으면 칸은 있고 제목 아래 이유 한 줄이며 달 고르기·[인쇄]·종이가 없다', () => {
    for (const days of [[day('2025-11-20', 300, 10)], []]) {
      drawMonthly({ wide: wideOf({ days }) })
      expect(screen.getByRole('heading', { level: 3, name: '월간 보고서' })).toBeTruthy()
      const line = screen.getByText(MONTHLY_NONE)
      expect(line.tagName).toBe('P')
      expect(line.className.split(/\s+/)).toEqual(expect.arrayContaining(['mt-3', 'text-st-15', 'leading-6', 'text-st-ink-2']))
      expect(screen.queryByRole('group', { name: '달' })).toBeNull()
      expect(screen.queryByRole('button', { name: '인쇄' })).toBeNull()
      expect(paperEl()).toBeNull()
      cleanup()
    }
  })

  it('AC-9109.3: 저장된 달이 있으면 이유 한 줄 없이 지금 그대로(달 고르기 · [인쇄] · 종이)다', () => {
    drawMonthly()
    expect(screen.queryByText(MONTHLY_NONE)).toBeNull()
    expect(monthGroup()).toBeTruthy()
    expect(paperEl()).not.toBeNull()
  })

  it('AC-9104.6·AC-6108.3: 비트에서 안 불러온 기기는 몇 번까지 받나·신환 1명당 매출 칸이 제목까지 없고(빈 자리 상자·단추도 없음), 차트번호는 화면 어디에도 없다', async () => {
    const { container } = render(<BitLoadContext.Provider value={{ onLoad: vi.fn(), busy: false, loading: false }}>{monthlyEl()}</BitLoadContext.Provider>)
    await waitFor(() => expect(screen.getByText('110,000,000원')).toBeTruthy())
    expect(container.querySelector('[data-bit-empty]')).toBeNull()
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    const titles = within(paperEl())
      .getAllByRole('heading', { level: 5 })
      .map((h) => h.textContent)
    expect(titles).toContain('예약 빈자리 (최근 8주)')
    expect(titles).not.toContain('몇 번까지 받나')
    expect(titles).not.toContain('신환 1명당 매출')
    expect(container.textContent).not.toContain(CHART)
  })
})

// ── 의사랑 의원 월간 보고서 (uisarang-upload REQ-8817, design.md §10-6, 시안 ?s=monthly) ─────────────
// 부르는 쪽이 넘기는 uis(AC-8817.5)를 받아 고른 달 처방·나이대·덮은 날을 함께 읽고 의사랑 칸 셋을 그린다. 숫자·코드는 이 파일에서 지어낸 가짜다
describe('AC-8817.1~AC-8817.6: 의사랑 의원 월간 보고서 칸', () => {
  const G_DOSU: StatsRxGroup = { id: 'g1', name: '도수', codes: ['MM01'], sortOrder: 0 }
  // 의사랑 날 줄(묶음 숫자 없음). 10월 진료한 날 = 5일·6일, 9월 = 7일
  const uisDay = (ymd: string, patients: number, newPatients: number): DayPayload => ({
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients, returning: patients - newPatients, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  })
  const DAYS = [uisDay('2026-09-07', 600, 50), uisDay('2026-10-05', 700, 40), uisDay('2026-10-06', 800, 60)]
  const wide: WideDays = { state: 'ready', days: DAYS, retry: vi.fn() }
  const OCT_RX = { kind: 'rx' as const, from: '2026-10-01', to: '2026-10-31', payload: { v: 1 as const, rows: [{ code: 'MM01', name: '가짜 도수', qty: 186, amount: 13_020_000 }], total: null }, updatedAt: '2026-11-01T00:00:00Z' }
  const OCT_AGE = { kind: 'age' as const, from: '2026-10-05', to: '2026-10-05', payload: { v: 1 as const, patients: 3, newPatients: 0, bands: [0, 0, 0, 0, 3, 0, 0, 0, 0, 0], newBands: Array(10).fill(0) }, updatedAt: '2026-11-01T00:00:00Z' }
  const COVERED = [{ from: '2025-11-13', to: '2026-11-12' }]
  const salesDay = (date: string, total: number) => ({ date, total, roughTotal: null, dayCodes: false }) as unknown as SavedRevenueDay
  const NA = '의사랑 엑셀로는 셀 수 없어요'

  const el = (over: { revision?: number } = {}) => (
    <StatsCard title="원장님 보고 문장">
      <MonthlyReportSection today={TODAY} hospitalName={HOSPITAL} wide={wide} groups={[G_DOSU]} revision={over.revision ?? 0} uis />
    </StatsCard>
  )
  const paperEl = () => document.querySelector('[data-print-report]') as HTMLElement
  const titles = () => within(paperEl()).getAllByRole('heading', { level: 5 }).map((h) => h.textContent)
  const itemsOf = (title: string) =>
    within(within(paperEl()).getByRole('heading', { level: 5, name: title }).closest('section')!)
      .getAllByRole('listitem')
      .map((li) => li.textContent)
  const uisCalls = () => vi.mocked(readUisPeriods).mock.calls.map(([kind, range]) => [kind, range.from, range.to])
  const monthGroup = () => screen.getByRole('group', { name: '달' })

  beforeEach(() => {
    vi.mocked(loadGoal).mockReset()
    vi.mocked(loadGoal).mockResolvedValue({ visits: 1000, newPatients: null, revenue: null })
    revenueStore.loadDays.mockReset()
    revenueStore.loadDays.mockResolvedValue([salesDay('2026-09-07', 50_000_000), salesDay('2026-10-05', 110_000_000)])
    vi.mocked(readUisPeriods).mockReset()
    vi.mocked(readUisPeriods).mockImplementation((async (kind: 'rx' | 'age') => (kind === 'rx' ? [OCT_RX] : [OCT_AGE])) as typeof readUisPeriods)
    vi.mocked(readCoverage).mockReset()
    vi.mocked(readCoverage).mockResolvedValue(COVERED)
  })

  it('AC-8817.1~AC-8817.4: 치료별 자리에 묶음별 처방량, 그다음 나이대 (내원), 맨 끝 셀 수 없어요 두 줄이고 몇 번까지 받나·신환 1명당 매출 칸은 없다', async () => {
    render(el())
    await waitFor(() => expect(titles()).toContain('묶음별 처방량'))
    expect(titles()).toEqual(['한 달 요약', '목표', '달라진 것', '내원 흐름 (최근 12달)', '묶음별 처방량', '나이대 (내원)', NA])
    expect(itemsOf('묶음별 처방량')).toEqual(['도수 처방량 186 · 총액 13,020,000원'])
    expect(itemsOf('나이대 (내원)')).toEqual(['40대 3건 · 100.0%', '아래쪽 표가 없는 진료한 날 1일은 빼고 셌어요.'])
    expect(itemsOf(NA)).toEqual(['몇 번까지 받나 · 환자마다 다시 온 날을 알 수 없어요.', '신환 1명당 매출 · 환자마다 낸 돈을 알 수 없어요.'])
    for (const gone of ['치료별', '몇 번까지 받나', '신환 1명당 매출']) expect(titles()).not.toContain(gone)
    // 한 달 요약은 지금 셈 그대로(날 숫자·매출)
    const summary = within(within(paperEl()).getByRole('heading', { level: 5, name: '한 달 요약' }).closest('section')!)
    expect(summary.getByText('1,500')).toBeTruthy()
    await waitFor(() => expect(summary.getByText('110,000,000원')).toBeTruthy())
    expect(paperEl().textContent).not.toContain('가짜 도수')
  })

  it('AC-8817.5: 고른 달 범위(10월 1일~31일)의 처방 줄·나이대 줄·덮은 날을 읽고, 다른 달을 고르면 그 달 범위로 다시 읽는다', async () => {
    render(el())
    await waitFor(() => expect(titles()).toContain('묶음별 처방량'))
    expect(uisCalls()).toEqual([
      ['rx', '2026-10-01', '2026-10-31'],
      ['age', '2026-10-01', '2026-10-31'],
    ])
    expect(vi.mocked(readCoverage).mock.calls.map(([range]) => [range.from, range.to])).toEqual([['2026-10-01', '2026-10-31']])
    fireEvent.click(within(monthGroup()).getByRole('button', { name: '9월' }))
    await waitFor(() => expect(uisCalls()).toContainEqual(['rx', '2026-09-01', '2026-09-30']))
    expect(uisCalls()).toContainEqual(['age', '2026-09-01', '2026-09-30'])
    expect(vi.mocked(readCoverage)).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-09-30' })
    // 9월은 처방 줄이 덮지 않는다 → 한 줄 안내
    await waitFor(() => expect(itemsOf('묶음별 처방량')).toEqual(['처방 엑셀이 모자라요 · 1일 치가 없어요: 9월 7일']))
  })

  it('AC-8817.5: revision이 오르면 처방·나이대·덮은 날을 다시 읽는다', async () => {
    const view = render(el())
    await waitFor(() => expect(titles()).toContain('묶음별 처방량'))
    view.rerender(el({ revision: 1 }))
    await waitFor(() => expect(vi.mocked(readUisPeriods)).toHaveBeenCalledTimes(4))
    expect(vi.mocked(readCoverage)).toHaveBeenCalledTimes(2)
    expect(titles()).toContain('묶음별 처방량')
  })

  it('AC-8817.5: 읽지 못하면 종이 밖에 E-UIS-READ-FAILED 오류 카드 + [다시 읽기]이고, 종이는 그 두 칸만 빼고 그린다. [다시 읽기]는 다시 읽는다', async () => {
    vi.mocked(readUisPeriods).mockRejectedValueOnce(new Error('가짜 실패'))
    render(el())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('E-UIS-READ-FAILED')
    expect(paperEl().contains(alert)).toBe(false)
    expect(titles()).not.toContain('묶음별 처방량')
    expect(titles()).not.toContain('나이대 (내원)')
    expect(titles().at(-1)).toBe(NA)
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(titles()).toContain('묶음별 처방량'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-8817.6: 비트 의원(uis 없음·거짓)은 의사랑 읽기를 하지 않고 의사랑 칸이 없다', async () => {
    const bitEls = [
      <MonthlyReportSection key="none" today={TODAY} hospitalName={HOSPITAL} wide={wide} groups={[G_DOSU]} />,
      <MonthlyReportSection key="false" today={TODAY} hospitalName={HOSPITAL} wide={wide} groups={[G_DOSU]} uis={false} />,
    ]
    for (const section of bitEls) {
      const view = render(<StatsCard title="원장님 보고 문장">{section}</StatsCard>)
      await waitFor(() => expect(within(paperEl()).getByText('110,000,000원')).toBeTruthy())
      for (const title of ['묶음별 처방량', '나이대 (내원)', NA]) expect(titles()).not.toContain(title)
      view.unmount()
    }
    expect(readUisPeriods).not.toHaveBeenCalled()
    expect(readCoverage).not.toHaveBeenCalled()
  })
})

// ── clinic-profile: 보고 받는 사람 글의 호칭·통계 틀이 병원 정보를 칸마다 넘김 (REQ-6606 AC-6606.1~6606.3, design.md 8절) ──
describe('AC-6606.3: 보고 문장 칸 제목의 호칭', () => {
  it("AC-6606.3: 호칭을 주면 제목이 '{호칭} 보고 문장'이고, 주지 않으면 '원장님 보고 문장'이다", () => {
    render(<ReportSection report={data()} hospitalName={HOSPITAL} today={TODAY} saved honorific="대표원장님" />)
    expect(screen.getByRole('heading', { level: 2, name: '대표원장님 보고 문장' })).toBeTruthy()
    expect(screen.queryByText('원장님 보고 문장')).toBeNull()
    cleanup()
    draw(data())
    expect(screen.getByRole('heading', { level: 2, name: '원장님 보고 문장' })).toBeTruthy()
  })

  it('AC-6606.3: 저장된 숫자가 없을 때 제목도 호칭이다', () => {
    render(<ReportSection report={null} hospitalName={HOSPITAL} today={TODAY} saved={false} honorific="선생님" />)
    expect(screen.getByRole('heading', { level: 2, name: '선생님 보고 문장' })).toBeTruthy()
  })
})

// 병원 정보 → 칸 값(옛 통계 틀 StatsSections를 지우며 칸 부품을 바로 그린다, spec stats-board AC-10027.8): 틀이 하던 대로
// 호칭은 늘 병원 정보 값(읽는 중 · 실패 · 줄 없음이면 기본값 원장님), 진료시간은 저장된 줄이 있을 때만, 휴진일은 늘 넘긴다
describe('AC-6606.1·AC-6606.2·AC-6606.3·AC-10027.8: 병원 정보(호칭 · 진료시간 · 휴진일)를 칸마다 넘긴다', () => {
  const MIX: PatientMix = { total: { people: 10, visits: 12 }, compared: false, age: [], insurance: [], city: [], town: [] }
  const filled = (...values: number[]) => [...values, ...Array<number>(VISIT_HOURS.length - values.length).fill(0)]
  const BIT: BitSectionsView = {
    kind: 'ready',
    mix: { all: MIX, new: MIX },
    hours: {
      hours: [...VISIT_HOURS],
      rows: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, openDays: 1, cells: filled(2, 3) })),
      unknown: 0,
      peak: { weekday: 1, hour: 9, average: 3 },
    },
    doctors: { kind: 'single' },
  }
  const profileView = (over: { state?: ClinicProfileView['state']; saved?: boolean; honorific?: Honorific; closedDates?: string[] } = {}): ClinicProfileView => ({
    state: over.state ?? 'ready',
    profile: { displayName: null, phone: null, address: null, honorific: over.honorific ?? '원장님', hours: [...DEFAULT_HOURS], closedDates: over.closedDates ?? [], staff: [], logoPath: null, emr: 'bit' },
    saved: over.saved ?? true,
    signupName: HOSPITAL,
    signupPhone: null,
    name: HOSPITAL,
    logoDataUrl: null,
    reload: () => undefined,
  })
  // 2026-11-02(월) ~ 11-12(목) 문 연 날(일요일 빼고), 11/11(수)은 병원 휴진일이라 줄이 없다
  const holidayDay = (ymd: string, patients: number): DayPayload => ({
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 0, returning: patients, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  })
  const WIDE_DAYS = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-09', '2026-11-10', '2026-11-12'].map((ymd) =>
    holidayDay(ymd, 90),
  )
  // 보고 카드(호칭 제목 카드 + 보고 칸) · 진료 운영 칸(시간대별 접수 · 휴일에 따라)
  const statsEl = (tab: 'report' | 'ops') => {
    const view = clinic.view as ClinicProfileView
    return tab === 'report' ? (
      <StatsCard id="stats-report" title={reportTitle(view.profile.honorific)}>
        <ReportSection report={null} hospitalName={HOSPITAL} today={TODAY} saved={false} honorific={view.profile.honorific} />
      </StatsCard>
    ) : (
      <>
        <VisitHoursSection view={BIT} range={statsRange(TODAY, '30d')} hours={view.saved ? view.profile.hours : null} />
        <HolidaySection today={TODAY} wide={{ state: 'ready', days: WIDE_DAYS, retry: vi.fn() }} closedDates={view.profile.closedDates} />
      </>
    )
  }
  const drawStats = (tab: 'report' | 'ops' = 'report') => render(statsEl(tab))
  const reportCard = () => document.getElementById('stats-report')!
  const holidayCells = () =>
    within(screen.getByRole('table', { name: '휴일에 따라 하루 평균 내원' }))
      .getAllByRole('row')
      .slice(1)
      .map((tr) => within(tr).getAllByRole('cell')[1]!.textContent)
  const hoursHead = () =>
    within(screen.getByRole('table', { name: '요일·시간마다 하루 평균 접수 (건)' }))
      .getAllByRole('columnheader')
      .slice(1)
      .map((th) => th.textContent)

  beforeEach(() => {
    vi.mocked(loadGoal).mockReset()
    vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: null })
    revenueStore.loadDays.mockReset()
    revenueStore.loadDays.mockResolvedValue([])
  })

  it("AC-6606.3: 보고 카드 제목(h2)이 '{호칭} 보고 문장' 하나다(같은 제목 칸 규칙 그대로)", () => {
    clinic.view = profileView({ honorific: '선생님' })
    drawStats()
    expect(within(reportCard()).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['선생님 보고 문장'])
    expect(within(reportCard()).queryByRole('heading', { level: 3, name: '선생님 보고 문장' })).toBeNull()
  })

  it('AC-6606.1: 저장된 진료시간으로 시간대별 접수를 접고 휴진 요일 줄을 뺀다', () => {
    clinic.view = profileView()
    drawStats('ops')
    expect(hoursHead()).toEqual(['9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시'])
    expect(screen.getByText('9시~17시, 그 밖의 접수는 맨 앞·맨 뒤 칸에 더했어요')).toBeTruthy()
  })

  it('AC-6606.2: 병원 휴진일을 휴일에 따라 칸에 넘긴다', () => {
    clinic.view = profileView({ closedDates: ['2026-11-11'] })
    drawStats('ops')
    expect(holidayCells()).toEqual(['7일', '1일', '1일'])
  })

  it.each<[string, ClinicProfileView]>([
    ['읽는 중', profileView({ state: 'loading', saved: false })],
    ['읽기 실패', profileView({ state: 'failed', saved: false })],
    ['병원 정보 줄 없음', profileView({ saved: false })],
  ])('AC-6606.1·AC-6606.3: %s이면 지금처럼 원장님 · 8시~20시 칸이다', (_name, view) => {
    clinic.view = view
    const { rerender } = drawStats()
    expect(within(reportCard()).getByRole('heading', { level: 2, name: '원장님 보고 문장' })).toBeTruthy()
    rerender(statsEl('ops'))
    expect(hoursHead()).toEqual(VISIT_HOURS.map((hour) => `${hour}시`))
  })
})

// ── 보는 의원 저장한 보고 (stats-snapshot REQ-4205, design.md §4 '보고', 시안 docs/mockups/stats-snapshot ?s=report) ─────────────────
// report.saved = 그 병원 비트 PC가 저장한 숫자 벌(일일 = 자료 끝 날, 월말 = 그 달·앞 달). 보고 칸의 오늘은 저장한 날(자료 끝 날 + 1일)이다.
// 단추 글은 지금 그대로('시안과 다른 곳'). 숫자·저장 시각은 지어낸 값이다
describe('AC-4205.1·AC-4205.2·AC-4205.3: 보는 의원 저장한 보고(report.saved)', () => {
  const SAVED = { stamp: '12월 3일 08:52', day: '2026-12-03', asOf: '2026-12-02' }
  const S_DAILY = [numbers('2026-12-02', { totalVisits: 142 })]
  const S_MONTHLY = [numbers('2026-12', { totalVisits: 300 }), numbers('2026-11', { totalVisits: 2900 })]
  const savedData = (over: Partial<ReportData> = {}): ReportData => ({
    numbers: { daily: S_DAILY, monthly: S_MONTHLY },
    loadedAt: '08:52',
    closedToday: false,
    saved: SAVED,
    ...over,
  })
  const NOTE = '12월 3일 08:52 저장한 숫자예요. 오늘 보고는 그 병원 비트 PC에서만 볼 수 있어요.'
  // 보는 사람의 오늘(저장한 날보다 뒤). 보고 칸은 이 날이 아니라 저장한 날로 고른다
  const LATER = '2026-12-05'
  const drawSaved = (report: ReportData | null, pickReport: PickReport | null = null) =>
    render(<ReportSection report={report} hospitalName={HOSPITAL} today={LATER} saved pick={pickReport} />)
  const buttonsOf = () => within(screen.getByRole('group', { name: '보고 고르기' })).getAllByRole('button')
  const savedLines = (mode: ClinicReportMode, n: ClinicReportNumbers) => {
    const result = formatClinicReport({ mode, numbers: n, hospitalName: HOSPITAL }, SAVED.day)
    if ('error' in result) throw new Error(result.error)
    return result.text.split('\n')
  }

  it("AC-4205.1: 단추는 지금 글 그대로 '어제 일일보고'·'이번 달 월말보고'·'지난달 월말보고'이고 '오늘 일일보고'가 없으며 처음 눌린 것은 '어제 일일보고'다", () => {
    drawSaved(savedData())
    expect(buttonsOf().map((b) => b.textContent)).toEqual(['어제 일일보고', '이번 달 월말보고', '지난달 월말보고'])
    expect(buttonsOf().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect(screen.queryByRole('button', { name: '오늘 일일보고' })).toBeNull()
  })

  it('AC-4205.1: 보고 칸의 오늘은 저장한 날이라 어제 = 자료 끝 날 벌, 이번 달 = 그 달 벌, 지난달 = 앞 달 벌의 글이다(보는 사람의 오늘과 상관없음)', () => {
    drawSaved(savedData())
    expect(shownLines()).toEqual(savedLines('daily', S_DAILY[0]!))
    pick('이번 달 월말보고')
    expect(shownLines()).toEqual(savedLines('monthly', S_MONTHLY[0]!))
    pick('지난달 월말보고')
    expect(shownLines()).toEqual(savedLines('monthly', S_MONTHLY[1]!))
  })

  it("AC-4205.1: 1일에 저장했으면 숫자가 없는 '이번 달 월말보고'도 없고 '어제 일일보고'·'지난달 월말보고' 둘이다", () => {
    const first = { stamp: '12월 1일 08:40', day: '2026-12-01', asOf: '2026-11-30' }
    drawSaved(savedData({ numbers: { daily: [numbers('2026-11-30')], monthly: [numbers('2026-11'), numbers('2026-10')] }, saved: first }))
    expect(buttonsOf().map((b) => b.textContent)).toEqual(['어제 일일보고', '지난달 월말보고'])
    expect(buttonsOf()[0]!.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('11월 30일 월요일')).toBeTruthy()
    pick('지난달 월말보고')
    expect(screen.getByText('11월 1일 – 11월 30일')).toBeTruthy()
  })

  it('AC-4205.1: [고른 기간 보고]가 있으면 그것이 맨 앞이고 처음 눌려 있다(지금 규칙)', () => {
    const PICK: PickReport = { label: '2026년 10월 1일 – 31일', text: '가짜 고른 기간 글' }
    drawSaved(savedData(), PICK)
    expect(buttonsOf().map((b) => b.textContent)).toEqual(['고른 기간 보고', '어제 일일보고', '이번 달 월말보고', '지난달 월말보고'])
    expect(buttonsOf().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false'])
    expect(screen.getByText('가짜 고른 기간 글')).toBeTruthy()
  })

  it("AC-4205.1: 저장한 보고가 나중에 와도(처음엔 null) 처음 눌린 것은 '어제 일일보고'다", () => {
    const { rerender } = drawSaved(null)
    expect(screen.queryByRole('group', { name: '보고 고르기' })).toBeNull()
    rerender(<ReportSection report={savedData()} hospitalName={HOSPITAL} today={LATER} saved />)
    expect(buttonsOf().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect(shownLines()).toEqual(savedLines('daily', S_DAILY[0]!))
  })

  it("AC-4205.2: 날짜 줄 — 어제는 지금 그대로, '이번 달 월말보고'는 {그 달 1일} – {자료 끝 날}('· 오늘까지 불러온 숫자예요' 없음), 지난달은 지금 그대로다", () => {
    drawSaved(savedData())
    expect(screen.getByText('12월 2일 수요일')).toBeTruthy()
    pick('이번 달 월말보고')
    expect(screen.getByText('12월 1일 – 12월 2일')).toBeTruthy()
    expect(screen.queryByText(/오늘까지 불러온 숫자예요/)).toBeNull()
    pick('지난달 월말보고')
    expect(screen.getByText('11월 1일 – 11월 30일')).toBeTruthy()
  })

  it('AC-4205.2: 보고 글 아래(글·[복사] 줄 다음, 개인정보 줄 앞)에 저장 안내 한 줄이 작은 흐린 글로 있고, 벌을 바꿔도 그대로다', () => {
    drawSaved(savedData())
    const note = screen.getByText(NOTE)
    expect(classesOf(note)).toEqual(expect.arrayContaining(['text-small', 'text-muted']))
    const copy = screen.getByRole('button', { name: /복사/ })
    const shield = screen.getByText('보고 문장은 숫자만 쓰고 환자 이름은 쓰지 않아요.')
    expect(copy.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(note.compareDocumentPosition(shield) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(reportBox().compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    pick('지난달 월말보고')
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.getAllByText(/저장한 숫자예요/)).toHaveLength(1)
  })

  it("AC-4205.3: saved가 없으면 지금 그대로 — '오늘 일일보고'가 있고 처음 눌려 있으며 저장 안내 줄이 없다", () => {
    draw(data())
    expect(within(screen.getByRole('group', { name: '보고 고르기' })).getAllByRole('button').map((b) => b.textContent)).toEqual([
      '오늘 일일보고',
      '어제 일일보고',
      '이번 달 월말보고',
      '지난달 월말보고',
    ])
    expect(screen.getByRole('button', { name: '오늘 일일보고' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText(/저장한 숫자예요/)).toBeNull()
    pick('이번 달 월말보고')
    expect(screen.getByText('11월 1일 – 11월 13일 · 오늘까지 불러온 숫자예요')).toBeTruthy()
  })
})
