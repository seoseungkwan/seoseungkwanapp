// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HiddenTabsProvider } from '@/components/shell/role'
import { ds } from '@/components/ui/classes'
import { listDaySales } from '@/lib/storage/daySales'
import { loadInventory } from '@/lib/storage/inventory'
import { listNotices, ruleAlerts, sourceStates, unreadCount } from '@/lib/storage/notices'
import { ruleChangeAlerts } from '@/lib/storage/ruleChanges'
import type { WarrantyItem } from '@/types/contacts'
import type { InvItem } from '@/types/inventory'
import type { RuleAlert as RuleAlertRow } from '@/types/notices'
import type { DayPayload } from '@/types/payload'
import { BitDashboard } from './live/BitDashboard'
import { DashboardSkeleton } from './live/DashboardSkeleton'
import { readBitDays, type ReadResult } from './live/readBitDays'
import { saveBitDays } from './live/saveBitDays'
import { StatusHeader } from './live/ReadStatus'
import { RuleAlert } from './notices/RuleAlert'
import { METRIC_ROW, METRIC_ROW_SALES } from './summary/DailySection'
import { recentSpark } from './summary/view'
import { WarrantyNotice } from './warranty/WarrantyNotice'

// 대시보드 배치 — 시안 B 그대로 (ui-mockb REQ-17204 · AC-17204.1~.5, design.md §5 대시보드, notes/gap.md 3-2, 시안 docs/mockups/ui-glow/b ?p=1 dashboard()).
// 칸 · 단추 · 링크 · 글은 지금 대시보드 그대로이고 자리 · 모양 · 등장 차례만 시안을 따른다. 숫자 · 제목 · 이름은 모두 지어낸 값이다(환자 자료 없음).
// 읽기 · 저장소는 가짜이고 진짜 Supabase · 서버 · 비트에 붙지 않는다. jsdom은 CSS를 계산하지 않는다 → 차례 · 표시(data-*) · class · CSS 변수를 본다
vi.mock('./live/readBitDays', async (importOriginal) => {
  const real = await importOriginal<typeof import('./live/readBitDays')>()
  return { ...real, readBitDays: vi.fn() }
})
vi.mock('./live/saveBitDays', () => ({ saveBitDays: vi.fn(async () => true) }))
vi.mock('@/lib/storage/daySales', () => ({ listDaySales: vi.fn(async () => new Map()) }))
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
// 오늘(끝남) 70명 · 지난주 같은 요일(10월 26일, 끝남) 67명 → 3명 늘어남. 그 사이 진료일 몇 개
const DAYS = [day(TODAY, 10, 60), day('2026-10-31', 6, 40), day('2026-10-30', 8, 52), day('2026-10-29', 7, 50), day('2026-10-26', 7, 60)]
const GOSI: RuleAlertRow = { id: '00000000-0000-4000-8000-000000000218', noticeNo: '2026-218', title: '지어낸 고시 일부개정', ruleCount: 2 }
const inv = (over: Partial<InvItem> & Pick<InvItem, 'id' | 'name'>): InvItem => ({
  categoryId: 'c1',
  unit: '개',
  minQty: null,
  qty: 0,
  lastCountQty: null,
  lastCountedAt: null,
  expiry: null,
  vendor: null,
  unitPrice: null,
  bitCode: null,
  sortOrder: 0,
  hidden: false,
  orderedAt: null,
  ...over,
})
const LOW = inv({ id: 'a', name: '지어낸 장갑', qty: 2, minQty: 10 })
const WARRANTY: WarrantyItem = {
  equipmentId: 'e1',
  name: '지어낸 치료기',
  companyId: 'k1',
  companyName: '지어낸의료기',
  warrantyUntil: '2026-11-12',
} as WarrantyItem

type Read = { resolve(result: ReadResult): void }
const reads: Read[] = []
const answer = (result: ReadResult) =>
  act(async () => {
    reads[reads.length - 1]!.resolve(result)
  })
const AI_EMPTY = { report: null, stale: false, usage: { calls: 0, tokens: 0, costMicroUsd: 0 } }
const onBitPc = () => vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })

const drawBoard = () =>
  render(
    <BitDashboard
      today={TODAY}
      initial={{ kind: 'none' }}
      notice={(look) => <WarrantyNotice items={[WARRANTY]} today={TODAY} look={look} />}
      rules={(place) => <RuleAlert place={place} />}
    />,
  )
// 숫자가 그려지고 칸들의 읽기(재고 · 고시 · 띠)가 끝난 화면
async function dataBoard() {
  onBitPc()
  const view = drawBoard()
  await answer({ kind: 'days', days: [...DAYS] })
  await act(async () => {})
  await act(async () => {})
  return view
}

const tokens = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (el: Element | null, classes: string) => expect(tokens(el)).toEqual(expect.arrayContaining(classes.split(/\s+/).filter(Boolean)))
const region = (name: string | RegExp) => screen.getByRole('region', { name })
const todaySection = () => region('오늘 하루 분석')
const metricRow = () => todaySection().querySelector(':scope > div.grid') as HTMLElement
const metricCards = () => Array.from(metricRow().children) as HTMLElement[]
const qBand = () => screen.getByText('어떤 점검 규칙이 바뀌었나요?').closest('[data-qband]') as HTMLElement
const reportCard = () => screen.getByText('오늘 보고 문장').closest('[data-rise]') as HTMLElement
const riseDelay = (el: Element | null) => (el as HTMLElement | null)?.style.getPropertyValue('--rise-delay') ?? ''
const riseOf = (el: Element) => el.closest('[data-rise]') as HTMLElement
const expectOrder = (...els: Element[]) => {
  for (let i = 1; i < els.length; i += 1) {
    expect(els[i - 1]!.compareDocumentPosition(els[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, `${i - 1}번 → ${i}번`).toBeTruthy()
  }
}
// 읽기 프로그램이 읽는 글(꾸밈 aria-hidden을 뺀 글자)
const spoken = (el: Element) => {
  const copy = el.cloneNode(true) as Element
  for (const hidden of Array.from(copy.querySelectorAll('[aria-hidden="true"]'))) hidden.remove()
  return copy.textContent ?? ''
}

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
  vi.mocked(loadInventory).mockResolvedValue({ categories: [{ id: 'c1', name: '지어낸 분류', sortOrder: 0 }], items: [LOW] })
  vi.mocked(ruleAlerts).mockReset()
  vi.mocked(ruleAlerts).mockResolvedValue([GOSI])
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
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(AI_EMPTY), { status: 200, headers: { 'Content-Type': 'application/json' } })))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('하루 분석 줄의 매출 카드 · 처방 묶음 줄 (dash-money)', () => {
  const GROUPS = { lines: [{ name: '충격파', key: 'g1' }], defs: [], pt: null }
  const saved = { kind: 'data' as const, days: DAYS }
  const SALES = { total: 7_290_000, pay: 4_060_000, non: 3_230_000 }
  const at = (ymd: string, total: number) => [ymd, { total, pay: null, non: null }] as const
  const settle = () => act(async () => {})
  const revenueCard = () => metricCards()[6]!
  /** 마지막 비트 읽기에 넘긴 것 */
  const asked = () => vi.mocked(readBitDays).mock.calls.at(-1)![0]
  beforeEach(() => {
    vi.mocked(listDaySales).mockReset().mockResolvedValue(new Map([at(TODAY, 1_000_000), at('2026-10-31', 2_000_000)]))
    vi.mocked(saveBitDays).mockReset().mockResolvedValue(true)
  })

  it('AC-18704.1·AC-18703.2: 매출은 하루 분석 줄의 일곱째 칸(지난주 칸 다음), 묶음 줄은 바로 아래 · Q 띠 앞이고, 저장된 매출을 날짜 고르기가 되는 100일만큼 읽는다', async () => {
    onBitPc()
    render(<BitDashboard today={TODAY} initial={saved} groups={GROUPS} rules={(place) => <RuleAlert place={place} />} />)
    await settle()
    await settle()
    expectOrder(todaySection(), region('오늘 처방 묶음'), qBand())
    expect(metricCards()).toHaveLength(7)
    expect(metricCards()[5]!.textContent).toContain('지난주 같은 요일보다')
    hasAll(metricRow(), METRIC_ROW_SALES)
    expect(within(todaySection()).getByText('숫자 7개와 보고 문장에 적용')).toBeTruthy()
    expect(listDaySales).toHaveBeenCalledExactlyOnceWith({ from: '2026-07-25', to: TODAY })
    expect(spoken(revenueCard())).toBe('오늘 매출100만원')
  })

  it('AC-18704.2: 날짜 고르기로 앞 날로 가면 그 날 매출이다', async () => {
    onBitPc()
    render(<BitDashboard today={TODAY} initial={saved} groups={GROUPS} />)
    await settle()
    fireEvent.click(within(screen.getByRole('group', { name: '날짜 고르기' })).getByRole('button', { name: '이전 날' }))
    fireEvent.click(within(screen.getByRole('group', { name: '날짜 고르기' })).getByRole('button', { name: '이전 날' }))
    expect(spoken(region('10월 31일 하루 분석'))).toContain('매출200만원')
    expect(region('10월 31일 처방 묶음')).toBeTruthy()
  })

  it('AC-18703.3·AC-18702.3: 비트에서 읽은 오늘 매출이 오면 그 값을 보이고, 날 줄이 저장된 뒤 오늘 줄에 실어 한 번 더 저장한다', async () => {
    onBitPc()
    render(<BitDashboard today={TODAY} initial={saved} groups={GROUPS} />)
    await settle()
    await act(async () => asked().onDays?.([...DAYS], '12345678'))
    await answer({ kind: 'days', days: [...DAYS] })
    expect(spoken(revenueCard())).toBe('오늘 매출100만원') // 매출이 오기 전에는 저장된 값
    await act(async () => asked().onSales?.(SALES, '12345678'))
    expect(spoken(revenueCard())).toBe('오늘 매출729만원급여 406 · 비급여 323')
    expect(vi.mocked(saveBitDays).mock.calls.map(([args]) => args)).toEqual([
      { today: TODAY, days: DAYS, institutionCode: '12345678' },
      { today: TODAY, days: [DAYS[0]], institutionCode: '12345678', sales: SALES },
    ])
  })

  it('AC-18702.2·AC-18704.4: 저장된 오늘 매출이 없으면 비트를 읽는 동안 "읽는 중", 못 읽고 끝나면 "아직 안 올라왔어요"이고 매출은 저장하지 않는다', async () => {
    vi.mocked(listDaySales).mockResolvedValue(new Map())
    onBitPc()
    render(<BitDashboard today={TODAY} initial={saved} groups={GROUPS} />)
    await settle()
    expect(spoken(revenueCard())).toBe('오늘 매출–읽는 중')
    await act(async () => asked().onDays?.([...DAYS], null))
    await answer({ kind: 'days', days: [...DAYS] })
    expect(spoken(revenueCard())).toBe('오늘 매출–읽는 중')
    await act(async () => asked().onSales?.(null, null))
    expect(spoken(revenueCard())).toBe('오늘 매출–아직 안 올라왔어요')
    expect(saveBitDays).toHaveBeenCalledTimes(1)
  })

  it('AC-18702.2: 다시 읽기에서 매출만 못 읽으면 앞서 읽은 매출을 치우고 저장된 매출을 다시 읽어 보인다', async () => {
    onBitPc()
    render(<BitDashboard today={TODAY} initial={saved} groups={GROUPS} />)
    await settle()
    await act(async () => asked().onDays?.([...DAYS], '12345678'))
    await answer({ kind: 'days', days: [...DAYS] })
    await act(async () => asked().onSales?.(SALES, '12345678'))
    expect(spoken(revenueCard())).toContain('오늘 매출729만원')
    expect(listDaySales).toHaveBeenCalledTimes(1)
    vi.mocked(listDaySales).mockResolvedValue(new Map([at(TODAY, 9_000_000)])) // 그사이 다른 길로 올라온 더 새 매출
    await act(async () => asked().onSales?.(null, '12345678'))
    await settle()
    expect(listDaySales).toHaveBeenCalledTimes(2)
    expect(spoken(revenueCard())).toBe('오늘 매출900만원')
  })

  it('AC-18702.2: 날 줄을 저장하는 동안 화면을 떠났으면 그 회차의 매출을 실어 다시 저장하지 않는다(새 줄을 옛 줄로 덮지 않게)', async () => {
    let done: (saved: boolean) => void = () => {}
    vi.mocked(saveBitDays).mockImplementation(() => new Promise((resolve) => (done = resolve)))
    onBitPc()
    const view = render(<BitDashboard today={TODAY} initial={saved} groups={GROUPS} />)
    await settle()
    await act(async () => asked().onDays?.([...DAYS], null))
    await act(async () => asked().onSales?.(SALES, null))
    view.unmount()
    await act(async () => done(true))
    expect(saveBitDays).toHaveBeenCalledTimes(1)
  })

  it('AC-18702.3: 묶음을 읽지 못했거나 날 줄이 저장되지 않았으면 매출도 저장하지 않는다', async () => {
    onBitPc()
    render(<BitDashboard today={TODAY} initial={saved} groups={null} />)
    await settle()
    await act(async () => asked().onDays?.([...DAYS], null))
    await act(async () => asked().onSales?.(SALES, null))
    expect(saveBitDays).not.toHaveBeenCalled()
    cleanup()
    vi.mocked(saveBitDays).mockResolvedValue(false)
    render(<BitDashboard today={TODAY} initial={saved} groups={GROUPS} />)
    await settle()
    await act(async () => asked().onDays?.([...DAYS], null))
    await act(async () => asked().onSales?.(SALES, null))
    expect(saveBitDays).toHaveBeenCalledTimes(1)
  })

  it('AC-18704.5: 통계 탭이 숨겨진 계정은 매출을 읽지도 보이지도 않는다', async () => {
    onBitPc()
    render(
      <HiddenTabsProvider hidden={['/stats']}>
        <BitDashboard today={TODAY} initial={saved} groups={GROUPS} />
      </HiddenTabsProvider>,
    )
    await settle()
    expect(listDaySales).not.toHaveBeenCalled()
    expect(region('오늘 처방 묶음')).toBeTruthy()
    expect(metricCards()).toHaveLength(6)
    hasAll(metricRow(), METRIC_ROW)
    expect(within(todaySection()).getByText('숫자 6개와 보고 문장에 적용')).toBeTruthy()
  })
})

describe('대시보드 차례 (AC-17204.1)', () => {
  it('AC-17204.1: 위에서 아래로 머리말 → 오늘 하루(숫자) → Q 띠 → [왼쪽 보고 문장 · 기간별 흐름(환자 수 추이) | 오른쪽 재고 · 무상 수리 · 고시·공지] → AI 경영 리포트 → 나머지 그래프 셋 → 사전점검 → 기능 목차다', async () => {
    await dataBoard()
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(spoken(h1)).toBe('오늘 환자는 70명이에요.')
    const flow = region('기간별 흐름')
    expectOrder(
      h1,
      todaySection(),
      qBand(),
      reportCard(),
      flow,
      region('재고'),
      region('무상 수리'),
      region('고시·공지'),
      region('우리 병원 AI 경영 리포트'),
      screen.getByRole('group', { name: '신환 재방문율' }),
      screen.getByRole('group', { name: '요일별 환자 수' }),
      screen.getByRole('group', { name: '처방 상위' }),
      screen.getByRole('heading', { level: 2, name: '지금 바로 쓸 수 있어요' }),
      region('기능 목차'),
    )
    // 두 칸: 왼쪽(1.67) 보고 문장 · 기간별 흐름, 오른쪽(1) 재고 · 무상 수리 · 고시·공지
    const main = reportCard().closest('[data-part="main"]') as HTMLElement
    const side = region('재고').closest('[data-part="side"]') as HTMLElement
    expect(main).not.toBeNull()
    expect(side).not.toBeNull()
    expect(main.contains(flow)).toBe(true)
    expect(side.contains(region('무상 수리'))).toBe(true)
    expect(side.contains(region('고시·공지'))).toBe(true)
    expect(main.parentElement).toBe(side.parentElement)
    hasAll(main, 'flex-[1.67]')
    hasAll(side, 'flex-1')
    // 나머지 그래프 셋은 두 칸 격자 카드이고 기간별 흐름 카드 밖이다
    const more = screen.getByRole('group', { name: '신환 재방문율' }).parentElement as HTMLElement
    hasAll(more, 'grid grid-cols-2')
    expect(flow.contains(more)).toBe(false)
  })

  it('AC-17204.1: "오늘 하루" 제목 줄 오른쪽에 날짜 고르기가 있고, 환자 수 추이 카드 제목 줄에 기간 단추 · 달 넘기기 · "통계에서 보기"(/stats)가 있으며 [표로 보기]는 그래프 아래 글 링크다', async () => {
    await dataBoard()
    const titleRow = todaySection().firstElementChild as HTMLElement
    expect(within(titleRow).getByRole('heading', { level: 2, name: '오늘 하루 분석' })).toBeTruthy()
    expect(within(titleRow).getByRole('group', { name: '날짜 고르기' })).toBeTruthy()
    expect(within(titleRow).getByText('숫자 7개와 보고 문장에 적용')).toBeTruthy()
    const flow = region('기간별 흐름')
    const head = flow.firstElementChild as HTMLElement
    for (const name of ['최근 7일', '최근 30일', '최근 90일']) expect(within(head).getByRole('button', { name })).toBeTruthy()
    expect(within(head).getByRole('group', { name: '추이 조회 기간' })).toBeTruthy()
    expect(within(head).getByRole('group', { name: '기간 옮기기' })).toBeTruthy() // 달 넘기기(통계 탭 기간 고르기 그대로)
    expect(within(head).getByRole('link', { name: '통계에서 보기' }).getAttribute('href')).toBe('/stats')
    expect(within(flow).getByRole('heading', { level: 3, name: '환자 수 추이' })).toBeTruthy()
    hasAll(within(flow).getByRole('button', { name: '표로 보기' }), ds.link)
    // 처방 상위 [묶음 고치기]는 그 카드 제목 줄에 그대로다
    expect(within(screen.getByRole('group', { name: '처방 상위' })).getByRole('link', { name: '묶음 만들기' }).getAttribute('href')).toBe('/stats')
  })

  it('AC-17204.1: 이 계정에게 통계 탭이 숨겨져 있으면(관리자만 보는 탭) 환자 수 추이 카드에 "통계에서 보기"를 그리지 않는다 — 눌러도 대시보드로 되돌아오기 때문', async () => {
    onBitPc()
    render(
      <HiddenTabsProvider hidden={['/stats']}>
        <BitDashboard
          today={TODAY}
          initial={{ kind: 'none' }}
          notice={(look) => <WarrantyNotice items={[WARRANTY]} today={TODAY} look={look} />}
          rules={(place) => <RuleAlert place={place} />}
        />
      </HiddenTabsProvider>,
    )
    await answer({ kind: 'days', days: [...DAYS] })
    await act(async () => {})
    await act(async () => {})
    const head = region('기간별 흐름').firstElementChild as HTMLElement
    expect(within(head).getByRole('group', { name: '추이 조회 기간' })).toBeTruthy() // 기간 단추는 그대로
    expect(within(head).queryByRole('link', { name: '통계에서 보기' })).toBeNull()
  })

  it('AC-17204.1: 다른 탭만 숨겨져 있으면 "통계에서 보기"는 그대로 있다', async () => {
    onBitPc()
    render(
      <HiddenTabsProvider hidden={['/ai-report']}>
        <BitDashboard today={TODAY} initial={{ kind: 'none' }} />
      </HiddenTabsProvider>,
    )
    await answer({ kind: 'days', days: [...DAYS] })
    await act(async () => {})
    await act(async () => {})
    const head = region('기간별 흐름').firstElementChild as HTMLElement
    expect(within(head).getByRole('link', { name: '통계에서 보기' }).getAttribute('href')).toBe('/stats')
  })

  it('AC-17204.1: 다시 읽기 실패 알림은 머리말과 "오늘 하루" 사이 온 너비 카드(테두리 뜻)이고 [다시 확인] · [연결 확인]이 그대로다', async () => {
    await dataBoard()
    fireEvent.click(screen.getByRole('button', { name: '비트에서 다시 읽기' }))
    await answer({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
    const alert = screen.getByRole('alert')
    expectOrder(screen.getByRole('heading', { level: 1 }), alert, todaySection())
    hasAll(alert, 'rounded-card border bg-surface')
    expect(tokens(alert)).not.toContain('max-w-130')
    expect(tokens(alert).some((t) => t === ds.edge.negative || t === ds.edge.attention)).toBe(true)
    expect(within(alert).getByRole('button', { name: '다시 확인' })).toBeTruthy()
    expect(within(alert).getByRole('link', { name: '연결 확인' })).toBeTruthy()
  })

  it('AC-17204.1: 숫자가 없는 화면(연결 전)은 Q 띠가 지금처럼 맨 위에 있다', async () => {
    vi.stubGlobal('chrome', undefined)
    render(<BitDashboard today={TODAY} initial={{ kind: 'none' }} rules={(place) => <RuleAlert place={place} />} />)
    await act(async () => {})
    await act(async () => {})
    const band = qBand()
    expectOrder(band, screen.getByRole('heading', { level: 1 }))
    expect(band.closest('[data-rise]')).toBeNull()
  })
})

describe('숫자 카드 여섯 + 매출 (AC-17204.2)', () => {
  it('AC-17204.2·AC-18704.1: 떨어진 숫자 카드 여섯과 매출 카드 — 격자 1.1fr repeat(4,1fr) 1.3fr 1.45fr · 사이 13px, 첫 칸 · 매출 칸 featured, 칸마다 마우스 빛(data-track)', async () => {
    await dataBoard()
    hasAll(metricRow(), 'grid grid-cols-[1.1fr_repeat(4,1fr)_1.3fr_1.45fr] gap-3.25')
    const cards = metricCards()
    expect(cards).toHaveLength(7)
    for (const card of cards) {
      expect(card.hasAttribute('data-track')).toBe(true)
      hasAll(card, ds.metric.card)
    }
    expect(cards[0]!.hasAttribute('data-featured')).toBe(true)
    hasAll(cards[0]!, ds.metric.featured)
    for (const card of cards.slice(1, 6)) expect(card.hasAttribute('data-featured')).toBe(false)
    expect(cards[6]!.hasAttribute('data-featured')).toBe(true)
    expect(cards.map((card) => card.querySelector('p')?.textContent)).toEqual(['오늘 환자 수', '신환', '90일초진', '재진', '물리치료', '지난주 같은 요일보다', '오늘 매출'])
    expect(spoken(cards[0]!)).toBe('오늘 환자 수70명')
    expect(spoken(cards[1]!)).toBe('신환10명')
  })

  it('AC-17204.2: 지난주 같은 요일보다 칸은 늘었으면 좋음 테두리, 줄었으면 나쁨 테두리다', async () => {
    await dataBoard()
    const last = metricCards()[5]!
    hasAll(last, ds.edge.positive)
    expect(spoken(last)).toContain('지난주 월요일')
    cleanup()

    reads.length = 0
    onBitPc()
    drawBoard()
    await answer({ kind: 'days', days: [day(TODAY, 5, 50), day('2026-10-26', 7, 60)] })
    hasAll(metricCards()[5]!, ds.edge.negative)
  })

  it('AC-18704.1: 일곱 칸이면 증감 글은 768px 이상에서 한 단계 작고 화살표와 한 줄이다. 매출 칸이 없으면(통계 탭 숨김) 예전 크기 그대로다', async () => {
    await dataBoard()
    hasAll(metricCards()[5]!.children[1]!, 'text-heading flex-wrap md:flex-nowrap md:text-title')
    cleanup()
    reads.length = 0
    render(
      <HiddenTabsProvider hidden={['/stats']}>
        <BitDashboard today={TODAY} initial={{ kind: 'none' }} />
      </HiddenTabsProvider>,
    )
    await answer({ kind: 'days', days: [...DAYS] })
    hasAll(metricCards()[5]!.children[1]!, 'text-heading flex-wrap')
    expect(tokens(metricCards()[5]!.children[1]!)).not.toContain('md:text-title')
    cleanup()
    // 바뀐 것이 없으면 짧은 글이라 줄이지 않는다
    reads.length = 0
    drawBoard()
    await answer({ kind: 'days', days: [day(TODAY, 10, 60), day('2026-10-26', 10, 60)] })
    expect(metricCards()[5]!.textContent).toContain('변화 없음')
    expect(tokens(metricCards()[5]!.children[1]!)).not.toContain('md:text-title')
  })

  it('AC-17204.2: 작은 선은 손에 든 진료일 최근 7개의 같은 숫자로 신환 · 90일초진 · 재진 · 물리치료 칸에만 그리고, 모르면 그리지 않는다', async () => {
    await dataBoard()
    const cards = metricCards()
    // 이 자료는 90일초진을 모른다(first90 없음) → 90일초진 칸은 값도 선도 없다. 물리치료는 묶음을 모른다(groups 없음)
    expect(cards.map((card) => card.querySelector('svg polyline') !== null)).toEqual([false, true, false, true, false, false, false])
    expect(recentSpark(DAYS, TODAY, (row) => row.totals.newPatients)).toEqual([7, 7, 8, 6, 10])
    expect(recentSpark(DAYS, TODAY, (row) => row.totals.first90)).toBeNull()
    expect(recentSpark([day(TODAY, 1, 2)], TODAY, (row) => row.totals.newPatients)).toBeNull()
    expect(recentSpark([...DAYS, day('2026-11-01', 0, 0)], '2026-10-31', (row) => row.totals.patients)).toEqual([67, 57, 60, 46])
  })

  it('AC-17204.2: 숫자가 없는 칸은 지어낸 숫자 없이 "–"와 지금 글이다(카드 모양 그대로)', async () => {
    onBitPc()
    drawBoard()
    await answer({ kind: 'days', days: [day('2026-10-26', 7, 60)] })
    const cards = metricCards()
    expect(cards).toHaveLength(7)
    expect(cards[0]!.textContent).toBe('오늘 환자 수–자료 없음')
    for (const card of cards) hasAll(card, ds.metric.card)
  })
})

describe('머리말 오른쪽 세로 칸 (AC-17204.3)', () => {
  it('AC-17204.3: 출처 꼬리표 · 읽은 시각 · [비트에서 다시 읽기]가 머리말 오른쪽 세로 칸에 차례로 있고 꼬리표 점은 data-breath다', () => {
    render(
      <StatusHeader readAt={new Date('2026-11-02T06:42:00Z').getTime()} savedAt={null} reading={false} failed={false} onReread={() => {}} bitReadable savedRefresh={null} patients={{ when: '오늘', count: 5 }} />,
    )
    const root = screen.getByRole('heading', { level: 1 }).closest('[data-rise="0"]') as HTMLElement
    const aside = root.lastElementChild as HTMLElement
    hasAll(aside, 'flex flex-col items-end')
    const chip = within(aside).getByText('비트에서 읽은 숫자')
    const dot = chip.querySelector('[data-breath]')
    expect(dot).not.toBeNull()
    expect(dot!.getAttribute('aria-hidden')).toBe('true')
    const when = within(aside).getByText('비트에서 읽은 시각 오늘 오후 3:42')
    const button = within(aside).getByRole('button', { name: '비트에서 다시 읽기' })
    expectOrder(chip, when, button)
    hasAll(button, ds.button.secondary)
  })
})

describe('읽는 중 뼈대 · 다시 읽음 알림 띠 (AC-17204.4)', () => {
  it('AC-17204.4: 뼈대는 새 배치의 카드 자리 모양(머리말 · 숫자 카드 일곱 · 두 칸 · AI · 그래프)이고 토막마다 data-glint다 — 글자는 읽기 글 하나', () => {
    const { container } = render(<DashboardSkeleton />)
    const parts = Array.from(container.querySelectorAll('[data-part]')).map((el) => el.getAttribute('data-part'))
    expect(parts).toEqual(['header', 'numbers', 'board', 'main', 'side', 'ai', 'charts'])
    const numbers = container.querySelector('[data-part="numbers"]') as HTMLElement
    hasAll(numbers, METRIC_ROW_SALES)
    expect(numbers.children).toHaveLength(7)
    for (const cell of Array.from(numbers.children)) hasAll(cell, ds.metric.card)
    const bones = container.querySelectorAll('[data-glint]')
    expect(bones.length).toBeGreaterThan(10)
    for (const bone of Array.from(bones)) expect(bone.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(container.textContent).toBe('대시보드 숫자를 불러오고 있어요')
  })

  it('AC-17204.4: [비트에서 다시 읽기]가 숫자로 끝나면 공용 알림 띠 "다시 읽었어요"(✓)가 뜬다 — 저절로 읽은 답에는 뜨지 않는다', async () => {
    await dataBoard()
    expect(document.querySelector('[data-toast]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '비트에서 다시 읽기' }))
    await answer({ kind: 'days', days: [...DAYS] })
    const toast = document.querySelector('[data-toast]') as HTMLElement
    expect(toast).not.toBeNull()
    expect(toast.getAttribute('role')).toBe('status')
    expect(toast.textContent).toBe('다시 읽었어요')
    expect(toast.querySelector('[data-icon="check"]')).not.toBeNull()
  })
})

describe('등장 차례 (AC-17204.5)', () => {
  it('AC-17204.5: 숫자 카드는 160 + i·83ms, Q 띠 540 · 보고 590 · 흐름 640 · 재고 690 · 무상 수리 740ms, 나머지는 790 + i·50ms로 떠오른다', async () => {
    await dataBoard()
    expect(metricCards().map((card) => card.hasAttribute('data-rise'))).toEqual([true, true, true, true, true, true, true])
    expect(metricCards().map(riseDelay)).toEqual(['160ms', '243ms', '326ms', '409ms', '492ms', '575ms', '658ms'])
    expect(riseDelay(riseOf(qBand()))).toBe('540ms')
    expect(riseDelay(reportCard())).toBe('590ms')
    expect(riseDelay(riseOf(region('기간별 흐름')))).toBe('640ms')
    expect(riseDelay(riseOf(region('재고')))).toBe('690ms')
    expect(riseDelay(riseOf(region('무상 수리')))).toBe('740ms')
    const rest = [
      region('고시·공지'),
      region('우리 병원 AI 경영 리포트'),
      screen.getByRole('group', { name: '신환 재방문율' }),
      screen.getByRole('group', { name: '요일별 환자 수' }),
      screen.getByRole('group', { name: '처방 상위' }),
      screen.getByRole('heading', { level: 2, name: '지금 바로 쓸 수 있어요' }),
      region('기능 목차'),
    ]
    expect(rest.map((el) => riseDelay(riseOf(el)))).toEqual(['790ms', '840ms', '890ms', '940ms', '990ms', '1040ms', '1090ms'])
  })
})
