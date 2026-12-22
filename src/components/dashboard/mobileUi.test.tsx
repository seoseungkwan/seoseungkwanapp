// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { MetricCard } from '@/components/ui/MetricCard'
import { loadInventory } from '@/lib/storage/inventory'
import { listNotices, ruleAlerts, sourceStates, unreadCount } from '@/lib/storage/notices'
import { ruleChangeAlerts } from '@/lib/storage/ruleChanges'
import type { DayPayload } from '@/types/payload'
import { BitDashboard } from './live/BitDashboard'
import { DashboardSkeleton } from './live/DashboardSkeleton'
import { readBitDays, type ReadResult } from './live/readBitDays'
import { StatusHeader } from './live/ReadStatus'
import { DailySection } from './summary/DailySection'

// 폰 화면 맞춤 — 대시보드 (mobile-ui REQ-18701 · REQ-18702, design.md §2). 768px 미만(max-md:)만 더하고 768px 이상 클래스는 그대로다.
// jsdom은 CSS를 계산하지 않는다 → 클래스에 max-md: 값이 있는지 + PC 클래스가 그대로인지 본다. 숫자 · 이름은 모두 지어낸 값이다(환자 자료 없음).
// 읽기 · 저장소는 가짜이고 진짜 Supabase · 서버 · 비트에 붙지 않는다
vi.mock('./live/readBitDays', async (importOriginal) => {
  const real = await importOriginal<typeof import('./live/readBitDays')>()
  return { ...real, readBitDays: vi.fn() }
})
vi.mock('./live/saveBitDays', () => ({ saveBitDays: vi.fn(async () => undefined) }))
vi.mock('@/workers/statsClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/workers/statsClient')>()
  return { ...real, createStatsWorker: vi.fn() }
})
vi.mock('@/lib/storage/notices', () => ({
  NOTICES_CHANGED: 'notices:changed',
  ruleAlerts: vi.fn(),
  unreadCount: vi.fn(),
  listNotices: vi.fn(),
  sourceStates: vi.fn(),
}))
vi.mock('@/lib/storage/ruleChanges', () => ({ ruleChangeAlerts: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({
    state: 'ready',
    profile: { displayName: null, phone: null, address: null, honorific: '원장님', hours: [], closedDates: [], staff: [], logoPath: null, emr: 'bit' },
    saved: true,
    signupName: '',
    signupPhone: null,
    name: '',
    logoDataUrl: null,
    reload: () => undefined,
  }),
}))

const TODAY = '2026-11-02' // 월요일
const day = (ymd: string, newPatients: number, returning: number, first90?: number): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: false,
  totals: { patients: newPatients + returning, newPatients, returning, unknown: 0, ...(first90 === undefined ? {} : { first90 }) },
  rx: [],
  groups: [],
  revisit: { cohort: newPatients, within7: 0, within14: 0 },
})
// 오늘(끝남) 70명 · 지난주 같은 요일(10월 26일) 67명 → 늘어남. 그 사이 진료일 몇 개(작은 선이 그려진다)
const DAYS = [day(TODAY, 10, 60, 4), day('2026-10-31', 6, 40, 3), day('2026-10-30', 8, 52, 2), day('2026-10-29', 7, 50, 5), day('2026-10-26', 7, 60, 1)]
const LABELS = ['오늘 환자 수', '신환', '90일초진', '재진', '물리치료', '지난주 같은 요일보다']

// 768px 이상 클래스(지금 그대로여야 하는 것)
const PC = {
  metricRow: 'grid grid-cols-[1.17fr_repeat(4,1fr)_1.25fr] gap-3.25',
  dateGroup: 'flex flex-wrap items-center justify-end gap-x-3 gap-y-1',
  headRow: 'flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-5.75 mt-4',
  aside: 'flex max-w-150 flex-col items-end gap-3',
  chipRow: 'flex flex-wrap items-center justify-end gap-x-3 gap-y-2',
  buttons: 'flex flex-wrap justify-end gap-2 max-md:grid max-md:w-full',
  board: 'mt-5.25 flex items-start gap-4.25',
  main: 'flex min-w-0 flex-[1.67] flex-col gap-4.25',
  side: 'flex min-w-0 flex-1 flex-col gap-4.25 empty:hidden',
  moreCharts: 'mt-4.25 grid grid-cols-2 gap-4.25',
  skeletonNumbers: 'mt-4.25 grid grid-cols-[1.1fr_repeat(4,1fr)_1.3fr_1.45fr] gap-3.25 md:max-lg:[--fs-metric:clamp(26px,3.47vw,34px)] md:max-lg:[--fs-title:clamp(15px,2.04vw,20px)]', // 매출까지 일곱 칸(dash-money AC-18704.1)
  skeletonBoard: 'mt-5.25 flex items-start gap-4.25',
  skeletonCharts: 'mt-4.25 grid grid-cols-2 gap-4.25',
  spark: 'absolute right-[11%] bottom-5.25 h-7.5 w-[36%] overflow-visible text-accent',
}
// 768px 미만에서 더하는 클래스
const PHONE = {
  metricRow: 'max-md:grid-cols-2 max-md:gap-2.5',
  card: 'max-md:px-4 max-md:py-4',
  label: 'max-md:block max-md:truncate',
  // 숫자 한 단계 작게: --text-metric(폰 34px) → --text-heading(28px)
  number: 'max-md:text-heading',
  // 작은 선은 폰에서 숫자 아래 제자리(떠 있지 않음)라 숫자와 겹치지 않는다
  spark: 'max-md:static max-md:mt-2 max-md:block max-md:h-6 max-md:w-full',
  dateGroup: 'max-md:justify-start max-md:w-full',
  headRow: 'max-md:flex-col max-md:items-stretch',
  aside: 'max-md:self-stretch max-md:items-start',
  chipRow: 'max-md:justify-start',
  oneColumn: 'max-md:flex-col max-md:items-stretch',
  grid1: 'max-md:grid-cols-1',
  span1: 'max-md:col-span-1',
}

const split = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element | null) => split(el?.getAttribute('class') ?? '')
const hasAll = (el: Element | null, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(split(classes)))
const phoneOnly = (el: Element | null) => classesOf(el).filter((c) => c.startsWith('max-md:'))
const sameAs = (el: Element | null, classes: string) => expect([...classesOf(el)].sort()).toEqual([...split(classes)].sort())
const region = (name: string | RegExp) => screen.getByRole('region', { name })
const metricRow = () => region('오늘 하루 분석').querySelector(':scope > div.grid') as HTMLElement
const metricCards = () => Array.from(metricRow().children) as HTMLElement[]

const drawDaily = () =>
  render(<DailySection today={TODAY} source={{ kind: 'data', days: DAYS }} dateLine={<span>지어낸 날짜 고르기</span>} />)

afterEach(() => {
  cleanup()
})

describe('REQ-18701: 대시보드 숫자 카드 — 폰 2열', () => {
  it('AC-18701.1: 768px 미만에서 숫자 카드 여섯은 2열(max-md:grid-cols-2)이고 차례는 그대로다', () => {
    drawDaily()
    hasAll(metricRow(), `${PC.metricRow} ${PHONE.metricRow}`)
    expect(metricCards()).toHaveLength(6)
    expect(metricCards().map((card) => card.firstElementChild?.textContent)).toEqual(LABELS)
  })

  it('AC-18701.2: 768px 미만에서 카드 이름은 한 줄(block · 말줄임), 숫자는 한 단계 작은 글자(text-heading), 안 여백 16px이다 — 값 있는 칸 · 빈 칸 · 지난주 칸 모두', () => {
    drawDaily()
    for (const card of metricCards()) {
      hasAll(card, PHONE.card)
      hasAll(card.firstElementChild, `${ds.metric.label} ${PHONE.label}`)
    }
    // 값 있는 칸(MetricCard)과 빈 칸(물리치료, 묶음 모름)의 숫자 줄
    const numbers = metricCards()
      .slice(0, 5)
      .map((card) => card.children[1]!)
    for (const number of numbers) hasAll(number, `${ds.metric.number} ${PHONE.number}`)
    // 지난주 칸 값 줄은 이미 text-heading이다(한 단계 작은 글자와 같음)
    hasAll(metricCards()[5]!.children[1]!, 'text-heading')
  })

  it('AC-18701.2: 768px 미만에서 작은 선은 숫자 아래 제자리(static · 온 폭)라 숫자와 겹치지 않는다', () => {
    drawDaily()
    // 작은 선(polyline이 든 svg)만 본다 — 지난주 칸의 화살표 꾸밈 svg는 작은 선이 아니다
    const lines = metricCards()
      .map((card) => card.querySelector('svg polyline')?.closest('svg') ?? null)
      .filter((svg): svg is SVGSVGElement => svg !== null)
    // 작은 선은 신환 · 90일초진 · 재진 칸에 있다(물리치료는 묶음을 몰라 없음)
    expect(lines).toHaveLength(3)
    for (const svg of lines) {
      hasAll(svg, `${PC.spark} ${PHONE.spark}`)
      // 작은 선은 숫자 줄 뒤에 온다(제자리로 놓이면 숫자 아래)
      const number = svg.parentElement!.querySelector('[data-number]')!
      expect(number.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('AC-18701.2: MetricCard compact를 켜면 폰 모양(이름 한 줄 · 숫자 작게 · 여백 · 작은 선 제자리)이 더해진다', () => {
    const { container } = render(<MetricCard label="신환" value={12} unit="명" spark={[3, 5, 4, 8]} compact />)
    const root = container.firstElementChild!
    hasAll(root, `${ds.metric.card} ${ds.metric.plain} ${PHONE.card}`)
    hasAll(root.querySelector('p'), `${ds.metric.label} ${PHONE.label}`)
    hasAll(root.querySelector('[data-number]'), `${ds.metric.number} ${ds.metric.numberPlain} ${PHONE.number}`)
    hasAll(root.querySelector('svg'), `${PC.spark} ${PHONE.spark}`)
  })

  it('AC-18701.3: compact를 켜지 않은 MetricCard(컨설팅 · 주소록 · 재고 · 직원)는 클래스가 지금 그대로다 — max-md: 없음', () => {
    const { container } = render(<MetricCard label="신환" value={12} unit="명" spark={[3, 5, 4, 8]} />)
    const root = container.firstElementChild!
    sameAs(root, `${ds.metric.card} ${ds.metric.plain}`)
    sameAs(root.querySelector('p'), ds.metric.label)
    sameAs(root.querySelector('[data-number]'), `${ds.metric.number} ${ds.metric.numberPlain}`)
    sameAs(root.querySelector('svg'), PC.spark)
    for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) expect(phoneOnly(el)).toEqual([])
  })

  it('AC-18701.3: 768px 이상 숫자 줄은 6칸 한 줄 격자 · 사이 그대로이고, 더한 것은 max-md:뿐이다', () => {
    drawDaily()
    const row = classesOf(metricRow())
    expect(row.filter((c) => !c.startsWith('max-md:')).sort()).toEqual(split(PC.metricRow).sort())
    for (const card of metricCards()) {
      hasAll(card, ds.metric.card)
      expect(classesOf(card.firstElementChild).filter((c) => !c.startsWith('max-md:')).sort()).toEqual(split(ds.metric.label).sort())
    }
    for (const card of metricCards().slice(0, 5)) {
      const pcNumber = classesOf(card.children[1]!).filter((c) => !c.startsWith('max-md:'))
      expect(pcNumber).toEqual(expect.arrayContaining(split(ds.metric.number)))
      expect(pcNumber).not.toContain('text-heading')
    }
  })

  it('AC-18701.4: 불러오는 중 뼈대의 숫자 칸도 768px 미만 2열이고, 768px 이상 격자는 그대로다', () => {
    const { container } = render(<DashboardSkeleton />)
    const numbers = container.querySelector('[data-part="numbers"]')!
    hasAll(numbers, `${PC.skeletonNumbers} ${PHONE.metricRow}`)
    expect(classesOf(numbers).filter((c) => !c.startsWith('max-md:')).sort()).toEqual(split(PC.skeletonNumbers).sort())
    expect(numbers.children).toHaveLength(7)
  })
})

describe('REQ-18702: 대시보드 머리와 아래 묶음 — 폰 왼쪽 정렬 · 한 열', () => {
  const drawHead = () =>
    render(
      <StatusHeader
        readAt={new Date('2026-11-02T06:42:00Z').getTime()}
        savedAt={null}
        reading={false}
        failed={false}
        onReread={() => {}}
        bitReadable
        savedRefresh={null}
        patients={{ when: '오늘', count: 5 }}
      />,
    )
  const headParts = () => {
    const root = screen.getByRole('heading', { level: 1 }).closest('[data-rise="0"]') as HTMLElement
    const wrap = root.lastElementChild as HTMLElement
    const aside = wrap.firstElementChild as HTMLElement
    const chipRow = aside.firstElementChild as HTMLElement
    const button = within(aside).getByRole('button', { name: '비트에서 다시 읽기' })
    return { root, aside, chipRow, buttons: button.parentElement as HTMLElement, button }
  }

  it('AC-18702.1: 768px 미만에서 읽기 상태 묶음은 세로로 쌓여 왼쪽 정렬이고, 단추는 꽉 찬 폭으로 위아래로 놓인다', () => {
    drawHead()
    const { root, aside, chipRow, buttons, button } = headParts()
    hasAll(root, PHONE.headRow)
    hasAll(aside, PHONE.aside)
    hasAll(chipRow, PHONE.chipRow)
    hasAll(buttons, 'max-md:grid max-md:w-full')
    hasAll(button, 'max-md:w-full')
  })
  it('AC-18702.1: 768px 미만에서 단추 묶음 격자는 칸이 줄 폭을 다 쓰고(오른쪽에 붙지 않음) 오른쪽 칸은 600px 제한이 없다', () => {
    drawHead()
    const { aside, buttons } = headParts()
    hasAll(buttons, 'max-md:justify-stretch')
    hasAll(aside, 'max-md:max-w-none')
    hasAll(aside, 'max-w-150')
  })

  it('AC-18702.2: 768px 미만에서 기준일 고르기 묶음은 왼쪽 정렬 · 온 폭이고 날짜 고르기가 그 안에 있다', () => {
    drawDaily()
    const group = screen.getByRole('group', { name: '일별 현황 기준일' })
    hasAll(group, `${PC.dateGroup} ${PHONE.dateGroup}`)
    expect(within(group).getByText('지어낸 날짜 고르기')).toBeTruthy()
  })

  it('AC-18702.4: 768px 이상 머리 줄 · 오른쪽 세로 칸 · 칩 줄 · 단추 줄 · 기준일 묶음 클래스는 그대로이고 더한 것은 max-md:뿐이다', () => {
    drawHead()
    const { root, aside, chipRow, buttons } = headParts()
    const pcOf = (el: Element) => classesOf(el).filter((c) => !c.startsWith('max-md:')).sort()
    expect(pcOf(root)).toEqual(split(PC.headRow).sort())
    expect(pcOf(aside)).toEqual(split(PC.aside).sort())
    expect(pcOf(chipRow)).toEqual(split(PC.chipRow).sort())
    // 단추 줄의 폰 클래스(max-md:grid · w-full)는 전부터 있었다 — 768px 이상 부분만 견준다
    expect(pcOf(buttons)).toEqual(split(PC.buttons).filter((c) => !c.startsWith('max-md:')).sort())
    cleanup()
    drawDaily()
    expect(pcOf(screen.getByRole('group', { name: '일별 현황 기준일' }))).toEqual(split(PC.dateGroup).sort())
  })
})

describe('REQ-18702: 숫자 카드 아래 묶음 — 폰 한 열 (화면 전체)', () => {
  type Read = { resolve(result: ReadResult): void }
  const reads: Read[] = []
  const AI_EMPTY = { report: null, stale: false, usage: { calls: 0, tokens: 0, costMicroUsd: 0 } }

  beforeEach(() => {
    reads.length = 0
    vi.mocked(readBitDays).mockReset()
    vi.mocked(readBitDays).mockImplementation(
      () =>
        new Promise<ReadResult>((resolve) => {
          reads.push({ resolve })
        }),
    )
    vi.mocked(loadInventory).mockReset()
    vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [] })
    vi.mocked(ruleAlerts).mockReset()
    vi.mocked(ruleAlerts).mockResolvedValue([])
    vi.mocked(ruleChangeAlerts).mockReset()
    vi.mocked(ruleChangeAlerts).mockResolvedValue([])
    vi.mocked(unreadCount).mockReset()
    vi.mocked(unreadCount).mockResolvedValue(0)
    vi.mocked(listNotices).mockReset()
    vi.mocked(listNotices).mockResolvedValue({ total: 0, unread: 0, rows: [] })
    vi.mocked(sourceStates).mockReset()
    vi.mocked(sourceStates).mockResolvedValue([])
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-02T06:42:00Z')) // 한국 오후 3시 42분
    vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(AI_EMPTY), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function dataBoard() {
    const view = render(<BitDashboard today={TODAY} initial={{ kind: 'none' }} />)
    await act(async () => {
      reads[reads.length - 1]!.resolve({ kind: 'days', days: [...DAYS] })
    })
    await act(async () => {})
    await act(async () => {})
    return view
  }

  it('AC-18702.3: 768px 미만에서 두 칸 줄(보고 문장 · 추이 | 재고 · 고시공지)은 한 열로 쌓이고, 아래 그래프 격자도 한 열(처방 상위는 한 칸 폭)이다', async () => {
    const { container } = await dataBoard()
    hasAll(container.querySelector('[data-part="board"]'), PHONE.oneColumn)
    const rank = screen.getByRole('group', { name: '처방 상위' })
    hasAll(rank.parentElement, PHONE.grid1)
    hasAll(rank, `col-span-2 ${PHONE.span1}`)
  })

  it('AC-18702.3: 불러오는 중 뼈대도 두 칸 줄 · 그래프 격자가 768px 미만 한 열이다', () => {
    const { container } = render(<DashboardSkeleton />)
    hasAll(container.querySelector('[data-part="board"]'), `${PC.skeletonBoard} ${PHONE.oneColumn}`)
    hasAll(container.querySelector('[data-part="charts"]'), `${PC.skeletonCharts} ${PHONE.grid1}`)
  })

  it('AC-18702.4: 768px 이상 두 칸 줄 · 왼쪽 · 오른쪽 칸 · 아래 그래프 격자 클래스는 그대로이고 더한 것은 max-md:뿐이다', async () => {
    const { container } = await dataBoard()
    const pcOf = (el: Element | null) => classesOf(el).filter((c) => !c.startsWith('max-md:')).sort()
    expect(pcOf(container.querySelector('[data-part="board"]'))).toEqual(split(PC.board).sort())
    expect(pcOf(container.querySelector('[data-part="main"]'))).toEqual(split(PC.main).sort())
    expect(pcOf(container.querySelector('[data-part="side"]'))).toEqual(split(PC.side).sort())
    const rank = screen.getByRole('group', { name: '처방 상위' })
    expect(pcOf(rank.parentElement)).toEqual(split(PC.moreCharts).sort())
    expect(pcOf(rank)).toContain('col-span-2')
    // 다른 두 그래프 카드는 클래스가 그대로다(폰에서도 한 칸이라 더할 것이 없음)
    for (const name of ['신환 재방문율', '요일별 환자 수']) expect(phoneOnly(screen.getByRole('group', { name }))).toEqual([])
  })
})
