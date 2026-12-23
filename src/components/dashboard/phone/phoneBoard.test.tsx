// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HiddenTabsProvider } from '@/components/shell/role'
import type { MenuPath } from '@/components/shell/menu'
import type { DaySales } from '@/lib/revenue/daySales'
import { listDaySales } from '@/lib/storage/daySales'
import { loadInventory } from '@/lib/storage/inventory'
import { listNotices, ruleAlerts, sourceStates, unreadCount } from '@/lib/storage/notices'
import { ruleChangeAlerts } from '@/lib/storage/ruleChanges'
import type { InvItem } from '@/types/inventory'
import type { NoticeView } from '@/types/notices'
import type { DayPayload } from '@/types/payload'
import { BitDashboard } from '../live/BitDashboard'
import { readBitDays, type ReadResult } from '../live/readBitDays'
import type { DashboardGroups } from '../live/rxGroups'
import { RuleAlert } from '../notices/RuleAlert'
import { WarrantyNotice } from '../warranty/WarrantyNotice'

// 폰 대시보드 머리 · 숫자 · 매출 · 처방 묶음 (specs/phone-app REQ-19306 · REQ-19308, design.md 6절, 시안 docs/mockups/phone-app 1-dashboard).
// 폭은 가짜 matchMedia로 정한다. 읽기 · 저장소는 가짜이고 숫자 · 이름은 모두 지어낸 값이다
vi.mock('../live/readBitDays', async (importOriginal) => {
  const real = await importOriginal<typeof import('../live/readBitDays')>()
  return { ...real, readBitDays: vi.fn() }
})
vi.mock('../live/saveBitDays', () => ({ saveBitDays: vi.fn(async () => undefined) }))
vi.mock('@/workers/statsClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/workers/statsClient')>()
  return { ...real, createStatsWorker: vi.fn() }
})
vi.mock('@/lib/storage/daySales', () => ({ listDaySales: vi.fn() }))
vi.mock('@/lib/storage/notices', () => ({
  NOTICES_CHANGED: 'notices:changed',
  ruleAlerts: vi.fn(),
  unreadCount: vi.fn(),
  listNotices: vi.fn(),
  sourceStates: vi.fn(),
}))
vi.mock('@/lib/storage/ruleChanges', () => ({ ruleChangeAlerts: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
const { emr } = vi.hoisted(() => ({ emr: { now: 'bit' } }))
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({
    state: 'ready',
    profile: { displayName: null, phone: null, address: null, honorific: '원장님', hours: [], closedDates: [], staff: [], logoPath: null, emr: emr.now },
    saved: true,
    signupName: '',
    signupPhone: null,
    name: '',
    logoDataUrl: null,
    reload: () => undefined,
  }),
}))

type Props = Parameters<typeof BitDashboard>[0]

const PHONE = 'screen and (width < 48rem)'
let phone = true
let listeners: (() => void)[] = []
const setPhone = (next: boolean) => {
  phone = next
  act(() => listeners.forEach((listener) => listener()))
}

const TODAY = '2026-11-02' // 월요일
const PT = 'pt-key'
type Extra = { first90?: number; partial?: boolean; groups?: { id: string; patients: number }[] }
const day = (ymd: string, newPatients: number, returning: number, { first90, partial = false, groups = [] }: Extra = {}): DayPayload =>
  ({
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial,
    // 90일초진을 아는 날(새 도우미)은 재진에서 90일초진이 빠져 있다
    totals: { patients: newPatients + returning, newPatients, returning: returning - (first90 ?? 0), unknown: 0, ...(first90 === undefined ? {} : { first90 }) },
    rx: [],
    groups: groups.map((group) => ({ ...group, qty: group.patients })),
    revisit: { cohort: newPatients, within7: 0, within14: 0 },
  }) as unknown as DayPayload
const LINES = [
  { name: '물리치료', key: PT },
  { name: '도수치료', key: 'dosu' },
  { name: '체외충격파', key: 'eswt' },
]
const DAYS = [
  day(TODAY, 6, 46, { first90: 2, partial: true, groups: [{ id: PT, patients: 27 }, { id: 'dosu', patients: 2 }, { id: 'eswt', patients: 4 }] }),
  day('2026-10-31', 5, 40, { first90: 3, groups: [{ id: PT, patients: 20 }, { id: 'dosu', patients: 1 }, { id: 'eswt', patients: 0 }] }),
  day('2026-10-26', 7, 38, { first90: 1, groups: [{ id: PT, patients: 22 }, { id: 'dosu', patients: 3 }, { id: 'eswt', patients: 5 }] }),
  day('2026-10-24', 4, 36, { first90: 1, groups: [{ id: PT, patients: 22 }, { id: 'dosu', patients: 3 }, { id: 'eswt', patients: 5 }] }),
]
const SALES = new Map<string, DaySales>([
  [TODAY, { total: 2_629_000, pay: 2_300_000, non: 320_000 }],
  ['2026-10-31', { total: 1_500_000, pay: null, non: null }],
])
const GROUPS: DashboardGroups = { lines: LINES, defs: [], pt: PT }

const reads: { resolve(result: ReadResult): void }[] = []
beforeEach(() => {
  phone = true
  listeners = []
  reads.length = 0
  emr.now = 'bit'
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === PHONE && phone
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: (_: string, listener: () => void) => {
      listeners = listeners.filter((one) => one !== listener)
    },
  }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ report: null, stale: false, usage: { calls: 0, tokens: 0, costMicroUsd: 0 } }), { status: 200 })))
  vi.mocked(readBitDays).mockReset()
  vi.mocked(readBitDays).mockImplementation(() => new Promise<ReadResult>((resolve) => reads.push({ resolve })))
  vi.mocked(listDaySales).mockReset()
  vi.mocked(listDaySales).mockResolvedValue(SALES)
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
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await act(async () => {})
}
const onRefresh = vi.fn()
async function draw(props: Partial<Props> = {}, hidden: MenuPath[] = []) {
  onRefresh.mockReset()
  const view = render(
    <HiddenTabsProvider hidden={hidden}>
      <BitDashboard
        today={TODAY}
        initial={{ kind: 'data', days: DAYS }}
        savedAt="2026-11-02T02:30:00Z"
        groups={GROUPS}
        savedRefresh={{ refreshing: false, failed: false, onRefresh }}
        {...props}
      />
    </HiddenTabsProvider>,
  )
  await settle()
  return view
}
const numbers = () => screen.getByRole('region', { name: '오늘 숫자' })
// 올라가는 숫자는 그림 글(aria-hidden)과 화면 읽기 글이 둘 다 있어 화면 읽기 글만 본다
const text = (el: Element | null) => {
  const copy = el?.cloneNode(true) as Element | undefined
  copy?.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove())
  return copy?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}
const pairs = (box: HTMLElement) => Array.from(box.querySelectorAll('dt')).map((dt) => [text(dt), text(dt.parentElement!.querySelector('dd'))])

describe('REQ-19306 폰 대시보드 첫 화면', () => {
  it('AC-19306.1: 머리는 날짜 · 읽은 때 · 한 줄 머리말 · 비교 한 줄 · 그림 단추이고 큰 단추 줄 · 꼬리표 · 연결 안내가 없다', async () => {
    await draw()
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(text(h1)).toBe('오늘 환자는 52명이에요.')
    const date = screen.getByLabelText<HTMLInputElement>('날짜 고르기')
    expect(date.type).toBe('date')
    expect(date.value).toBe(TODAY)
    expect(text(date.closest('label'))).toBe('11월 2일 월요일')
    expect(screen.getByText('마지막 저장 오전 11:30')).toBeTruthy()
    expect(screen.getByText('지난주 같은 요일 비교는 진료가 끝나면 나와요')).toBeTruthy()
    const reload = screen.getByRole('button', { name: '저장된 숫자 새로고침' })
    expect(Array.from(reload.classList)).toContain('size-11')
    expect(text(reload)).toBe('')
    expect(screen.queryByText('서버에 저장된 숫자')).toBeNull()
    expect(screen.queryByText('비트 PC 연결 안내')).toBeNull()
    expect(screen.queryByRole('button', { name: '이전 날' })).toBeNull()
    expect(screen.queryByRole('button', { name: '오늘로' })).toBeNull()
  })

  it('AC-19306.1: 다른 날을 고르면 그날 숫자 · 지난주 비교 · [오늘로]가 나오고, 범위 밖 날짜는 무시한다', async () => {
    await draw()
    const date = () => screen.getByLabelText<HTMLInputElement>('날짜 고르기')
    fireEvent.change(date(), { target: { value: '2020-01-01' } })
    expect(date().value).toBe(TODAY)
    fireEvent.change(date(), { target: { value: '2026-10-31' } })
    expect(text(screen.getByRole('heading', { level: 1 }))).toBe('10월 31일 환자는 45명이에요.')
    // 지난주 토요일(10월 24일) 40명 → 5명 늘어남
    expect(text(screen.getByText('지난주 토요일보다').parentElement)).toMatch(/^지난주 토요일보다 늘어남 5명 \(\+12\.5%\)$/)
    fireEvent.click(screen.getByRole('button', { name: '오늘로' }))
    expect(date().value).toBe(TODAY)
  })

  it('AC-19306.1: 그날 줄이 없으면 머리말은 "대시보드"이고 비교 줄이 없다', async () => {
    await draw()
    fireEvent.change(screen.getByLabelText('날짜 고르기'), { target: { value: '2026-10-30' } })
    expect(text(screen.getByRole('heading', { level: 1 }))).toBe('대시보드')
    expect(screen.queryByText(/지난주/)).toBeNull()
  })

  it('AC-19306.2: 비트를 읽을 수 없으면 저장된 숫자를 다시 읽고, 읽는 동안 막힌다', async () => {
    const view = await draw()
    fireEvent.click(screen.getByRole('button', { name: '저장된 숫자 새로고침' }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
    view.rerender(
      <HiddenTabsProvider hidden={[]}>
        <BitDashboard today={TODAY} initial={{ kind: 'data', days: DAYS }} savedAt="2026-11-02T02:30:00Z" groups={GROUPS} savedRefresh={{ refreshing: true, failed: false, onRefresh }} />
      </HiddenTabsProvider>,
    )
    await settle()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '저장된 숫자 새로고침' }).disabled).toBe(true)
    expect(screen.getByText('읽는 중')).toBeTruthy()
  })

  it('AC-19306.2: 비트를 읽을 수 있으면 비트에서 다시 읽는 단추 하나뿐이고, 읽은 시각이 나온다', async () => {
    vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })
    await draw()
    expect(screen.getByText('읽는 중')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '비트에서 다시 읽기' }).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: '저장된 숫자 새로고침' })).toBeNull()
    await act(async () => reads[0]!.resolve({ kind: 'days', days: [...DAYS] }))
    await settle()
    expect(screen.getByText('오후 3:42 읽음')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '비트에서 다시 읽기' }))
    await settle()
    expect(reads).toHaveLength(2)
  })

  it('AC-19306.2: 눌러 봤는데 비트를 읽을 수 없으면 그다음 단추는 저장된 숫자를 다시 읽는다', async () => {
    vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })
    await draw()
    await act(async () => reads[0]!.resolve({ kind: 'not-ready' }))
    fireEvent.click(screen.getByRole('button', { name: '비트에서 다시 읽기' }))
    await act(async () => reads[1]!.resolve({ kind: 'not-ready' }))
    await settle()
    expect(screen.getByText('이 PC에서 비트를 읽을 수 없어요. 연결을 확인해 주세요.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '저장된 숫자 새로고침' }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('AC-19306.2: 저장 숫자 새로고침이 실패하면 상자의 [다시 읽기]가 남고 그림 단추는 빠진다', async () => {
    await draw({ savedRefresh: { refreshing: false, failed: true, onRefresh } })
    expect(screen.queryByRole('button', { name: '저장된 숫자 새로고침' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('AC-19306.2: 의사랑은 마지막 올림 시각과 [자료 불러오기] · 올리기 칸이 머리 아래에 있다', async () => {
    emr.now = 'uisarang'
    await draw({
      uisUpload: () => <div>지어낸 올리기 칸</div>,
      uisPull: { button: <button type="button">자료 불러오기</button>, panel: <div>지어낸 알림 상자</div>, first: null },
    })
    expect(screen.getByText('마지막 올림 11:30')).toBeTruthy()
    for (const name of ['지어낸 올리기 칸', '지어낸 알림 상자']) expect(screen.getByText(name)).toBeTruthy()
    expect(screen.getByRole('button', { name: '자료 불러오기' })).toBeTruthy()
    // 셀 수 없는 두 칸은 "–"이고 까닭은 한 줄로 묶는다
    expect(pairs(numbers()).filter(([, value]) => value === '–').map(([label]) => label)).toEqual(['90일초진', '물리치료'])
    expect(screen.getByText('90일초진 · 물리치료: 의사랑 엑셀로는 셀 수 없어요')).toBeTruthy()
  })

  it('AC-19306.3: 네 숫자가 한 묶음이고 매출 칸은 금액 · 급여 · 비급여다', async () => {
    await draw()
    expect(pairs(numbers())).toEqual([
      ['신환', '6명'],
      ['90일초진', '2명'],
      ['재진', '44명'],
      ['물리치료', '27명'],
    ])
    const sales = screen.getByRole('region', { name: '오늘 매출' })
    expect(text(sales)).toMatch(/^오늘 매출\s*262만원/)
    expect(text(sales)).toContain('급여 230 · 비급여 32')
  })

  it('AC-19306.3: 모르는 값은 "–"와 까닭 한 줄이고 0을 지어내지 않는다', async () => {
    vi.mocked(listDaySales).mockResolvedValue(new Map())
    await draw({ initial: { kind: 'data', days: [day(TODAY, 6, 46, { partial: true })] }, groups: { ...GROUPS, pt: null } })
    expect(pairs(numbers())).toEqual([
      ['신환', '6명'],
      ['90일초진', '–'],
      ['재진', '46명'],
      ['물리치료', '–'],
    ])
    expect(screen.getByText('90일초진: 새 도우미(0.7.0)면 나와요')).toBeTruthy()
    expect(screen.getByText('재진: 90일초진 포함')).toBeTruthy()
    expect(screen.getByText('물리치료: 수납일지 설정에서 묶음을 고르면 나와요')).toBeTruthy()
    const sales = screen.getByRole('region', { name: '오늘 매출' })
    expect(text(sales)).toContain('–')
    expect(text(sales)).toContain('아직 안 올라왔어요')
  })

  it('AC-19306.3: 그날 줄이 없으면 네 칸 모두 "–"이고 까닭은 "자료 없음" 하나다', async () => {
    await draw()
    fireEvent.change(screen.getByLabelText('날짜 고르기'), { target: { value: '2026-10-30' } })
    const box = screen.getByRole('region', { name: '10월 30일 숫자' })
    expect(pairs(box).map(([, value]) => value)).toEqual(['–', '–', '–', '–'])
    expect(within(box).getAllByText('자료 없음')).toHaveLength(1)
  })

  it('AC-19306.3: 급여 · 비급여 나눔을 모르는 날은 그 까닭을 적고, 1억이 넘는 금액은 컴퓨터 화면처럼 억으로 끊는다', async () => {
    vi.mocked(listDaySales).mockResolvedValue(new Map([...SALES, [TODAY, { total: 123_450_000, pay: null, non: null }]]))
    await draw()
    const sales = screen.getByRole('region', { name: '오늘 매출' })
    expect(text(sales)).toContain('1억 2,345만원')
    expect(text(sales)).toContain('급여 · 비급여는 나눠 볼 수 없는 날이에요')
  })

  it('AC-19306.3: 통계 탭이 숨겨진 계정에는 매출 칸이 없다', async () => {
    await draw({}, ['/stats'])
    expect(numbers()).toBeTruthy()
    expect(screen.queryByRole('region', { name: '오늘 매출' })).toBeNull()
  })

  it('AC-19306.4: 768px 이상이면 지금 그대로(하루 분석 카드 · 큰 단추)이고, 폭을 오가도 다시 읽지 않고 고른 날이 그대로다', async () => {
    await draw()
    fireEvent.change(screen.getByLabelText('날짜 고르기'), { target: { value: '2026-10-31' } })
    setPhone(false)
    await settle()
    expect(screen.getByRole('region', { name: '10월 31일 하루 분석' })).toBeTruthy()
    expect(screen.getByText('서버에 저장된 숫자')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '10월 31일 숫자' })).toBeNull()
    setPhone(true)
    await settle()
    expect(screen.getByRole('region', { name: '10월 31일 숫자' })).toBeTruthy()
    expect(readBitDays).not.toHaveBeenCalled()
  })

  it('AC-19306.4: 폭을 오가도 고른 기간 · 펼친 줄 · 만들고 있던 AI 리포트가 그대로이고, 만들기를 두 번 부르지 않는다', async () => {
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')
    const empty = () => new Response(JSON.stringify({ report: null, stale: false, usage: { calls: 0, tokens: 0, costMicroUsd: 0 } }), { status: 200 })
    vi.stubGlobal('fetch', vi.fn((_: string, init?: RequestInit) => (init?.method === 'POST' ? new Promise<Response>(() => undefined) : Promise.resolve(empty()))))
    await draw()
    const fold = (name: RegExp) => screen.getByRole('button', { name })
    fireEvent.click(fold(/^기간별 흐름/))
    fireEvent.click(screen.getByRole('button', { name: '최근 7일' }))
    fireEvent.click(fold(/^AI 경영 리포트/))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'AI 리포트 만들기' }))
    await settle()
    for (const next of [false, true]) {
      setPhone(next)
      await settle()
      expect(screen.getByText('10월 리포트를 만들고 있어요')).toBeTruthy()
      expect(screen.getByRole('button', { name: '최근 7일' }).getAttribute('aria-pressed')).toBe('true')
    }
    expect(fold(/^AI 경영 리포트/).getAttribute('aria-expanded')).toBe('true')
    expect(posts()).toHaveLength(1)
  })

  it('AC-19306.4: 폰 판별은 화면에만 건다 — 좁은 종이에 인쇄할 때 컴퓨터 화면이 폰 짜임으로 바뀌지 않는다', () => {
    expect(PHONE.startsWith('screen and ')).toBe(true)
  })

  it('AC-19306.4: 처음 읽기에 실패한 화면도 폰에서 지금 그대로다', async () => {
    vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })
    await draw({ initial: { kind: 'none' }, savedRefresh: undefined })
    await act(async () => reads[0]!.resolve({ kind: 'failed', code: 'E-BIT-IN-USE' }))
    await settle()
    expect(document.querySelector('[data-part="phone-head"]')).toBeNull()
    expect(screen.getByRole('button', { name: '다시 확인' })).toBeTruthy()
  })

  it('AC-19306.4: 숫자가 없는 화면(연결 전 · 읽는 중)은 폰에서도 지금 그대로다', async () => {
    await draw({ initial: { kind: 'none' }, savedRefresh: undefined })
    expect(text(screen.getByRole('heading', { level: 1 }))).toBe('비트 PC를 연결하면 오늘 숫자가 여기에 채워져요')
    cleanup()
    vi.stubGlobal('chrome', { runtime: { connect: vi.fn() } })
    await draw({ initial: { kind: 'none' }, savedRefresh: undefined })
    expect(text(screen.getByRole('heading', { level: 1 }))).toBe('비트에서 오늘 숫자를 읽고 있어요')
  })
})

describe('REQ-19308 오늘 처방 묶음', () => {
  const rx = () => screen.getByRole('region', { name: '오늘 처방 묶음' })

  it('AC-19308.1: 이름 · 건수 목록 하나이고 물리치료를 뺀 통계 탭 차례다', async () => {
    await draw()
    expect(pairs(rx())).toEqual([
      ['도수치료', '2건'],
      ['체외충격파', '4건'],
    ])
    expect(rx().querySelectorAll('[data-track]')).toHaveLength(0)
  })

  it('AC-19308.1: 모르는 묶음은 "–"와 까닭 한 줄이다', async () => {
    await draw({ initial: { kind: 'data', days: [day(TODAY, 6, 46, { groups: [{ id: 'dosu', patients: 2 }] })] } })
    expect(pairs(rx())).toEqual([
      ['도수치료', '2건'],
      ['체외충격파', '–'],
    ])
    expect(within(rx()).getByText('통계 탭에서 다시 불러오면 나와요')).toBeTruthy()
  })

  it('AC-19308.1: 묶음을 못 읽었거나 없으면 지금 안내 글, 의사랑이면 구역이 없다', async () => {
    await draw({ groups: null })
    expect(within(rx()).getByText('통계 탭 묶음을 읽지 못했어요. 화면을 새로 열면 다시 읽어요.')).toBeTruthy()
    cleanup()
    emr.now = 'uisarang'
    await draw()
    expect(screen.queryByRole('region', { name: '오늘 처방 묶음' })).toBeNull()
  })
})

describe('REQ-19307 챙길 것 자리', () => {
  it('AC-19307.1: 대시보드가 넘긴 알림이 매출과 처방 묶음 사이에 차례대로 있다', async () => {
    vi.mocked(ruleAlerts).mockResolvedValue([{ id: 'n1', noticeNo: null, title: '지어낸 글', ruleCount: 1 }])
    vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [{ id: 'i1', name: '멸균 장갑', qty: 1, minQty: 5, expiry: null, hidden: false, orderedAt: null } as InvItem] })
    vi.mocked(unreadCount).mockResolvedValue(1)
    vi.mocked(listNotices).mockResolvedValue({ total: 1, unread: 1, rows: [{ id: 'n9', title: '지어낸 고시 제목', unread: true, posts: [], postedOn: '2026-11-01', mark: {} } as unknown as NoticeView] })
    const warranty = [{ equipmentId: 'e1', companyId: 'c1', companyName: '하람의료기', name: '지어낸 치료기', warrantyUntil: '2026-11-11' }]
    await draw({ rules: (place) => <RuleAlert place={place} />, notice: (look) => <WarrantyNotice items={warranty} today={TODAY} look={look} /> })
    const todo = screen.getByRole('region', { name: '챙길 것 4' })
    expect(within(todo).getAllByRole('link').map((row) => row.getAttribute('href'))).toEqual(['/notices?id=n1', '/inventory', '/contacts?c=c1', '/notices'])
    const after = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(after(screen.getByRole('region', { name: '오늘 매출' }), todo)).toBe(true)
    expect(after(todo, screen.getByRole('region', { name: '오늘 처방 묶음' }))).toBe(true)
  })
})
