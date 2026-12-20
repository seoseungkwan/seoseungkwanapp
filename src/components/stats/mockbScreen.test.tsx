// @vitest-environment jsdom
import { within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import type { DayPayload } from '@/types/payload'
import { groupsOf } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { useStatsData } from './useStatsData'
import { rangeOf } from './view'

// 통계 위쪽 배치(ui-mockb REQ-17205 AC-17205.1 · AC-17205.2 · AC-17205.5, design.md §5 통계, 시안 docs/mockups/ui-glow/b ?p=1 stats()).
// 머리말 오른쪽 세로 칸 = 기간 글 · 비교 글 · 주 단추 [이 기간 불러오기](data-sheen) → 거르기 카드 하나(왼쪽 기간 · 비교 / 오른쪽 왼쪽 선 불러오기 칸) →
// 작은 탭(34px 알약 + 수 · 아래 선) → 요약 줄(왼쪽 탭 이름 + 수 / 오른쪽 묶음 링크 모두 + [모두 접기]) — 옆 막대 없음.
// 첫 그림만 그려 저장소를 읽는 effect를 돌리지 않는다(uiGlow.test와 같은 길). 숫자는 모두 지어낸 것이다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))
vi.mock('./useStatsWorker', () => ({ useStatsWorker: () => ({ state: 'ready', helperVersion: null }) }))
vi.mock('./useStatsData', () => ({ useStatsData: vi.fn() }))

function day(date: string, patients: number, partial = false): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: date,
    partial,
    totals: { patients, newPatients: 0, returning: patients, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}

const DAYS = [day('2026-10-28', 80), day('2026-11-05', 1_200), day('2026-12-04', 34, true)]

afterEach(() => document.body.replaceChildren())

function draw(rows: DayPayload[] = DAYS) {
  vi.mocked(useStatsData).mockImplementation((choice, today) => ({
    revision: 0,
    reading: false,
    readFailed: false,
    input: { days: rows, covered: [], range: rangeOf(today, choice, false) },
    saved: rows.length > 0,
    latest: null,
    fromFile: false,
    unsaved: null,
    saving: false,
    justSaved: false,
    todayDone: false,
    coveredTo: null,
    save: vi.fn(),
    retrySave: vi.fn(),
    reread: vi.fn(),
  }))
  const root = document.body
  root.innerHTML = renderToStaticMarkup(<StatsScreen hospitalName="가상 의원" today="2026-12-05" />)
  return root
}

const tokens = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (el: Element | null | undefined, cls: string) => expect(tokens(el)).toEqual(expect.arrayContaining(cls.split(/\s+/).filter(Boolean)))
const LOAD = '이 기간 불러오기'
const after = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

describe('AC-17205.1 머리말 오른쪽 세로 칸과 거르기 카드 하나', () => {
  it('AC-17205.1: 머리말 오른쪽 칸에 기간 글 · 비교 글 · 주 단추 [이 기간 불러오기](data-sheen)가 차례로 있다', () => {
    const root = draw()
    const h1 = within(root).getByRole('heading', { level: 1 })
    const head = h1.closest('[data-rise="0"]') as HTMLElement
    const side = head.lastElementChild as HTMLElement
    expect(side.contains(h1)).toBe(false)
    const text = side.textContent ?? ''
    const parts = ['11/5–12/4', '지난 30일(10/6–11/4)과 비교', LOAD]
    const seen = parts.map((part) => text.indexOf(part))
    expect(seen.every((at) => at >= 0), text).toBe(true)
    expect([...seen].sort((a, b) => a - b)).toEqual(seen)
    const main = within(side).getByRole('button', { name: LOAD })
    expect(main.hasAttribute('data-sheen')).toBe(true)
    hasAll(main, ds.button.primary)
  })

  it('AC-17205.1: 기간 · 비교 칸과 불러오기 칸이 거르기 카드 하나(넓은 창은 두 칸 격자, 오른쪽은 왼쪽 선)에 있고 지금 칸 · 단추가 모두 있다', () => {
    const root = draw()
    const filters = within(root).getByRole('region', { name: '거르기' })
    hasAll(filters, 'grid min-[1200px]:grid-cols-[minmax(540px,1.3fr)_minmax(390px,1fr)]')
    const box = within(filters)
    expect(box.getByRole('combobox', { name: '보는 기간' })).toBeTruthy()
    expect(box.getByRole('group', { name: '얼마씩 볼까요' })).toBeTruthy()
    expect(box.getByRole('group', { name: '비교할 기간' })).toBeTruthy()
    const load = box.getByRole('region', { name: '불러오기' })
    hasAll(load, 'min-[1200px]:border-l')
    const panel = within(load)
    expect(panel.getByRole('checkbox', { name: '오늘 진료 끝' })).toBeTruthy()
    hasAll(panel.getByRole('button', { name: LOAD }), ds.button.compact)
    hasAll(panel.getByRole('button', { name: '더 불러오기' }), ds.link)
    // 설명 글(LoadHints)도 불러오기 칸 안
    expect(load.textContent).toContain('어제까지만 끝난 날로 저장해요')
    // 기간 칸 · 불러오기 칸은 카드 안 왼쪽 → 오른쪽 차례
    expect(after(box.getByRole('combobox', { name: '보는 기간' }), load)).toBe(true)
  })

  it('AC-17205.1: [이 기간 불러오기]는 머리말 주 단추와 불러오기 칸 compact 둘이고, 기간 칸 안에 따로 있던 단추는 없다', () => {
    const root = draw()
    const buttons = within(root).getAllByRole('button', { name: LOAD })
    expect(buttons).toHaveLength(2)
    const filters = within(root).getByRole('region', { name: '거르기' })
    const load = within(filters).getByRole('region', { name: '불러오기' })
    expect(buttons.filter((button) => filters.contains(button) && !load.contains(button))).toEqual([])
    const head = within(root).getByRole('heading', { level: 1 }).closest('[data-rise="0"]')!
    expect(head.contains(buttons[0]!)).toBe(true)
    expect(load.contains(buttons[1]!)).toBe(true)
    // 머리말 → 거르기 카드 → 탭 줄 차례
    expect(after(head, filters)).toBe(true)
    expect(after(filters, within(root).getByRole('tablist', { name: '통계 탭' }))).toBe(true)
  })
})

describe('AC-17205.1 좁은 PC 창의 거르기 카드', () => {
  it('AC-17205.1: 두 칸이 다 들어가지 않는 좁은 PC 창에서는 한 칸으로 쌓이고 불러오기 칸은 왼쪽 선 대신 위 선이다 — 오른쪽 칸(불러오기 단추 · 파일 고르기)이 창 밖으로 잘리지 않는다', () => {
    const root = draw()
    const filters = within(root).getByRole('region', { name: '거르기' })
    const load = within(filters).getByRole('region', { name: '불러오기' })
    // 두 칸에 드는 폭: 540 + 390 + 사이 24 + 좌우 안쪽 22 · 22 + 테두리 1 · 1 = 1000px.
    // 본문 폭은 창(세로 막대 17px을 뺀 폭)의 89%(앱 틀 min(89%, 1540px)) → 창 1141px부터 두 칸이 다 든다.
    // 경계는 통계 화면이 쓰는 경계 넷(classes.test AC-4412.4) 가운데 그보다 넓은 것 중 가장 좁은 min-[1200px]이다
    hasAll(filters, 'border px-5.5')
    expect(540 + 390 + 24 + 22 * 2 + 1 * 2).toBe(1000)
    expect(Math.ceil(1000 / 0.89 + 17)).toBe(1141)
    expect(Math.min(...[1100, 1200].filter((w) => w >= 1141))).toBe(1200)
    hasAll(filters, 'grid grid-cols-1 gap-4 min-[1200px]:grid-cols-[minmax(540px,1.3fr)_minmax(390px,1fr)] min-[1200px]:gap-6')
    expect(tokens(filters)).not.toContain('grid-cols-[minmax(540px,1.3fr)_minmax(390px,1fr)]')
    hasAll(load, 'border-t border-line pt-4 min-[1200px]:border-t-0 min-[1200px]:border-l min-[1200px]:pt-0 min-[1200px]:pl-6')
    expect(tokens(load).filter((t) => t === 'border-l' || t === 'pl-6')).toEqual([])
    // 폰 전용 모양(화면 폭 이름 접두사)이 아니라 이 카드가 드는 폭 하나로 정한다
    expect([...tokens(filters), ...tokens(load)].filter((t) => /^(?:max-)?(?:sm|md|lg|xl|2xl):/.test(t))).toEqual([])
  })
})

describe('AC-17205.2 요약 줄 — 옆 막대 없음', () => {
  it('AC-17205.2: 탭 칸은 옆 막대 두 칸 격자가 아니고, 묶음 차례는 붙어 따라오는 막대가 아니다', () => {
    const root = draw()
    const panel = within(root).getByRole('tabpanel')
    expect(panel.getAttribute('class') ?? '').not.toMatch(/grid-cols-\[200px/)
    const nav = within(panel).getByRole('navigation', { name: '요약 묶음' })
    expect(nav.getAttribute('class') ?? '').not.toMatch(/sticky/)
  })

  it('AC-17205.2: 요약 줄 왼쪽은 탭 이름 + 카드 · 묶음 수, 오른쪽은 묶음 링크 모두 + [모두 접기]이고 숫자 카드보다 앞이다', () => {
    const root = draw()
    const panel = within(root).getByRole('tabpanel')
    const h2 = within(panel).getAllByRole('heading', { level: 2 }).find((one) => one.textContent === '요약')!
    const line = h2.parentElement!.parentElement!
    const nav = within(panel).getByRole('navigation', { name: '요약 묶음' })
    expect(nav.parentElement).toBe(line)
    expect(after(h2, nav)).toBe(true)
    expect(line.textContent).toContain(`묶음 ${groupsOf('summary').length}개`)
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(groupsOf('summary').map((group) => `#board-group-${group.id}`))
    hasAll(within(nav).getByRole('button', { name: '모두 접기' }), ds.button.compact)
    const cards = within(panel).getByRole('group', { name: /^요약 위 \d칸$/ })
    expect(after(nav, cards)).toBe(true)
  })
})

describe('AC-17205.5 통계 작은 탭 — 34px 알약 + 수 · 아래 선', () => {
  it('AC-17205.5: 탭마다 ds.tabs.pill.item 모양에 이름 옆 수(count)이고, 고른 탭은 ds.tabs.pill.on, 탭 줄 아래에 선이 있다', () => {
    const root = draw()
    const list = within(root).getByRole('tablist', { name: '통계 탭' })
    const tabs = within(list).getAllByRole('tab')
    expect(tabs.length).toBeGreaterThan(7)
    // 알약 모양(높이 · 모서리 · 글자 · 여백)은 모두 같고, 글자색 · 올림 바탕만 켜짐(ds.tabs.pill.on)이 갈음한다
    const shape = ds.tabs.pill.item.replace(' text-ink-2', '').replace(' hover:bg-field', '')
    for (const tab of tabs) {
      hasAll(tab, shape)
      const count = tab.querySelector('span')!
      hasAll(count, ds.tabs.pill.count)
      expect(count.textContent).toMatch(/^\d+$/)
    }
    const on = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true')
    expect(on).toHaveLength(1)
    hasAll(on[0], ds.tabs.pill.on)
    expect(on[0]!.className.split(' ')).not.toContain('text-ink-2')
    for (const tab of tabs.filter((one) => one !== on[0])) hasAll(tab, ds.tabs.pill.item)
    hasAll(list.parentElement, 'border-b border-line-strong')
  })
})
